/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 抓取脚本 P2：全量商品枚举（目标 17,221 件）
 * 文件：scripts/fetch-listing.mjs
 * 运行：node scripts/fetch-listing.mjs            （全量，约 20–40 分钟）
 *       node scripts/fetch-listing.mjs --only=catalog,price   （只跑部分切片类型）
 * 产物：raw/listing/<切片>.json   {slice, paging, filters, sorting, products[]}
 *       raw/listing/_report.json  切片覆盖报告（unique/请求数/每切片条数）
 *       raw/products-all.json     全量去重商品（P4 富化与 parse 的输入）
 *
 * 为什么不能一把抓完（实测事实）：
 *   /backend/search/merchant/RAM-70107 单查询上限 20 页；
 *   itemPerPage 实测可到 120（= 单切片最多 2,400 件），但店铺总量 17,221 件 → 必须切片下钻。
 *
 * 切片策略（多路覆盖，最后按 sku 去重合并）：
 *   ① 店铺 Katalog 切片：36 个 sc / promo 值各翻满 → 保证每个 Katalog 页 100% 完整
 *   ② 类目切片：23 个 L1；>2,400 件自动下钻 L2；仍超上限再叠价格带
 *   ③ 价格区间切片：全店 9 个价格带 × ≤20 页 → 兜住任何漏网商品
 *   ④ 兜底：合并后不足 17,221 的 98.5% → 全店多排序（16/1/2）补采
 *
 * 口径（parse.mjs 沿用）：售价 = price.salePrice、原价 = price.listPrice、
 *   折扣 = price.discount、评分 = review.rating/absoluteRating、评价数 = review.count
 * 全部为整数印尼盾（IDR 最小单位 = 1 盾）。
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fetchBatch, save } from './lib-cdp.mjs';

/* -------------------------------------------------------------------------
 * 0. 基本参数
 * ----------------------------------------------------------------------- */
const HOST = 'https://www.blibli.com';
const MERCHANT = 'RAM-70107';
const P = 'pickupPointCode=PP-3573654&fbbActivated=false';
/** 实测可用每页条数；120 = 单查询上限 20 页 × 120 = 2,400 件/切片 */
const PER = 120;
/** 单查询页数上限（实测 start=1200&itemPerPage=60 返回空 → 上限确认为 20 页） */
const MAX_PAGE = 20;
/** 单切片容量上限；超过就下钻 */
const CAP = PER * MAX_PAGE;
/** 页面内并发请求数（一次 evaluate 内并发） */
const CONC = 6;
/** 每次打包多少个 URL（每个响应约 500 KB，6 个一批 ≈ 3 MB，避免 evaluate 返回值过大） */
const BATCH = 6;
/** 期望总量（源站 total_item 实测值，用于自检覆盖率） */
const EXPECT = 17221;

const RAW = path.join(ROOT, 'raw', 'listing');
const LIST = (q) => `${HOST}/backend/search/merchant/${MERCHANT}?${P}${q}`;
const slug = (s) => s.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_').slice(0, 80);

/** 全店价格带（印尼盾），贯通覆盖 0 → 无上限 */
const PRICE_BANDS = [
  [0, 2500], [2500, 5000], [5000, 10000], [10000, 15000], [15000, 25000],
  [25000, 50000], [50000, 100000], [100000, 250000], [250000, ''],
];
/** 兜底排序：16=Terlaris 官方热销，1=Termurah，2=Termahal（不同排序 → 被截断的尾部不同） */
const SORTS = [16, 1, 2];

/* -------------------------------------------------------------------------
 * 1. 读 P1 产物（店铺 Katalog / 类目树）→ 生成切片清单
 * ----------------------------------------------------------------------- */
const catalogs = JSON.parse(fs.readFileSync(path.join(ROOT, 'raw', 'store', 'catalogs.json'), 'utf8')).data;
const defSearch = JSON.parse(fs.readFileSync(path.join(ROOT, '_recon', 'out', 'api', 'merchant-search-default.json'), 'utf8')).data;
const categoryTree = defSearch.filters.find((f) => f.parameter === 'category');

