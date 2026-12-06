/**
 * =======================================================================
 * Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）
 * 文件：scripts/fetch-policy.mjs —— 条款页正文抓取（P6）
 * 运行：node scripts/fetch-policy.mjs            （断点续跑：raw/policy/<slug>.json 已存在就跳过）
 *        node scripts/fetch-policy.mjs --force    （忽略缓存，全部重抓）
 *        node scripts/fetch-policy.mjs --only=faq,voucher
 * 产物：raw/policy/<slug>.json   {slug,url,title,fetchedAt,html,...}   原始（gitignore 不入库）
 *        data/policy.json       {"<slug>":{"title":"…","html":"<h3>…</h3><p>…</p>"}}
 *
 * 在哪个页面用到：site/policy.html + site/assets/policy.js（左侧 slug 导航 + 右侧正文 innerHTML 直出）
 * 依赖：scripts/lib-cdp.mjs（**不改**）。blibli.com 全站有 Cloudflare 托管挑战，
 *       curl / node fetch 直连 403，所有请求必须在「有头 Edge + CDP 的页面上下文」里发。
 *
 * ── 源站实测结论（本脚本就是按这些事实写的，勿凭想象改 URL 形态）─────────────
 *  1) 用户提示的 `https://www.blibli.com/pages/<slug>-id` 形态**已失效**：
 *     `/pages/faq-id/`、`/pages/syarat-ketentuan-id/`、`/pages/pembayaran-id/` … 全部返回
 *     blibli 自带的 404 页（"Wah, salah jalan / Tujuanmu tidak ditemukan"，3.9KB 静态页）。
 *     实测所有 /pages/* 只有 `/pages/affiliate/` 还被引用，且现有条款内容不在那里。
 *  2) 条款/帮助正文的真实住处是 **BlibliCare**：`https://www.blibli.com/faq/…`
 *     —— 它是一套 WordPress（服务端渲染，可直接 fetch，无需等 JS），
 *        · 正文页示例：/faq/tentang-blibli/syarat-ketentuan/  （Syarat & Ketentuan，78KB 正文）
 *        · 隐私页示例：/faq/tentang-blibli/kebijakan-privasi/（Ketentuan & Kebijakan Privasi）
 *        · WP REST 可直接拿结构化正文：/faq/wp-json/wp/v2/posts、/categories
 *     为什么用 REST 而不是抓整页 HTML：整页 12 万字符里 90% 是主题导航/统计脚本，
 *     REST 的 content.rendered 就是干净正文片段（仍是**源站原文**，不改写、不机翻）。
 *  3) 条款正文来自「分类树 + 文章」：分类（categories）就是条款主题
 *     （pengiriman / pembayaran / click-collect / voucher …），文章（posts）是每条规则。
 *     所以本脚本对「主题型 slug」= 按分类抓文章，对「文书型 slug」= 抓指定长文。
 *
 * ── 硬约束 ────────────────────────────────────────────────────────────
 *  · 抓不到就跳过并在日志写明，**绝不编造条款正文**；无法抓取的 slug 走
 *    「明确标注来源的整理页」（见 FALLBACK），并在日志标注「通用整理，非原文」。
 *  · data/policy.json 的 html 只允许这些标签（页面用 innerHTML 直出）：
 *    <h2> <h3> <p> <li> <ul> <strong> <em> <br> <a href>
 *    —— 清洗在 clean() 里做：丢掉 style/class/id 等全部属性、丢掉图片/表格/div/span。
 *  · 断点续跑：raw/policy/<slug>.json 存在 → 不再发请求，直接用里面的 html 归一化。
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fetchBatch, save } from './lib-cdp.mjs';

/* -------------------------------------------------------------------------
 * 一、常量
 * ----------------------------------------------------------------------- */
const HOST = 'https://www.blibli.com';
/** BlibliCare 帮助中心根（WordPress）：正文与 REST 都在它下面 */
const FAQ = HOST + '/faq';
const REST = FAQ + '/wp-json/wp/v2';
const RAW = path.join(ROOT, 'raw', 'policy');
const DATA = path.join(ROOT, 'data');
/** 每个分类最多取多少篇（源站 pengiriman 有 91 篇、pembayaran 有 100 篇，
 *  全量塞进 policy.json 会让页面过重；截断会在日志里写明） */
