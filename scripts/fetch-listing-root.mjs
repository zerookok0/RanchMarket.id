/**
 * 侦察/补漏：全店 5 个有效排序 × 20 页补采一次，专门用来找最后漏掉的商品。
 * 运行：node scripts/fetch-listing-root.mjs
 * 说明：源站排序只有 16=Terlaris / 3=Termurah / 4=Termahal / 7=Terpopuler / 1=Terbaru 五个有效值。
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fetchBatch, save } from './lib-cdp.mjs';

const HOST = 'https://www.blibli.com';
const P = 'pickupPointCode=PP-3573654&fbbActivated=false';
const PER = 120, MAX_PAGE = 20, CONC = 6, BATCH = 6;
const SORTS = [16, 3, 4, 7, 1];
const RAW = path.join(ROOT, 'raw', 'listing');

const seen = new Map();
for (const p of JSON.parse(fs.readFileSync(path.join(ROOT, 'raw', 'products-all.json'), 'utf8'))) seen.set(p.sku, p);
const before = seen.size;
let req = 0;

async function grab(urls) {
  const out = [];
  for (let i = 0; i < urls.length; i += BATCH) {
    const res = await fetchBatch(urls.slice(i, i + BATCH), { concurrency: CONC, retries: 3 });
    req += Math.min(BATCH, urls.length - i);
    for (const r of res) { let j = null; if (r.status === 200) { try { j = JSON.parse(r.body); } catch {} } out.push(j); }
  }
  return out;
}

const acc = { slice: { kind: 'root-allsorts' }, products: [] };
for (const st of SORTS) {
  const pages = await grab(Array.from({ length: MAX_PAGE }, (_, i) => `${HOST}/backend/search/merchant/RAM-70107?${P}&start=${i * PER}&itemPerPage=${PER}&sort=${st}`));
  for (const j of pages) for (const p of (j?.data?.products || [])) { acc.products.push(p); if (p.sku && !seen.has(p.sku)) seen.set(p.sku, p); }
  console.log(`[root] sort=${st} 已采，累计 unique ${seen.size}`);
}
save(RAW, 'root-allsorts.json', acc);
save(path.join(ROOT, 'raw'), 'products-all.json', [...seen.values()]);
console.log(`[root] ${before} → ${seen.size}（新增 ${seen.size - before}），请求 ${req} 次`);
