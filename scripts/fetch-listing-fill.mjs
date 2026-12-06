/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 抓取脚本 P2b：补全 + 类目归属
 * 文件：scripts/fetch-listing-fill.mjs
 * 运行：node scripts/fetch-listing-fill.mjs
 * 产物：raw/listing/tax-*.json（每个 L1/L2/L3 切片）、raw/listing/brand-*.json
 *       raw/products-all.json（与 P2 结果**合并去重**后覆盖写回）
 *
 * 为什么要这一步（两个目的）：
 *   ① 补覆盖率：P2 首轮合并 17,203 / 期望 17,221（差 18 件，全部落在被截断的切片尾部）
 *   ② 拿「类目归属」：源站店铺页左侧/顶部的超市类目树用的是改进版分类法
 *      （L1-8 Biskuit, Snack & Permen / L1-6 Minuman / L1-4 Sembako / L1-2 Daging & Seafood …），
 *      23 个 L1 + 119 个 L2。只有按切片抓一遍，才能给每件商品打上**真实的类目归属**
 *      （用于顶部导航巨型菜单、类目页、面包屑）。
 *
 * 策略：142 个类目切片（L1 + L2 + 有 L3 的再下钻一层）+ 100 个品牌切片，全部翻满；
 *       最后按 sku 与已有 raw/products-all.json 合并。
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fetchBatch, save } from './lib-cdp.mjs';

const HOST = 'https://www.blibli.com';
const P = 'pickupPointCode=PP-3573654&fbbActivated=false';
const PER = 120;
const MAX_PAGE = 20;
const CAP = PER * MAX_PAGE;
const CONC = 6;
const BATCH = 6;

const RAW = path.join(ROOT, 'raw', 'listing');
const LIST = (q) => `${HOST}/backend/search/merchant/RAM-70107?${P}${q}`;
const slug = (s) => s.replace(/[^\w\u4e00-\u9fa5.-]+/g, '_').slice(0, 80);

/* -------------------------------------------------------------------------
 * 1. 切片来源：类目树（改进版分类法）+ 品牌 facet
 * ----------------------------------------------------------------------- */
const defSearch = JSON.parse(fs.readFileSync(path.join(ROOT, '_recon', 'out', 'api', 'merchant-search-default.json'), 'utf8')).data;
const tree = defSearch.filters.find((f) => f.parameter === 'category');
const brandFacet = defSearch.filters.find((f) => f.parameter === 'brand');

const slices = [];
/** 类目切片：L1 → L2 → L3，逐层带上 path 便于 parse 打归属 */
for (const l1 of tree.data) {
  slices.push({ kind: 'tax', label: l1.label, path: [l1.label], q: `&category=${l1.value}` });
  for (const l2 of (l1.subCategory || [])) {
    slices.push({ kind: 'tax', label: l1.label + ' > ' + l2.label, path: [l1.label, l2.label], q: `&category=${l2.value}` });
    for (const l3 of (l2.subCategory || [])) {
      slices.push({ kind: 'tax', label: l1.label + ' > ' + l2.label + ' > ' + l3.label, path: [l1.label, l2.label, l3.label], q: `&category=${l3.value}` });
    }
  }
}
/** 品牌切片：补齐类目切片漏掉的（无类目归属的）商品 */
for (const b of brandFacet.data) {
  slices.push({ kind: 'brand', label: b.value, path: [], q: `&brand=${encodeURIComponent(b.value)}` });
}

/* -------------------------------------------------------------------------
 * 2. 抓取
 * ----------------------------------------------------------------------- */
const seen = new Map();
for (const p of JSON.parse(fs.readFileSync(path.join(ROOT, 'raw', 'products-all.json'), 'utf8'))) seen.set(p.sku, p);
const before = seen.size;

let reqCount = 0;
const urlOf = (s, start) => LIST(`${s.q}&start=${start}&itemPerPage=${PER}&sort=16`);

async function grab(urls) {
  const out = [];
  for (let i = 0; i < urls.length; i += BATCH) {
    const chunk = urls.slice(i, i + BATCH);
    const res = await fetchBatch(chunk, { concurrency: CONC, retries: 3 });
    reqCount += chunk.length;
    for (const r of res) { let j = null; if (r.status === 200) { try { j = JSON.parse(r.body); } catch {} } out.push(j); }
  }
  return out;
}

/** 处理一个切片：探量 → 翻满（超上限的用价格带再切） */
async function doSlice(s, first) {
  const d = first?.data || {};
  const totalPage = Math.min(d.paging?.total_page ?? 1, MAX_PAGE);
  const totalItem = d.paging?.total_item ?? 0;
  const acc = { slice: { kind: s.kind, label: s.label, path: s.path, q: s.q }, paging: d.paging, products: [] };
  const push = (ps) => { for (const p of ps) { if (p && p.sku && !seen.has(p.sku)) seen.set(p.sku, p); acc.products.push(p); } };
  push(d.products || []);
  if (totalPage > 1) {
    const pages = await grab(Array.from({ length: totalPage - 1 }, (_, i) => urlOf(s, (i + 1) * PER)));
    for (const j of pages) push(j?.data?.products || []);
  }
  save(RAW, slug(s.kind + '-' + s.label) + '.json', acc);
  return { totalItem, got: acc.products.length };
}

/* 先探全部切片首页（分批），再逐片翻满 */
const probe = await grab(slices.map((s) => urlOf(s, 0)));
const probed = [];
for (let i = 0; i < slices.length; i++) if (probe[i]) probed.push({ s: slices[i], first: probe[i] });

let over = [];
for (let i = 0; i < probed.length; i += 6) {
  const batch = probed.slice(i, i + 6);
  const reports = await Promise.all(batch.map((it) => doSlice(it.s, it.first)));
  for (let k = 0; k < batch.length; k++) if (reports[k].totalItem > CAP) over.push({ s: batch[k].s, total: reports[k].totalItem });
  if ((i / 6) % 6 === 0) console.log(`[fill] ${i + batch.length}/${probed.length} 切片，累计 ${seen.size} 件，请求 ${reqCount}`);
}

/* 超上限的切片：叠价格带再切一次 */
for (const it of over) {
  const bands = [[0, 5000], [5000, 10000], [10000, 25000], [25000, 50000], [50000, 100000], [100000, '']];
  const kids = bands.map(([a, b]) => ({ kind: it.s.kind + '-price', label: `${it.s.label} Rp${a}-${b || 'up'}`, path: it.s.path, q: `${it.s.q}&minPrice=${a}${b === '' ? '' : '&maxPrice=' + b}` }));
  const kp = await grab(kids.map((s) => urlOf(s, 0)));
  for (let i = 0; i < kids.length; i++) if (kp[i]) await doSlice(kids[i], kp[i]);
}

/* -------------------------------------------------------------------------
 * 3. 合并落盘
 * ----------------------------------------------------------------------- */
save(path.join(ROOT, 'raw'), 'products-all.json', [...seen.values()]);
console.log(`[fill] 完成：${before} → ${seen.size} 件（新增 ${seen.size - before}），请求 ${reqCount} 次`);
console.log(`[fill] 超过单切片上限（已叠价格带）的切片：${over.length} 个`);