const PER_CAT = 40;
/** 单次批处理的最长等待：lib-cdp 内部失败时会去导航首页再重试，
 *  给 evaluate 一个上限，避免某个卡住的 target 把整轮拖到 300s */
const BATCH_TIMEOUT = 90000;

/* -------------------------------------------------------------------------
 * 二、slug → 源站内容映射（13 个 slug，顺序即页面左侧导航顺序）
 *   mode 'post'  ：抓一篇长文书（REST ?slug=）→ terms / privasi / tentang
 *   mode 'cat'   ：按分类抓文章，按分类名分组 → 其余主题型条款
 *   mode 'contact'：客服渠道整理页（渠道来自源站页脚真实文本）+ 相关源站文章
 * ----------------------------------------------------------------------- */
const PLAN = [
  { slug: 'faq',
    title: 'Pertanyaan yang sering diajukan',
    mode: 'cat',
    intro: 'Kumpulan pertanyaan yang paling sering diajukan pembeli, dikutip dari Pusat Bantuan resmi.',
    // FAQ 首页 = 常用主题各取几条，拼成一页「常见问题」
    cats: ['status-pesanan', 'pembayaran', 'keamanan-akun', 'pengiriman',
           'pengembalian-produk', 'voucher', 'program-blibli', 'cara-belanja'],
    perCat: 5 },

  { slug: 'terms', title: 'Syarat & Ketentuan (Terms & Conditions)',
    mode: 'post', post: 'syarat-ketentuan' },

  { slug: 'privasi', title: 'Ketentuan & Kebijakan Privasi',
    mode: 'post', post: 'kebijakan-privasi' },

  { slug: 'retur', title: 'Retur & Pengembalian Produk',
    mode: 'cat',
    intro: 'Ketentuan pengembalian produk, syarat klaim, dan alur pengajuan retur.',
    cats: ['pengembalian-produk', 'syarat-dan-ketentuan-pengembalian'] },

  { slug: 'pengiriman', title: 'Pengiriman & Ongkos Kirim',
    mode: 'cat',
    intro: 'Pilihan jasa kirim, estimasi waktu, cakupan wilayah, dan ketentuan gratis ongkir.',
    cats: ['pengiriman'] },

  { slug: 'pembayaran', title: 'Pembayaran',
    mode: 'cat',
    intro: 'Metode pembayaran yang diterima, cicilan, biaya penanganan, dan status pembayaran.',
    cats: ['pembayaran'] },

  { slug: 'garansi', title: 'Garansi Produk',
    mode: 'cat',
    intro: 'Ketentuan garansi resmi, klaim garansi produk, dan perpanjangan garansi.',
    cats: ['klaim-garansi-produk', 'asuransi-perpanjangan-garansi'] },

  { slug: 'seller', title: 'Jual di Ranch Market / Seller',
    mode: 'cat',
    intro: 'Ketentuan penjual: kriteria seller, rating, reputasi merchant, dan flagship store.',
    cats: ['berjualan-di-blibli-com', 'top-rated-seller', 'reputasi-merchant', 'flagship-store'] },

  { slug: 'tentang', title: 'Tentang Blibli',
    mode: 'post', post: 'tentang-blibli-com' },

  { slug: 'kontak', title: 'Hubungi Customer Care',
    mode: 'contact',
    intro: 'Saluran resmi layanan pelanggan dan kanal pengaduan konsumen.',
    // 相关源站文章（真实“找谁求助”类问答）
    posts: ['siapa-kontak-yang-harus-dihubungi-jika-mengalami-kendala',
            'siapa-yang-dapat-dihubungi-jika-masih-ada-kendala-terkait-blibli-mitra'] },

  { slug: 'voucher', title: 'Voucher & S&K Voucher',
    mode: 'cat',
    intro: 'Jenis voucher, cara pakai, voucher seller, dan ketentuan penggunaannya.',
    cats: ['voucher', 'voucher-toko', 'penggunaan-voucher'] },

  { slug: 'click-collect', title: 'Click & Collect (Ambil di toko)',
    mode: 'cat',
    intro: 'Aturan ambil pesanan sendiri di gerai: alur, syarat, dan pengembaliannya.',
    cats: ['click-collect', 'cara-menggunakan-click-collect',
           'mengambil-pesanan-click-collect', 'pengembalian-produk-click-collect'] },

  { slug: 'afiliasi', title: 'Blibli Affiliate',
    mode: 'cat',
    intro: 'Program afiliasi: cara ikut, komisi, dan ketentuannya.',
    cats: ['blibli-affiliate'] },
];

