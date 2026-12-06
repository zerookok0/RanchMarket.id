/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 抓取脚本 P4：全量详情富化（L 档 · 17,221 件全做）
 * 文件：scripts/fetch-detail.mjs
 * 运行：node scripts/fetch-detail.mjs                 全量抓（断点续跑，已有文件自动跳过）
 *       node scripts/fetch-detail.mjs --limit=200     先抓 200 件试跑
 *       node scripts/fetch-detail.mjs --concurrency=8
 * 产物：raw/detail/<sku>.json   每件：{id, desc, specs[][], review{count,avg,counts}, reviews[]}
 *
 * 走原站三个 JSON 接口（比抓 400 KB 的 SSR 页快一个数量级）：
 *   ① /backend/product-detail/products/<itemSku>/description?pickupPointCode=PP-3573654
 *   ② /backend/product-detail/products/<itemSku>/specifications?pickupPointCode=PP-3573654
 *   ③ /backend/product-review/public-reviews?page=1&itemPerPage=30&productSku=<sku>
 *      （实测坑：page 从 1 开始；写 page=0 时 data 会返回空数组，只有 summary 有值）
 *
 * 每件商品的字段（写进 data/pd/*.json.gz）：
 *   desc    官方描述纯文本（≤2600 字）
 *   specs   规格表 [[name,value]] （≤14 行）
 *   review  {count, avg, counts{1..5}}  ← 真实评价总数 + 平均分 + 1★–5★ 分布
 *   reviews 前 30 条真实评论 [{u,r,d,t,imgs[],h,av,ver}]（用户/星级/时间/正文/评论图/有用数/头像/已验证买家）
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, fetchBatch } from './lib-cdp.mjs';

/* -------------------------------------------------------------------------
 * 0. 参数
 * ----------------------------------------------------------------------- */
const args = process.argv.slice(2);
const arg = (k, d) => { const hit = args.find((a) => a.startsWith('--' + k + '=')); return hit ? hit.split('=').slice(1).join('=') : d; };
const LIMIT = Number(arg('limit', 0));
const CONC = Number(arg('concurrency', 6));
/** 每件商品的请求数（3 个接口） */
const PER_ITEM = 3;
/** 一批处理多少件商品（10 件 = 30 个 URL ≈ 3–6 MB 返回，够稳） */
const BATCH = Number(arg('batch', 10));
const PICKUP = 'PP-3573654';

const RAW = path.join(ROOT, 'raw');
const OUT = path.join(RAW, 'detail');
fs.mkdirSync(OUT, { recursive: true });

/* -------------------------------------------------------------------------
 * 1. 商品清单（P2 + P2b 合并后的全量）
 * ----------------------------------------------------------------------- */
const products = JSON.parse(fs.readFileSync(path.join(RAW, 'products-all.json'), 'utf8'));
const safe = (s) => String(s).replace(/[^\w-]/g, '_');
const todo = products
  .filter((p) => p && p.sku && !fs.existsSync(path.join(OUT, safe(p.sku) + '.json')))
  .slice(0, LIMIT || products.length);
console.log(`[detail] 全量 ${products.length} 件，待抓 ${todo.length} 件（已有 ${products.length - todo.length} 件跳过）`);

/* -------------------------------------------------------------------------
 * 2. 工具
 * ----------------------------------------------------------------------- */
/** 把接口返回的 HTML 描述去标签成纯文本 */
const clean = (html) => String(html || '')
  .replace(/<\s*br\s*\/?>/gi, '\n')
  .replace(/<\/(p|div|li|tr)>/gi, '\n')
  .replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
  .replace(/\n{3,}/g, '\n\n').trim();

const started = Date.now();
let done = 0, okDesc = 0, okSpec = 0, okRev = 0, okList = 0, fail = 0, reqCount = 0;

/* -------------------------------------------------------------------------
 * 3. 主循环：按批抓、按件写
 * ----------------------------------------------------------------------- */
