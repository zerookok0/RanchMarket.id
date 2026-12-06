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

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'dist');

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

/* ⑥ robots + sitemap（sitemap 用类目树与 Katalog 生成真实可点的路由） */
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
console.log(`[build] dist/ ${n} 个文件, ${(bytes / 1048576).toFixed(1)} MB`);
console.log(`[build] 目录形式页面 ${DIR_PAGES.length} 个；/bp/ 已原样复制；_headers 已铺到根`);
if (n > 20000) console.warn('[build] ⚠ 文件数超过 Cloudflare Pages 单次部署上限 20,000，需要合并数据分片');
if (!fs.existsSync(path.join(DIST, 'checkout'))) console.warn('[build] ⚠ 缺少 checkout/index.html（契约 §2 要求 200 直出）');
