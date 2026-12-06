/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 抓取脚本 P1：店铺元信息 / Katalog / 首页版式 / 券 / 自提点
 * 文件：scripts/fetch-store.mjs
 * 运行：node scripts/fetch-store.mjs        （可选 --no-layout 跳过版式）
 * 产物：raw/store/*.json                    （原始响应，gitignore 不入库）
 *
 * 抓的是 blibli 店铺「Ranch Market Flagship Store」(RAM-70107) 的官方接口：
 *   ① /backend/search/merchant/RAM-70107…        店铺商品搜索（这里只取 merchant 元信息块）
 *   ② /backend/search/merchants/RAM-70107/get-all-catalog   店铺自有 Katalog（36 个，带封面图+计数）
 *   ③ /backend/officialstore/v2/layout/production?merchantId=RAM-70107  首页版式（14 个区块）
 *   ④ /backend/search/merchants/RAM-70107/product-set       版式里各商品集合的实际商品
 *   ⑤ /backend/product-pickup-point/merchants/RAM-70107/pickup-points   门店自提点（20 家）
 *   ⑥ /backend/search/vouchers?merchantCode=RAM-70107       店铺券（25 张）
 *   ⑦ /backend/official/merchant-favorites/RAM-70107        关注数
 *   ⑧ /backend/search/getFlashSaleProducts…                 闪购（本次为空，仍留档）
 *
 * 约定：所有请求走 lib-cdp 的「页面上下文 fetch」，curl 直连会被 Cloudflare 403。
 * =======================================================================
 */
import path from 'node:path';
import { ROOT, fetchBatch, save } from './lib-cdp.mjs';

/* -------------------------------------------------------------------------
 * 一、常量：源站域名与查询参数
 * ----------------------------------------------------------------------- */
const HOST = 'https://www.blibli.com';
/** 自提点码 + FBB 开关：与原站分享链接里的参数保持一致，保证价格/库存口径一致 */
const P = 'pickupPointCode=PP-3573654&fbbActivated=false';
const RAW = path.join(ROOT, 'raw', 'store');

/* -------------------------------------------------------------------------
 * 二、要抓的 URL 清单（键名 = 落盘文件名）
 * ----------------------------------------------------------------------- */
const TARGETS = {
  /** 店铺元信息：名称 / logo / 评分 / 评价数 / 完成单量 / 服务指标 / 自提点 / 营业时间 */
  'merchant.json': `${HOST}/backend/search/merchant/RAM-70107?${P}&multiCategory=true&defaultPickupPoint=true&showFacet=false&start=0&itemPerPage=1`,
  /** 店铺自有 Katalog（侧边栏/磁片墙的数据源：名称 + 封面图 + 商品数 + facetParam(sc/promo)） */
  'catalogs.json': `${HOST}/backend/search/merchants/RAM-70107/get-all-catalog?${P}`,
  /** 首页版式：components[] 决定首页区块顺序（BANNER / PRODUCT_SET / FEATURED_CATALOG / CUSTOM_CATALOG） */
  'layout.json': `${HOST}/backend/officialstore/v2/layout/production?merchantId=RAM-70107`,
  /** 版式里各商品集合的真实商品（Produk terlaris / Hadiah gratis / 6 组 CUSTOM_CATALOG） */
  'product-set.json': `${HOST}/backend/search/merchants/RAM-70107/product-set?${P}`,
  /** 门店自提点（20 家 Ranch Market 实体店，含地址/城市/经纬度/营业时间） */
  'pickup-points.json': `${HOST}/backend/product-pickup-point/merchants/RAM-70107/pickup-points?selectedPickupPoint=PP-3573654&page=0&size=50`,
  /** 店铺券（面额 / 门槛 / 合作方 logo） */
  'vouchers.json': `${HOST}/backend/search/vouchers?merchantCode=RAM-70107&postalCode=`,
  /** 关注数 / 是否已关注 */
  'merchant-favorites.json': `${HOST}/backend/official/merchant-favorites/RAM-70107`,
  /** 闪购（原站此刻返回空，也留档，便于以后有活动时如实显示进度条） */
  'flash-sale.json': `${HOST}/backend/search/getFlashSaleProducts?${P}&merchantCode=RAM-70107`,
  /** SEO 文案（店铺页 title/description） */
  'seo.json': `${HOST}/backend/content/seo?pageName=MERCHANT&searchTerm=RAM-70107&merchantName=Ranch%20Market%20Flagship%20Store&brand=`,
};

/* -------------------------------------------------------------------------
 * 三、抓取
 * ----------------------------------------------------------------------- */
const names = Object.keys(TARGETS);
const results = await fetchBatch(names.map((n) => TARGETS[n]), { concurrency: 4, retries: 3 });

let ok = 0, fail = [];
for (let i = 0; i < results.length; i++) {
  const r = results[i];
  if (r.status !== 200) { fail.push(`${names[i]} → HTTP ${r.status}`); continue; }
  save(RAW, names[i], r.body);
  ok++;
}

/* -------------------------------------------------------------------------
 * 四、摘要（打印出来核对，parse.mjs 会据此生成 data/）
 * ----------------------------------------------------------------------- */
console.log(`[fetch-store] 成功 ${ok}/${names.length}${fail.length ? '，失败: ' + fail.join(' | ') : ''}`);

try {
  const fs = await import('node:fs');
  const j = (n) => JSON.parse(fs.readFileSync(path.join(RAW, n), 'utf8'));
  const m = j('merchant.json').data.merchant;
  console.log(`[fetch-store] 店铺: ${m.name} | 评分 ${m.decimalRating} | 评价 ${m.reviewCount} | 粉丝 ${j('merchant-favorites.json').data.totalFollowers} | 自提点 ${j('pickup-points.json').data.totalPickupPointsCount}`);
  console.log(`[fetch-store] Katalog: ${j('catalogs.json').data.length} 个 | 券: ${j('vouchers.json').data.voucherDetails.length} 张`);
  console.log(`[fetch-store] 首页版式区块: ${j('layout.json').data.components.map((c) => c.type).join(', ')}`);
  console.log(`[fetch-store] product-set 集合: ${j('product-set.json').data.map((b) => (b.name || b.title) + '(' + (b.products || []).length + ')').join(' | ')}`);
} catch (e) {
  console.log('[fetch-store] 摘要解析跳过：' + e.message);
}