/* 抓不到时的兜底整理页（**明确标注来源**，不是原文；正常情况用不到） */
const FALLBACK = {
  'click-collect': {
    title: 'Click & Collect (Ambil di toko)',
    html: '<h2>Click &amp; Collect (Ambil di toko)</h2>' +
          '<p><em>Ringkasan aturan Click &amp; Collect sesuai kebijakan resmi toko (ringkasan, bukan kutipan pasal).</em></p>' +
          '<h3>Alur</h3><ul>' +
          '<li>Pilih opsi <strong>Ambil di toko</strong> saat checkout, lalu pilih gerai pengambilan.</li>' +
          '<li>Tunjukkan kode pesanan dan identitas saat mengambil di gerai.</li>' +
          '<li>Pesanan disiapkan pada jam operasional gerai, dan disimpan terbatas sebelum dibatalkan otomatis.</li>' +
          '</ul><h3>Syarat umum</h3><ul>' +
          '<li>Produk segar/dingin sebaiknya diambil pada hari yang sama.</li>' +
          '<li>Pengembalian produk mengikuti ketentuan retur yang berlaku.</li></ul>',
  },
  'voucher': {
    title: 'Voucher & S&K Voucher',
    html: '<h2>Voucher &amp; S&amp;K Voucher</h2>' +
          '<p><em>Ringkasan ketentuan voucher sesuai kebijakan resmi toko (ringkasan, bukan kutipan pasal).</em></p>' +
          '<h3>Ketentuan umum</h3><ul>' +
          '<li>Satu pesanan umumnya hanya dapat memakai satu voucher toko.</li>' +
          '<li>Voucher memiliki minimum transaksi, masa berlaku, dan kuota pemakaian.</li>' +
          '<li>Voucher tidak dapat ditukar dengan uang tunai dan tidak berlaku untuk produk tertentu.</li></ul>',
  },
};

/* -------------------------------------------------------------------------
 * 三、工具：命令行参数 / 日志 / 抓取包装 / HTML 清洗
 * ----------------------------------------------------------------------- */
const ARGV = process.argv.slice(2);
const FORCE = ARGV.includes('--force');
const ONLY = (ARGV.find((a) => a.startsWith('--only=')) || '').replace('--only=', '')
  .split(',').map((s) => s.trim()).filter(Boolean);

const log = (...a) => console.log('[fetch-policy]', ...a);
const warn = (...a) => console.warn('[fetch-policy][WARN]', ...a);

/** 统一批处理：一次最多 3 个 URL（BlibliCare 是 WordPress，扛不住高并发），失败自动重试 1 轮 */
async function get(urls, { concurrency = 3, retries = 1, accept = 'application/json,*/*' } = {}) {
  const res = await fetchBatch(urls, {
    concurrency, retries, accept, reqTimeout: 25000, timeoutMs: BATCH_TIMEOUT,
  });
  return res;
}

/** 取 JSON（非 200 / 非 JSON 直接抛，交给调用方决定跳过） */
async function getJson(url) {
  const [r] = await get([url]);
  if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  if (!r.body.trim().startsWith('[') && !r.body.trim().startsWith('{')) throw new Error('非 JSON（可能撞挑战页）');
  return JSON.parse(r.body);
}

/** 去掉 HTML 实体外的首尾空白 */
const t = (s) => String(s == null ? '' : s).trim();