const only = (process.argv.find((a) => a.startsWith('--only=')) || '').split('=')[1];

let slices = [];
/** ① 店铺自有 Katalog（36 个；保证 Katalog 列表页 100% 完整） */
for (const c of catalogs) {
  const q = c.facetParam === 'promo' ? `&promo=${c.value}` : `&sc=${encodeURIComponent(c.value)}`;
  slices.push({ kind: 'catalog', label: c.name, q });
}
/** ② 类目切片（L1；超上限时脚本自动下钻 L2 / 价格带） */
for (const l1 of categoryTree.data) {
  slices.push({ kind: 'cat', label: l1.label, q: `&category=${l1.value}`, children: (l1.subCategory || []).map((l2) => ({ label: l2.label, value: l2.value })) });
}
/** ③ 价格带切片 */
for (const [a, b] of PRICE_BANDS) {
  slices.push({ kind: 'price', label: `Rp${a}-${b || 'up'}`, q: `&minPrice=${a}${b === '' ? '' : '&maxPrice=' + b}` });
}
if (only) slices = slices.filter((s) => only.split(',').includes(s.kind));

/* -------------------------------------------------------------------------
 * 2. 抓取主循环
 * ----------------------------------------------------------------------- */
const seen = new Map();   // sku → product（全量去重）
const sliceReport = [];
let reqCount = 0;

const urlOf = (s, start, sort = 16) => LIST(`${s.q}&start=${start}&itemPerPage=${PER}&sort=${sort}`);

function ingest(products) { for (const p of products) if (p && p.sku && !seen.has(p.sku)) seen.set(p.sku, p); }

/** 抓一批 URL（页面内并发），返回 [{u,status,json}] */
async function grab(urls) {
  const out = [];
  for (let i = 0; i < urls.length; i += BATCH) {
    const chunk = urls.slice(i, i + BATCH);
    const res = await fetchBatch(chunk, { concurrency: CONC, retries: 3 });
    reqCount += chunk.length;
    for (const r of res) {
      let json = null;
      if (r.status === 200) { try { json = JSON.parse(r.body); } catch {} }
      out.push({ u: r.u, status: r.status, json });
    }
  }
  return out;
}

/** 探一批切片的首页（只保留解析后的对象，丢掉原始字符串以省内存） */
async function probeWave(wave) {
  const probed = await grab(wave.map((s) => urlOf(s, 0)));
  const out = [];
  for (let k = 0; k < wave.length; k++) {
    const p = probed[k];
    if (!p.json) { console.log(`[listing] ✗ ${wave[k].kind}/${wave[k].label} HTTP ${p.status}`); continue; }
    out.push({ s: wave[k], first: p.json });
  }
  return out;
}

/** 把某切片的首页 + 剩余页全部并入 seen，并落盘该切片文件 */
async function drain(s, first, sort = 16) {
  const d = (first && first.data) || {};
  const totalPage = Math.min(d.paging?.total_page ?? 1, MAX_PAGE);
  const acc = { slice: { kind: s.kind, label: s.label, q: s.q, sort }, paging: d.paging, filters: d.filters, sorting: d.sorting, products: [] };
  ingest(d.products || []);
  acc.products.push(...(d.products || []));
  if (totalPage > 1) {
    const urls = [];
    for (let p = 1; p < totalPage; p++) urls.push(urlOf(s, p * PER, sort));
    const res = await grab(urls);
    for (const r of res) {
      if (!r.json) continue;
      const ps = r.json.data?.products || [];
      ingest(ps); acc.products.push(...ps);
    }
  }
  if (totalPage > 1 || acc.products.length) save(RAW, slug(s.kind + '-' + s.label) + '.json', acc);
  sliceReport.push({ kind: s.kind, label: s.label, total_item: d.paging?.total_item ?? 0, pages_fetched: totalPage, products: acc.products.length, sort });
}

