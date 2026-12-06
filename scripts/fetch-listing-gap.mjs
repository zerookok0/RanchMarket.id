/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 抓取脚本 P2c：补最后缺口（把覆盖率打到 17,221/17,221）
 * 文件：scripts/fetch-listing-gap.mjs
 * 运行：node scripts/fetch-listing-gap.mjs
 * 产物：raw/listing/gap-*.json，并合并回 raw/products-all.json
 *
 * 为什么还需要它（实测复盘）：
 *   价格带 Rp25,000–50,000 有 4,921 件、Rp50,000–100,000 有 4,535 件，
 *   都超过单查询上限 2,400 件；P2 里用了 sort=2 补采，但源站排序枚举其实只有
 *   16=Terlaris / 3=Termurah / 4=Termahal / 7=Terpopuler / 1=Terbaru（sort=2 无效），
 *   等于重复抓了同一批 → 尾部仍有约 16 件没落地。
 *   本脚本用**5 个有效排序** × 每个排序 20 页把价格带多切一遍，覆盖 4,921/4,535 这种量级绰绰有余。
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fetchBatch, save } from './lib-cdp.mjs';

const HOST = 'https://www.blibli.com';
const P = 'pickupPointCode=PP-3573654&fbbActivated=false';
const PER = 120;
const MAX_PAGE = 20;
const CONC = 6;
const BATCH = 6;

/** 源站真实存在的 5 个排序（实测自 sorting.options） */
const SORTS = [16, 3, 4, 7, 1];
/** 价格带（印尼盾），比 P2 更细，确保每个切片都在上限内 */
const BANDS = [
  [0, 5000], [5000, 10000], [10000, 15000], [15000, 25000], [25000, 35000],
  [35000, 50000], [50000, 75000], [75000, 100000], [100000, 250000], [250000, ''],
];

const RAW = path.join(ROOT, 'raw', 'listing');
const LIST = (q) => `${HOST}/backend/search/merchant/RAM-70107?${P}${q}`;
const urlOf = (q, start, sort) => LIST(`${q}&start=${start}&itemPerPage=${PER}&sort=${sort}`);

const seen = new Map();
for (const p of JSON.parse(fs.readFileSync(path.join(ROOT, 'raw', 'products-all.json'), 'utf8'))) seen.set(p.sku, p);
const before = seen.size;
let req = 0;

async function grab(urls) {
  const out = [];
  for (let i = 0; i < urls.length; i += BATCH) {
    const chunk = urls.slice(i, i + BATCH);
    const res = await fetchBatch(chunk, { concurrency: CONC, retries: 3 });
    req += chunk.length;
    for (const r of res) { let j = null; if (r.status === 200) { try { j = JSON.parse(r.body); } catch {} } out.push(j); }
  }
  return out;
}

let added = 0;
for (const [a, b] of BANDS) {
  const q = `&minPrice=${a}${b === '' ? '' : '&maxPrice=' + b}`;
  const label = `Rp${a}-${b || 'up'}`;
  const total = (await grab([urlOf(q, 0, 16)]))[0]?.data?.paging?.total_item ?? 0;
  const acc = { slice: { kind: 'gap', label, q }, total_item: total, products: [] };
  const push = (ps) => { for (const p of ps) if (p && p.sku) { if (!seen.has(p.sku)) { seen.set(p.sku, p); added++; } acc.products.push(p); } };

  // 需要多少排序取决于总量：2,400 容量/排序，超出就用更多排序
  const needSorts = Math.min(SORTS.length, Math.max(1, Math.ceil(total / (PER * MAX_PAGE))));
  for (const st of SORTS.slice(0, needSorts)) {
    const pages = await grab(Array.from({ length: MAX_PAGE }, (_, i) => urlOf(q, i * PER, st)));
    for (const j of pages) push(j?.data?.products || []);
  }
  save(RAW, 'gap-' + label.replace(/[^\w.-]/g, '_') + '.json', acc);
  console.log(`[gap] ${label}: 站内 ${total} 件 → 已并入 ${acc.products.length} 条（累计 unique ${seen.size}，新增 ${added}，请求 ${req}）`);
}

save(path.join(ROOT, 'raw'), 'products-all.json', [...seen.values()]);
console.log(`[gap] 完成：${before} → ${seen.size}（新增 ${seen.size - before}），请求 ${req} 次`);
