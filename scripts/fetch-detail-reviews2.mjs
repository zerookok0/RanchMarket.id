/**
 * =======================================================================
 * 详情富化补抓：热门商品的**后续评论页**
 * 文件：scripts/fetch-detail-reviews2.mjs
 * 运行：node scripts/fetch-detail-reviews2.mjs
 * 产物：就地合并回 raw/detail/<sku>.json 的 reviews 数组（按「姓名+时间+正文」去重）
 *
 * 为什么需要：
 *   评论接口实测 `page=1&itemPerPage=30` → 一页最多 30 条；
 *   评价数 ≥ 31 的商品第一页只拿到 30 条，后面几页没抓（213 件商品 ≈ 297 页，成本极低）。
 *   评价数 < 30 的商品第一页就已覆盖全部**公开**评论（源站本身有部分评论不公开/无正文）。
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fetchBatch } from './lib-cdp.mjs';

const DIR = path.join(ROOT, 'raw', 'detail');
const PER = 30;
const MAX_PAGES = 3;      // 第 2..3 页（再往后的评论量极小，收益递减）

const clean = (html) => String(html || '')
  .replace(/<\s*br\s*\/?>/gi, '\n').replace(/<\/(p|div|li|tr)>/gi, '\n')
  .replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/\n{3,}/g, '\n\n').trim();

/** 收集需要补抓的商品（评价数 ≥ 31 → 至少有第 2 页） */
const targets = [];
for (const f of fs.readdirSync(DIR)) {
  if (!f.endsWith('.json')) continue;
  let rec; try { rec = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')); } catch (e) { continue; }
  const count = (rec.review && rec.review.count) || 0;
  if (count >= PER + 1) targets.push(rec.id);
}
console.log(`[rv2] 需要补抓后续页的商品 ${targets.length} 件（评价数 ≥ ${PER + 1}）`);

const keyOf = (r) => [r.u, r.d, String(r.t).slice(0, 40)].join('|');
const urls = [];
const map = [];
for (const sku of targets) {
  for (let page = 2; page <= MAX_PAGES; page++) {
    urls.push(`https://www.blibli.com/backend/product-review/public-reviews?page=${page}&itemPerPage=${PER}&productSku=${encodeURIComponent(sku)}`);
    map.push({ sku, page });
  }
}

let added = 0;
for (let i = 0; i < urls.length; i += 48) {
  const chunk = urls.slice(i, i + 48);
  const res = await fetchBatch(chunk, { concurrency: 10, retries: 2, timeoutMs: 120000, reqTimeout: 12000 });
  for (let k = 0; k < chunk.length; k++) {
    const r = res[k];
    if (r.status !== 200) continue;
    let j; try { j = JSON.parse(r.body); } catch (e) { continue; }
    const list = Array.isArray(j.data) ? j.data : [];
    if (!list.length) continue;
    const file = path.join(DIR, String(map[i + k].sku).replace(/[^\w-]/g, '_') + '.json');
    let rec; try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { continue; }
    rec.reviews = rec.reviews || [];
    const seen = new Set(rec.reviews.map(keyOf));
    for (const rv of list) {
      const item = {
        u: String(rv.name || 'Pembeli Blibli').slice(0, 40),
        r: Number(rv.rating || 0), d: Number(rv.createdDate || rv.updatedDate || 0),
        t: clean(rv.content || '').slice(0, 600),
        imgs: (rv.images || []).map((im) => (typeof im === 'string' ? im : (im.full || im.thumbnail || ''))).filter(Boolean).slice(0, 3),
        h: Number(rv.likes || 0), av: String(rv.avatarUrl || '').slice(0, 200), ver: !!rv.verifiedBuyer,
      };
      if (!item.t && !item.imgs.length) continue;
      if (seen.has(keyOf(item))) continue;
      seen.add(keyOf(item)); rec.reviews.push(item); added++;
    }
    fs.writeFileSync(file, JSON.stringify(rec), 'utf8');
  }
  console.log(`[rv2] ${Math.min(i + 48, urls.length)}/${urls.length} 条请求，新增评论 ${added}`);
}
console.log(`[rv2] 完成：新增真实评论 ${added} 条`);