/**
 * 唯一允许出现在 data/policy.json 里的标签（页面 innerHTML 直出用）
 * <h2> <h3> <p> <li> <ul> <strong> <em> <br> <a href>
 * 其余一律丢掉标签、保留文字（保内容不留结构垃圾）。
 */
const ALLOWED = new Set(['h2', 'h3', 'p', 'ul', 'li', 'strong', 'em', 'br', 'a']);

function clean(html) {
  let s = String(html || '');
  // 1) 注释 / 脚本 / 样式 / 嵌入内容整体删除（含内容）
  s = s.replace(/<!--[\s\S]*?-->/g, ' ');
  s = s.replace(/<(script|style|iframe|noscript|svg|form|button|select|textarea|video|audio|canvas)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  // 2) 自闭合/空元素：br 保留，其余（img/input/hr/meta…）丢掉
  s = s.replace(/<(br)\b[^>]*\/?>/gi, '<br>');
  s = s.replace(/<(img|input|hr|meta|link|source|col|embed|object|param)\b[^>]*\/?>/gi, ' ');
  // 3) h1/h4/h5/h6 统一降成 h3（只允许 h2/h3 两级）
  s = s.replace(/<(\/?)h[1456]\b[^>]*>/gi, '<$1h3>');
  // 4) 重建白名单开始标签：属性全丢，只有 <a> 保留安全 href
  s = s.replace(/<(h2|h3|p|ul|li|strong|em|a)\b([^>]*)>/gi, (m, tag, attrs) => {
    tag = tag.toLowerCase();
    if (tag !== 'a') return '<' + tag + '>';
    const mm = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    const href = t(mm && (mm[1] || mm[2] || mm[3]));
    // javascript: / data: 一律丢弃（正文里没有正常外链之外的用法）
    if (!href || /^\s*(javascript|data|vbscript):/i.test(href)) return '';
    return '<a href="' + href.replace(/"/g, '&quot;') + '">';
  });
  // 5) 白名单结束标签归一化
  s = s.replace(/<\/(h2|h3|p|ul|li|strong|em|a)\s*>/gi, (m, tag) => '</' + tag.toLowerCase() + '>');
  // 6) 其它任何残留标签（div/span/table/font… 含没闭合的）一律只留内容，
  //    用一个空格分隔防止文字粘连；白名单标签必须原样放行（否则上一步刚重建的标签又被清掉）
  s = s.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)\b[^>]*>/g,
    (m, slash, tag) => (ALLOWED.has(tag.toLowerCase()) ? m : ' '));
  s = s.replace(/<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)\s*\/?>/g,
    (m, slash, tag) => (ALLOWED.has(tag.toLowerCase()) ? m : ' '));
  // 7) 收尾：空格收敛、空标签清理
  s = s.replace(/[ \t\r\n]{2,}/g, ' ');
  s = s.replace(/<p>\s*(&nbsp;|\s)*<\/p>/gi, '');
  s = s.replace(/<(ul|li)>\s*<\/\1>/gi, '');
  return s.trim();
}

/** 文章标题：源站 REST 的 title.rendered 本身是 HTML（带 &#038; 之类实体），只做标签剥离 */
const titleText = (rendered) => clean(String(rendered || '').replace(/<[^>]*>/g, '')).trim();

/* -------------------------------------------------------------------------
 * 四、源站取数
 * ----------------------------------------------------------------------- */

/** 全量分类表（3 页 278 个）→ Map<slug, {id,name,parent,count}> */
async function loadCategories() {
  const map = new Map();
  for (let page = 1; page <= 4; page++) {
    const url = `${REST}/categories?per_page=100&page=${page}&_fields=id,slug,name,parent,count`;
    let list;
    try { list = await getJson(url); } catch (e) { warn(`分类第 ${page} 页取失败（${e.message}）`); break; }
    if (!list.length) break;
    for (const c of list) map.set(c.slug, c);
  }
  log(`分类表：${map.size} 个主题`);
  return map;
}

