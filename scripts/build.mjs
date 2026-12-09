/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 构建脚本
 * 文件：scripts/build.mjs
 * 运行：npm run build   （= node scripts/build.mjs）
 * 产物：dist/（Cloudflare Pages 的 Build output directory）
 *
 * 步骤：
 *   ① site/    → dist/（页面 + 资源）
 *   ② data/    → dist/data/（索引 / 详情 / 评论 / 店铺 / Katalog / 首页版式 / 条款）
 *   ③ public/  → dist/（_headers 等直铺文件）
 *   ④ bp/      → dist/bp/（面板方给的结账接管包，**一个字节不改**）
 *   ⑤ 每个页面**额外产出目录形式** <name>/index.html
 *      —— Cloudflare Pages 会把 /catalog.html 301 到 /catalog，
 *         所以只能靠目录索引直出，**不能写 _redirects**（否则无限重定向 ERR_TOO_MANY_REDIRECTS）
 *   ⑥ robots.txt + sitemap.xml（类目页与主要页面）
 *
 * 部署（与用户习惯一致）：
 *   Build command      : npm run build
 *   Output directory   : dist
 *   NODE_VERSION       : 22
 *   Functions directory: functions/（Pages 自动识别）
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** ★ 兼容性：不用 `import.meta.dirname`（Node ≥20.11 才有）——Cloudflare Pages 若跑 Node 18
 *  会直接报 undefined，构建失败 → 站点一直挂旧部署（这就是「推了但线上没变」的常见原因）。 */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');

/* 构建环境自报家门：Cloudflare 上构建失败时，看一眼日志就知道跑的是哪个 Node（Node 18/20/22 都支持） */
console.log(`[build] node ${process.version} · ${process.platform} · root=${ROOT}`);

/* ---------------------------------------------------------------------------
 * 预检：Cloudflare Pages 会把这些文件**直接当配置读**，格式错就直接构建失败，而且报错很难懂。
 * 实测事故：`.nvmrc` 里写了中文注释 → Pages 把整段文本当版本号 → `/bin/sh: 7: 22: not found`
 *           （exit 127），构建在「装 Node」那一步就挂了 → 站点一直挂旧部署。
 * 所以这里本地先卡住，别等上线才炸。
 * ------------------------------------------------------------------------- */
(function preflight() {
  const problems = [];
  const nvmrc = path.join(ROOT, '.nvmrc');
  if (fs.existsSync(nvmrc)) {
    const raw = fs.readFileSync(nvmrc, 'utf8');
    if (!/^\d+(\.\d+){0,2}\r?\n?$/.test(raw)) {
      problems.push('`.nvmrc` 必须是**单行版本号**（如 `22`），不能有注释/多行/空行 —— Cloudflare 会把整个文件内容当版本号执行');
    }
  }
  const wr = path.join(ROOT, 'wrangler.toml');
  if (fs.existsSync(wr)) {
    const t = fs.readFileSync(wr, 'utf8');
    if (!/^\s*pages_build_output_dir\s*=\s*"dist"/m.test(t)) problems.push('`wrangler.toml` 里缺少 pages_build_output_dir = "dist"');
  } else {
    problems.push('缺少 `wrangler.toml`（Cloudflare Pages 会读它拿构建输出目录）');
  }
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    if (!pkg.scripts || !/scripts\/build\.mjs/.test(pkg.scripts.build || '')) problems.push('`package.json` 的 build 脚本不是 node scripts/build.mjs');
    if (pkg.engines && pkg.engines.node && !/^>=?\s*18/.test(String(pkg.engines.node))) problems.push('`package.json` engines.node 建议 >=18');
  } catch (e) { problems.push('`package.json` 读取失败：' + e.message); }
  if (problems.length) {
    console.error('\n✗ 构建前预检未通过（这些会导致 Cloudflare Pages 直接构建失败）：');
    problems.forEach((p) => console.error('   · ' + p));
    process.exit(1);
  }
  console.log('[build] 预检通过：.nvmrc / wrangler.toml / package.json 格式正确');
})();

/** ★ 兼容性：不用 `fs.readdirSync(dir,{recursive:true})`（Node ≥20.1 才有），自己走一遍 */
function walkFiles(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walkFiles(p, out);
    else out.push(p);
  }
  return out;
}

/** 需要「目录形式」输出的页面（不带 .html 的路由） */
const DIR_PAGES = [
  'catalog', 'search', 'cart', 'checkout', 'product', 'order',
  'login', 'register', 'account', 'policy', 'voucher', 'produk', 'cat', 'store',
];

function rm(p) { fs.rmSync(p, { recursive: true, force: true }); }
function cp(src, dest) {
  const st = fs.statSync(src);
  if (st.isDirectory()) {
    fs.mkdirSync(dest, { recursive: true });
    for (const e of fs.readdirSync(src)) cp(path.join(src, e), path.join(dest, e));
  } else {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(src, dest);
  }
}
function countFiles(dir) {
  let n = 0, bytes = 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = countFiles(p); n += r.n; bytes += r.bytes; }
    else { n++; bytes += fs.statSync(p).size; }
  }
  return { n, bytes };
}

rm(DIST);
fs.mkdirSync(DIST, { recursive: true });