/** 单切片入口：能翻完就翻完，翻不完就下钻 */
async function crawlSlice(s, first) {
  const totalItem = first.data?.paging?.total_item ?? 0;
  if (totalItem <= CAP) return drain(s, first);
  if (s.kind === 'cat' && s.children?.length) {
    console.log(`[listing] ↳ ${s.label} 共 ${totalItem} 件 > 上限，下钻 ${s.children.length} 个 L2`);
    return expand(s.children.map((c) => ({ kind: 'cat2', label: `${s.label} / ${c.label}`, q: `&category=${c.value}`, children: [] })));
  }
  if (s.kind !== 'price') {
    console.log(`[listing] ↳ ${s.label} 共 ${totalItem} 件 > 上限，叠价格带下钻`);
    return expand(PRICE_BANDS.map(([a, b]) => ({ kind: 'sub-price', label: `${s.label} Rp${a}-${b || 'up'}`, q: `${s.q}&minPrice=${a}${b === '' ? '' : '&maxPrice=' + b}` })));
  }
  // 价格带本身仍超上限（说明该价格带聚集了极多商品）→ 多排序补采
  console.log(`[listing] ! ${s.label} 共 ${totalItem} 件（价格带超上限），多排序补采`);
  for (const st of SORTS) {
    const r = await grab([urlOf(s, 0, st)]);
    if (r[0].json) await drain({ ...s, label: `${s.label}-s${st}` }, r[0].json, st);
  }
}

/** 下钻一批子切片：先探量，再**串行**处理（避免并发过载把浏览器拖死） */
async function expand(kids) {
  const probed = await probeWave(kids);
  for (const it of probed) await crawlSlice(it.s, it.first);
}

/* -------------------------------------------------------------------------
 * 3. 起跑
 * ----------------------------------------------------------------------- */
console.log(`[listing] 切片 ${slices.length} 个（catalog ${slices.filter((s) => s.kind === 'catalog').length} / cat ${slices.filter((s) => s.kind === 'cat').length} / price ${slices.filter((s) => s.kind === 'price').length}）`);
await expand(slices);

/* -------------------------------------------------------------------------
 * 4. 兜底：合并后不足期望的 98.5% → 全店多排序再补一轮
 * ----------------------------------------------------------------------- */
console.log(`[listing] 首轮合并 ${seen.size} 件（期望 ${EXPECT}），请求 ${reqCount} 次`);
if (seen.size < EXPECT * 0.985) {
  console.log('[listing] 覆盖率不足 → 全店 3 种排序 × 20 页兜底补采');
  for (const st of SORTS) {
    const r = await grab([urlOf({ q: '' }, 0, st)]);
    if (r[0].json) await drain({ kind: 'sweep', label: `all-s${st}`, q: '' }, r[0].json, st);
  }
  console.log(`[listing] 兜底后 ${seen.size} 件`);
}

/* -------------------------------------------------------------------------
 * 5. 落盘全量 + 覆盖报告
 * ----------------------------------------------------------------------- */
const all = [...seen.values()];
save(RAW, '_report.json', { expect: EXPECT, unique: all.length, requests: reqCount, slices: sliceReport });
save(path.join(ROOT, 'raw'), 'products-all.json', all);
const byRoot = all.reduce((a, p) => { const k = (p.rootCategory || {}).name || '?'; a[k] = (a[k] || 0) + 1; return a; }, {});
const priced = all.filter((p) => ((p.price || {}).salePrice || 0) > 0).length;
const reviewed = all.filter((p) => ((p.review || {}).count || 0) > 0).length;
const withImg = all.filter((p) => (p.images || []).length).length;
console.log(`[listing] 完成：unique=${all.length} / 请求 ${reqCount} 次 / 有价 ${priced} / 有评价数 ${reviewed} / 有图 ${withImg}`);
console.log('[listing] 一级类目分布：' + Object.entries(byRoot).map(([k, v]) => `${k}=${v}`).join('  '));