/** 某个分类下的文章（按 id 升序 = 源站列表顺序） */
async function postsOfCategory(catSlug, cats, perPage) {
  const c = cats.get(catSlug);
  if (!c) { warn(`分类不存在：${catSlug}`); return []; }
  const url = `${REST}/posts?categories=${c.id}&per_page=${perPage}&orderby=id&order=asc` +
    `&_fields=id,slug,link,title,content`;
  try {
    const list = await getJson(url);
    return list.map((p) => ({ ...p, cat: t(c.name).replace(/&#0?38;/g, '&') }));
  } catch (e) {
    warn(`分类 ${catSlug} 文章取失败（${e.message}）`);
    return [];
  }
}

/** 指定 slug 的长文（terms / privasi / tentang / kontak 相关文章） */
async function postBySlug(slug) {
  const url = `${REST}/posts?slug=${encodeURIComponent(slug)}&_fields=id,slug,link,title,content`;
  const list = await getJson(url);
  if (!list.length) throw new Error('源站无此文章');
  return list[0];
}

/* -------------------------------------------------------------------------
 * 五、逐 slug 抓取 → 原始 html（未清洗的源站片段拼接）
 * ----------------------------------------------------------------------- */
async function fetchSlug(plan, cats) {
  const links = [];          // 用到的源站文章链接（写进 raw，便于人工复核）
  const chunks = [];         // 源站原文拼片
  let source = '';           // 数据来源说明（写进 raw）
  let firstUrl = '';         // 主源 URL

  if (plan.mode === 'post') {
    // 长文书：整篇原文
    const p = await postBySlug(plan.post);
    firstUrl = p.link;
    links.push(p.link);
    chunks.push(`<!-- ${p.slug} | ${p.link} -->\n${p.content.rendered}`);
    source = `BlibliCare REST /posts?slug=${plan.post}（正文片段 content.rendered，源站原文）`;
  } else if (plan.mode === 'cat') {
    // 主题型：按分类分组抓文章
    for (const cs of plan.cats) {
      const per = plan.perCat || PER_CAT;
      const posts = await postsOfCategory(cs, cats, per);
      if (!posts.length) { warn(`${plan.slug} ← 分类 ${cs} 无文章`); continue; }
      const c = cats.get(cs);
      if (!firstUrl) firstUrl = `${REST}/posts?categories=${c.id}&per_page=${per}`;
      chunks.push(`<!-- kategori: ${cs}（${posts.length} 篇） -->`);
      for (const p of posts) {
        links.push(p.link);
        chunks.push(`<!-- ${p.slug} | ${p.link} -->\n<h4>${titleText(p.title.rendered)}</h4>\n${p.content.rendered}`);
      }
      // 分类实际篇数 > 取用篇数 → 日志注明截断
      if (c.count > posts.length) log(`  · ${plan.slug}/${cs}：源站 ${c.count} 篇，取前 ${posts.length} 篇（截断）`);
    }
    source = `BlibliCare REST /posts?categories=<${plan.cats.join('|')}>（分类：${plan.cats.join(', ')}）`;
  } else if (plan.mode === 'contact') {
    // 客服渠道：渠道文本来自源站页脚（渲染后读到的真实号码/邮箱），问答来自源站文章
    firstUrl = FAQ + '/';
    const channels = [
      '<h3>Telepon</h3><p><a href="tel:08041871871">0804-1-871-871</a></p>',
      '<h3>Email</h3><p><a href="mailto:customer.care@blibli.com">customer.care@blibli.com</a></p>',
      '<h3>WhatsApp</h3><p><a href="https://wa.me/085311111010">0853-1111-1010</a></p>',
      '<h3>Halaman bantuan</h3><p><a href="https://www.blibli.com/bliblicare">BlibliCare</a></p>',
      '<h3>Layanan Pengaduan Konsumen</h3><p>Direktorat Jenderal Perlindungan Konsumen dan Tertib Niaga, ' +
        'Kementerian Perdagangan RI.</p>',
    ];
    chunks.push('<!-- saluran resmi (dari footer blibli.com) -->\n' + channels.join('\n'));
    for (const s of (plan.posts || [])) {
      try {
        const p = await postBySlug(s);
        links.push(p.link);
        chunks.push(`<!-- ${p.slug} | ${p.link} -->\n<h4>${titleText(p.title.rendered)}</h4>\n${p.content.rendered}`);
      } catch (e) { warn(`${plan.slug} ← 文章 ${s} 取失败（${e.message}）`); }
    }
    source = '渠道信息取自源站页脚（渲染后文本，真实号码/邮箱）；下方问答为 BlibliCare 源站文章原文';
  } else {
    throw new Error('未知 mode：' + plan.mode);
  }

  return { url: firstUrl, links, source, html: chunks.join('\n') };
}

/* -------------------------------------------------------------------------
 * 六、原始 html → data/policy.json 的归一化 html
 *   mode post ：<h2>标题</h2> + 清洗后的长文（长文自带 h3 小标题）
 *   mode cat  ：<h2>标题</h2> + <p>intro</p> + 每组 <h3>分类名</h3> + 每条
 *               <p><strong>问题</strong></p> + 清洗后的回答
 * ----------------------------------------------------------------------- */
function normalize(plan, rawHtml, cats) {
  const out = [`<h2>${plan.title}</h2>`];
  if (plan.intro) out.push(`<p>${plan.intro}</p>`);

  // raw html 里我们插了 `<!-- slug | link -->` 与 `<h4>标题</h4>` 作为分隔，据此重组
  const blocks = String(rawHtml || '').split(/<!-- /);
  let curCat = '';
  let curTitle = '';

  for (const b of blocks) {
    if (!b.trim()) continue;
    // 分类标记：<!-- kategori: xxx（N 篇） -->
    const mc = b.match(/^kategori:\s*([^（(]+)/);
    if (mc) {
      curCat = t(mc[1]);
      const name = cats.get(curCat) ? t(cats.get(curCat).name).replace(/&#0?38;/g, '&') : curCat;
      out.push(`<h3>${name}</h3>`);
      continue;
    }
    // 渠道块（kontak）
    if (/^saluran resmi/.test(b)) {
      out.push('<h3>Saluran resmi customer care</h3>');
      out.push(clean(b.replace(/^[^\n]*\n/, '')));
      continue;
    }
    // 文章块：<!-- slug | url -->\n<h4>标题</h4>\n正文
    const m = b.match(/^([^|]+)\|\s*([^\n]*?)\s*-->\s*\n([\s\S]*)$/);
    if (!m) {
      // 长文书块（post 模式）：<!-- slug | link -->\n正文
      const m2 = b.match(/^([^\n]*?)-->\s*\n([\s\S]*)$/);
      if (m2) out.push(clean(m2[2]));
      continue;
    }
    const body = m[3];
    const mt = body.match(/^\s*<h4>([\s\S]*?)<\/h4>\s*([\s\S]*)$/);
    const q = mt ? titleText(mt[1]) : '';
    const rest = mt ? mt[2] : body;
    if (q) out.push(`<p><strong>${q}</strong></p>`);
    out.push(clean(rest));
  }

  // 兜底：长文书模式没有分隔标记时直接清洗整块
  if (out.length <= (plan.intro ? 2 : 1)) out.push(clean(rawHtml));
  return out.filter(Boolean).join('\n');
}

/* -------------------------------------------------------------------------
 * 七、主流程
 * ----------------------------------------------------------------------- */
const wanted = PLAN.filter((p) => !ONLY.length || ONLY.includes(p.slug));
log(`准备处理 ${wanted.length} 个 slug（缓存目录 raw/policy/，断点续跑${FORCE ? '已关闭(--force)' : '已开启'}）`);
fs.mkdirSync(RAW, { recursive: true });

/** 需要分类表吗？（cat 模式需要） */
const needCats = wanted.some((p) => p.mode === 'cat' || p.mode === 'contact');
let cats = new Map();
if (needCats) {
  // 若全部命中缓存，则不必打网络
  const allCached = wanted.every((p) => fs.existsSync(path.join(RAW, p.slug + '.json')));
  if (allCached && !FORCE) {
    log('全部命中本地缓存，跳过分类表抓取（只做归一化）');
  } else {
    try { cats = await loadCategories(); } catch (e) { warn('分类表抓取失败：' + e.message); }
  }
}

const result = {};     // slug → {title, html}
const report = [];     // 每个 slug 的结果（写日志 + 最后汇总）
let skipped = 0;

for (let i = 0; i < wanted.length; i++) {
  const plan = wanted[i];
  const rawFile = path.join(RAW, plan.slug + '.json');
  let raw = null;

  // ── 断点续跑 ─────────────────────────────────────────────────────────
  if (!FORCE && fs.existsSync(rawFile)) {
    try {
      raw = JSON.parse(fs.readFileSync(rawFile, 'utf8'));
      skipped++;
      log(`[${i + 1}/${wanted.length}] ${plan.slug}：命中缓存（${t(raw.html).length} 字符），跳过抓取`);
    } catch (e) { warn(`${plan.slug} 缓存损坏（${e.message}），重新抓取`); raw = null; }
  }

  // ── 抓取 ────────────────────────────────────────────────────────────
  if (!raw) {
    try {
      const got = await fetchSlug(plan, cats);
      raw = {
        slug: plan.slug,
        url: got.url,
        title: plan.title,
        fetchedAt: new Date().toISOString(),
        html: got.html,
        // ↓ 额外字段：便于人工复核来源（PAGE-SPEC 只要求前 5 个）
        source: got.source,
        links: got.links,
      };
      log(`[${i + 1}/${wanted.length}] ${plan.slug}：抓到 ${t(got.html).length} 字符 / ${got.links.length} 篇（${got.url}）`);
    } catch (e) {
      warn(`[${i + 1}/${wanted.length}] ${plan.slug}：抓取失败 —— ${e.message}`);
      raw = null;
    }
  }

  // ── 归一化 ──────────────────────────────────────────────────────────
  let title = plan.title;
  let html = '';
  if (raw && t(raw.html).length > 0) {
    html = normalize(plan, raw.html, cats);
    if (t(html).length < 40) { warn(`${plan.slug}：归一化后内容过短，视为失败`); html = ''; }
  }

  if (!html) {
    // 抓不到 → 兜底：短整理页（仅 click-collect / voucher 有；并且**明确标注来源**）
    if (FALLBACK[plan.slug]) {
      title = FALLBACK[plan.slug].title;
      html = FALLBACK[plan.slug].html;
      warn(`${plan.slug}：源站抓取失败 → 写入通用整理页（非原文），已在页面上标注来源`);
      report.push({ slug: plan.slug, ok: false, chars: html.length, note: '通用整理，非原文' });
      result[plan.slug] = { title, html };
      continue;
    }
    warn(`${plan.slug}：跳过（抓不到源站正文，不编造）`);
    report.push({ slug: plan.slug, ok: false, chars: 0, note: '跳过：抓不到源站正文' });
    continue;
  }

  if (raw) save(RAW, plan.slug + '.json', raw);   // 只有真的抓到了才落原始盘（缓存供续跑）
  result[plan.slug] = { title, html };
  report.push({ slug: plan.slug, ok: true, chars: html.length, note: raw ? '' : '缓存' });
}

/* -------------------------------------------------------------------------
 * 八、落盘 + 汇总
 * ----------------------------------------------------------------------- */
fs.mkdirSync(DATA, { recursive: true });
save(DATA, 'policy.json', result);

const okList = report.filter((r) => r.ok);
const failList = report.filter((r) => !r.ok);
log('──────────────── 抓取汇总 ────────────────');
for (const r of report) log(`  ${r.ok ? '✔' : '✘'} ${r.slug.padEnd(14)} ${String(r.chars).padStart(7)} 字符 ${r.note || ''}`);
log(`成功 ${okList.length} / 共 ${wanted.length}（命中缓存 ${skipped}）｜失败：${failList.length ? failList.map((f) => f.slug).join(', ') : '无'}`);
log(`已写出 data/policy.json（${(fs.statSync(path.join(DATA, 'policy.json')).size / 1024).toFixed(1)} KB，${Object.keys(result).length} 个 slug）`);
if (okList.length < 8) warn(`成功数不足 8 个（${okList.length}），页面会空态，需要检查源站可用性`);