/* ① 页面与前端资源 */
cp(path.join(ROOT, 'site'), DIST);
/* ② 数据 */
if (fs.existsSync(path.join(ROOT, 'data'))) cp(path.join(ROOT, 'data'), path.join(DIST, 'data'));
/* ③ public（_headers 等） */
if (fs.existsSync(path.join(ROOT, 'public'))) cp(path.join(ROOT, 'public'), DIST);
/* ④ /bp 结账接管包（原样） */
if (fs.existsSync(path.join(ROOT, 'bp'))) cp(path.join(ROOT, 'bp'), path.join(DIST, 'bp'));

/* ⑤ 目录形式页面（含别名：/katalog 与 /catalog 共用同一份 catalog.html） */
const DIR_ALIAS = { katalog: 'catalog' };
for (const name of DIR_PAGES) {
  const src = path.join(ROOT, 'site', (DIR_ALIAS[name] || name) + '.html');
  if (!fs.existsSync(src)) continue;
  const dir = path.join(DIST, name);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(src, path.join(dir, 'index.html'));
}
for (const alias of Object.keys(DIR_ALIAS)) {
  const src = path.join(ROOT, 'site', DIR_ALIAS[alias] + '.html');
  if (!fs.existsSync(src)) continue;
  const dir = path.join(DIST, alias);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(src, path.join(dir, 'index.html'));
}

/* ⑥ 资源版本化（★ 关键：避免用户浏览器继续跑旧 JS/CSS —— 实测踩过「改了代码但页面还是旧行为」）
     · 给每个 /assets/*.js|.css 引用加上 ?v=<内容哈希前 8 位>
     · 往每个 HTML 注入 <meta name="rm-build"> 版本戳（前端会打到 console 与页脚，便于远程确认跑的是哪一版）
     · 写 dist/build.json 记录本次构建 */
const crypto = await import('node:crypto');
const assetsDir = path.join(DIST, 'assets');
const assetHash = new Map();
if (fs.existsSync(assetsDir)) {
  for (const f of fs.readdirSync(assetsDir)) {
    if (!/\.(js|css)$/.test(f)) continue;
    const h = crypto.createHash('sha1').update(fs.readFileSync(path.join(assetsDir, f))).digest('hex').slice(0, 8);
    assetHash.set('/assets/' + f, h);
  }
}
const buildId = crypto.createHash('sha1')
  .update([...assetHash.entries()].map(([k, v]) => k + v).join('|') + Date.now())
  .digest('hex').slice(0, 8);
let versioned = 0, htmlTouched = 0;
for (const p of walkFiles(DIST)) {
  if (!p.endsWith('.html')) continue;
  let html = fs.readFileSync(p, 'utf8');
  const before = html;
  html = html.replace(/(src|href)="(\/assets\/[^"?]+)"/g, (m, attr, url) => {
    const h = assetHash.get(url);
    if (!h) return m;
    versioned++;
    return attr + '="' + url + '?v=' + h + '"';
  });
  if (html.indexOf('name="rm-build"') < 0) {
    html = html.replace(/<head>/i, '<head>\n<meta name="rm-build" content="' + buildId + '">');
  }
  if (html !== before) { fs.writeFileSync(p, html, 'utf8'); htmlTouched++; }
}
fs.writeFileSync(path.join(DIST, 'build.json'), JSON.stringify({
  buildId, builtAt: new Date().toISOString(), assets: Object.fromEntries(assetHash),
}, null, 1), 'utf8');
console.log(`[build] 资源版本化：${assetHash.size} 个 assets，改写 ${versioned} 处引用（${htmlTouched} 个 HTML），build=${buildId}`);

/* ⑦ robots + sitemap（sitemap 用类目树与 Katalog 生成真实可点的路由） */
fs.writeFileSync(path.join(DIST, 'robots.txt'), 'User-agent: *\nAllow: /\nSitemap: /sitemap.xml\n', 'utf8');
let urls = ['/', '/produk', '/katalog', '/voucher', '/store', '/search', '/cart', '/login', '/register', '/policy'];
try {
  const cats = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'categories.json'), 'utf8'));
  for (const r of cats.roots) {
    urls.push('/c?c=' + r.value);
    for (const c of (r.children || [])) urls.push('/c?c=' + c.value);
  }
  const cat = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'catalogs.json'), 'utf8'));
  for (const c of cat) urls.push('/catalog?cat=' + encodeURIComponent(c.name));
} catch (e) { /* 数据还没生成也不影响构建 */ }
fs.writeFileSync(path.join(DIST, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.slice(0, 900).map((u) => '  <url><loc>' + u.replace(/&/g, '&amp;') + '</loc></url>').join('\n') +
  '\n</urlset>\n', 'utf8');

const { n, bytes } = countFiles(DIST);
// 把文件数与体积补进 build.json（构建后写一次，供排查用）
try {
  const bj = JSON.parse(fs.readFileSync(path.join(DIST, 'build.json'), 'utf8'));
  bj.files = { n, bytes };
  fs.writeFileSync(path.join(DIST, 'build.json'), JSON.stringify(bj, null, 1), 'utf8');
} catch (e) {}
console.log(`[build] dist/ ${n} 个文件, ${(bytes / 1048576).toFixed(1)} MB`);
console.log(`[build] 目录形式页面 ${DIR_PAGES.length} 个；/bp/ 已原样复制；_headers 已铺到根`);
if (n > 20000) console.warn('[build] ⚠ 文件数超过 Cloudflare Pages 单次部署上限 20,000，需要合并数据分片');
if (!fs.existsSync(path.join(DIST, 'checkout'))) console.warn('[build] ⚠ 缺少 checkout/index.html（契约 §2 要求 200 直出）');