for (let i = 0; i < todo.length; i += BATCH) {
  const group = todo.slice(i, i + BATCH);
  const urls = [];
  const map = [];
  for (const p of group) {
    const pid = p.sku;
    const item = p.itemSku || pid + '-00001';
    urls.push(`https://www.blibli.com/backend/product-detail/products/${item}/description?pickupPointCode=${PICKUP}`);
    map.push({ pid, kind: 'desc' });
    urls.push(`https://www.blibli.com/backend/product-detail/products/${item}/specifications?pickupPointCode=${PICKUP}&filterDuplicate=true&showProductCodeAndSku=true`);
    map.push({ pid, kind: 'spec' });
    urls.push(`https://www.blibli.com/backend/product-review/public-reviews?page=1&itemPerPage=30&productSku=${encodeURIComponent(pid)}`);
    map.push({ pid, kind: 'rev' });
  }
  const res = await fetchBatch(urls, { concurrency: CONC, retries: 2, timeoutMs: 150000, reqTimeout: 12000 }).catch(function (e) {
    console.log('[detail] 本批失败，跳过（下次重跑会自动补）：' + e.message);
    return null;
  });
  reqCount += urls.length;
  if (!res) { done += group.length; continue; }

  const byId = new Map();
  for (let k = 0; k < res.length; k++) {
    const { pid, kind } = map[k];
    const r = res[k];
    if (!byId.has(pid)) byId.set(pid, { id: pid });
    const rec = byId.get(pid);
    if (r.status !== 200) { fail++; continue; }
    let j; try { j = JSON.parse(r.body); } catch { continue; }

    if (kind === 'desc') {
      const v = (j && j.data && (j.data.value || j.data.description)) || '';
      if (v) { rec.desc = clean(v).slice(0, 2600); okDesc++; }
    } else if (kind === 'spec') {
      const arr = Array.isArray(j && j.data) ? j.data : [];
      if (arr.length) {
        rec.specs = arr.map((x) => [String((x && x.name) || ''), String((x && x.value) || '')]).filter((x) => x[0] && x[1]).slice(0, 14);
        okSpec++;
      }
    } else if (kind === 'rev') {
      const s = j && j.summary;
      if (s && s.rating) rec.review = { count: s.count || 0, avg: s.rating.average || 0, counts: s.rating.counts || {} };
      const list = Array.isArray(j && j.data) ? j.data : [];
      if (list.length) {
        rec.reviews = list.slice(0, 30).map((rv) => ({
          u: String(rv.name || 'Pembeli Blibli').slice(0, 40),
          r: Number(rv.rating || 0),
          d: Number(rv.createdDate || rv.updatedDate || 0),
          t: clean(rv.content || '').slice(0, 600),
          imgs: (rv.images || []).map((im) => (typeof im === 'string' ? im : (im.full || im.thumbnail || ''))).filter(Boolean).slice(0, 3),
          h: Number(rv.likes || 0),
          av: String(rv.avatarUrl || '').slice(0, 200),
          ver: !!rv.verifiedBuyer,
        })).filter((rv) => rv.t || rv.imgs.length);
        okList++;
      }
      okRev++;
    }
  }
  for (const [, rec] of byId) fs.writeFileSync(path.join(OUT, safe(rec.id) + '.json'), JSON.stringify(rec), 'utf8');

  done += group.length;
  if (done % 200 === 0 || done >= todo.length) {
    const min = ((Date.now() - started) / 60000).toFixed(1);
    const rate = done / Math.max(1, (Date.now() - started) / 60000);
    const eta = ((todo.length - done) / Math.max(.1, rate)).toFixed(0);
    console.log(`[detail] ${done}/${todo.length}  描述=${okDesc} 规格=${okSpec} 评分=${okRev} 评论列表=${okList}  失败=${fail}  请求=${reqCount}  ${min}min  剩余约 ${eta}min`);
  }
}

console.log(`[detail] 完成 ${done} 件：描述 ${okDesc} / 规格 ${okSpec} / 评分分布 ${okRev} / 评论列表 ${okList} / 失败 ${fail} / 请求 ${reqCount} 次`);
