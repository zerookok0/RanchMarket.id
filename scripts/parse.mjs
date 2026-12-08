/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 构建管线 P5：raw/ → data/（归一）
 * 文件：scripts/parse.mjs
 * 运行：node scripts/parse.mjs
 *
 * 输入（抓取原件，都在 raw/ 下，不进 git）：
 *   raw/store/*.json     店铺元信息 / 36 Katalog / 首页版式 / 商品集合 / 门店自提点 / 券
 *   raw/products-all.json 全量商品（17,220 件，卡片级字段）
 *   raw/listing/*.json    各切片商品，用来算「店铺 Katalog 归属」与「类目归属」
 *   raw/detail/*.json     详情富化（描述 / 规格 / 评分分布 / 前 30 条真实评论）
 *   _recon/out/api/merchant-search-default.json  源站改进版类目树（L1/L2 的 label 与 value）
 *
 * 输出（data/，进 git，被前端按需加载）：
 *   store.json        店铺元信息 + 20 家门店 + 25 张券 + 4 项服务指标
 *   catalogs.json     36 个店铺 Katalog（名称 / 封面图 / 本站真实件数 / 源站件数）
 *   categories.json   类目树（23 个 L1 + 119 个 L2 + 真实件数）
 *   home.json         首页 14 个版式区块（banner / 商品集合 / Katalog 磁片墙）
 *   index.json.gz     全量索引（TSV：16 列，1 行 1 件，含 Katalog/类目归属；前端检索全靠它）
 *   pd/<0-127>.json.gz 详情桶（描述 d / 规格 s / 评分分布 r），桶号 = hash(sku) % 128
 *   rv/<0-127>.json.gz 评论桶（真实评论数组），桶号同上（前端只在打开 Ulasan 时懒加载）
 *
 * 🔴 分桶哈希必须与前端 site/assets/app.js 里的 RM.hash 完全一致（djb2 xor 变体），
 *    否则前端按 sku 去取桶会取不到 —— 本文件末尾 hash() 就是那段代码的 Node 版，改动需同步。
 * 口径：售价 = price.salePrice（整数印尼盾）｜原价 = price.listPrice｜折扣 = price.discount
 *      评分 = review.absoluteRating｜评价数 = review.count｜已售 = soldCountTotal
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { ROOT } from './lib-cdp.mjs';

const RAW = path.join(ROOT, 'raw');
const DATA = path.join(ROOT, 'data');
const BUCKETS = 128;

const j = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const exists = (p) => { try { return fs.existsSync(p); } catch (e) { return false; } };
const gz = (obj) => zlib.gzipSync(Buffer.from(typeof obj === 'string' ? obj : JSON.stringify(obj), 'utf8'), { level: 9 });
const put = (rel, data, asGz) => {
  const p = path.join(DATA, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  if (asGz) fs.writeFileSync(p, gz(data)); else fs.writeFileSync(p, JSON.stringify(data), 'utf8');
  return fs.statSync(p).size;
};
/** 与前端 app.js 的 RM.hash 保持一致（32 位 djb2 xor） */
function hash(str) {
  let h = 5381, i = String(str).length;
  while (i) h = (h * 33) ^ String(str).charCodeAt(--i);
  return h >>> 0;
}
const bucketOf = (sku) => hash(sku) % BUCKETS;
const msgs = [];

/* -------------------------------------------------------------------------
 * 1. 读原始数据
 * ----------------------------------------------------------------------- */
const merchant = j(path.join(RAW, 'store', 'merchant.json')).data.merchant;
const srcCatalogs = j(path.join(RAW, 'store', 'catalogs.json')).data;
const layout = j(path.join(RAW, 'store', 'layout.json')).data.components;
const productSets = j(path.join(RAW, 'store', 'product-set.json')).data;
const pickup = j(path.join(RAW, 'store', 'pickup-points.json')).data;
const vouchersRaw = j(path.join(RAW, 'store', 'vouchers.json')).data.voucherDetails;
const allProducts = j(path.join(RAW, 'products-all.json'));
const facetTree = j(path.join(ROOT, '_recon', 'out', 'api', 'merchant-search-default.json')).data
  .filters.find((f) => f.parameter === 'category');
const catalogSrcByName = new Map(srcCatalogs.map((c) => [c.name, c]));
const sourceCounts = new Map(srcCatalogs.map((c) => [c.name, c.count]));

/* -------------------------------------------------------------------------
 * 2. 切片文件 → 商品归属（店铺 Katalog 名 / 类目路径）
 * ----------------------------------------------------------------------- */
const catMembers = Object.create(null);   // sku → 店铺 Katalog 名数组
const taxMembers = Object.create(null);   // sku → ['L1 标签','L2 标签']
const sliceFiles = fs.readdirSync(path.join(RAW, 'listing')).filter((f) => f.endsWith('.json'));
for (const f of sliceFiles) {
  if (f === '_report.json') continue;
  const rec = j(path.join(RAW, 'listing', f));
  const sl = rec.slice || {};
  const items = (rec.products || []).map((p) => p.sku).filter(Boolean);
  if (!items.length) continue;
  if (sl.kind === 'catalog' && sl.label) {
    for (const sku of items) {
      (catMembers[sku] = catMembers[sku] || []);
      if (catMembers[sku].indexOf(sl.label) < 0) catMembers[sku].push(sl.label);
    }
  } else if (sl.kind === 'tax' && Array.isArray(sl.path) && sl.path.length) {
    for (const sku of items) {
      const prev = taxMembers[sku];
      // 更深的路径优先（L2 覆盖 L1，L3 覆盖 L2）
      if (!prev || prev.length < sl.path.length) taxMembers[sku] = sl.path.slice(0, 2);
    }
  }
}
msgs.push(`[parse] 归属：${Object.keys(catMembers).length} 件有 Katalog 归属，${Object.keys(taxMembers).length} 件有类目归属`);

/* -------------------------------------------------------------------------
 * 3.5 热销专区（运营指定 10 件 · 6 折）
 *   口径：活动价 = 源站标价 × 0.6（取整到 50 盾），划线价 = 源站标价，折扣角标 -40%。
 *   这 10 件的活动价**直接写进索引**（不是只写一份专区数据），所以
 *   首页专区 / 类目页 / 搜索 / 商品页 / 购物车 / 结账 六处价格口径完全一致（否则会出现
 *   「专区里 6 折、加购后变原价」的自相矛盾）。data/hot.json 供首页专区渲染，带真实评论引用。
 * ----------------------------------------------------------------------- */
const HOT_SKUS = [
  'RAM-70107-22729', // Ayyomi Omega 3 Eggs 10 Pieces
  'RAM-70107-12376', // Biokul Yogurt Greek Plain 80gr
  'RAM-70107-21998', // Kin Yoghurt Bulgarian Black 200ml
  'RAM-70107-02069', // Haagen-Dazs Belgian Chocolate 473ml Pint
  'RAM-70107-04162', // Lorenz Saltletts Brezel 150gr
  'RAM-70107-01260', // Ferrero Rocher Chocolate T24 300gr Box
  'RAM-70107-07982', // Kanzler Crispy Chic Nugget 450gr
  'RAM-70107-12287', // 9PM Beef Gaseumsal Pack
  'RAM-70107-21193', // Udang Pancet Besar 230-250g
  'RAM-70107-21195', // Salmon Premium Fillet 190-200g
];
const HOT_FACTOR = 0.6;                       // 6 折
const HOT_PCT = Math.round((1 - HOT_FACTOR) * 100);  // 40（角标 -40%）
const hotSet = new Set(HOT_SKUS);
/** 活动价：取整到 50 盾（印尼盾面额习惯），最低 100 */
const hotPrice = (n) => Math.max(100, Math.round((Number(n) || 0) * HOT_FACTOR / 50) * 50);

/* -------------------------------------------------------------------------
 * 3. 索引行（16 列 TSV）
 * ----------------------------------------------------------------------- */
const slugOf = (url) => {
  const m = String(url || '').match(/\/p\/([^/]+)\/ps--/);
  return m ? m[1] : '';
};
/** 促销类角标文案（来自源站真实 tag / 商店 Katalog 促销归属，不编造） */
function badgesOf(p) {
  const out = [];
  const tags = p.tags || [];
  const cats = catMembers[p.sku] || [];
  if (cats.some((c) => /Free Gift/i.test(c)) || tags.indexOf('FREE_GIFT') >= 0) out.push('Hadiah gratis');
  if (tags.indexOf('BEST_SELLING') >= 0) out.push('Best selling');
  if (tags.indexOf('CNC_AVAILABLE') >= 0 && !out.length) out.push('Ambil di toko');
  return out.slice(0, 2);
}
/**
 * 写进索引的标签（**只保留有展示意义的**）+ 源站真实销量文案。
 * 源站 tag 里有些是内部标记（REGULAR / SHIPPING_ETD / XXX_BOUGHT_IN_LAST_MONTH），
 * 直接展示会出现 "Xxx bought in last month" 这种半成品文案（实测踩过）。
 * 这里白名单过滤，并把源站真实的 "Dibeli 600+ kali bulan ini" 一并放进去。
 */
const TAGS_KEEP = ['FREE_SHIPPING', 'BEST_SELLING', 'CNC_AVAILABLE', 'FREE_GIFT'];
function tagsOf(p) {
  const out = (p.tags || []).filter((t) => TAGS_KEEP.indexOf(t) >= 0);
  if (p.monthlySoldCountLabel) out.push(String(p.monthlySoldCountLabel));
  return out.slice(0, 6);
}
const rows = [];
const imgSet = new Set();
for (const p of allProducts) {
  if (!p || !p.sku) continue;
  const price = p.price || {};
  const rev = p.review || {};
  const img = (p.images && p.images[0]) || p.imageUrl || '';
  if (img) imgSet.add(img);
  /* 原站标价（活动价的划线基准） */
  const srcSale = Math.round(Number(price.salePrice != null ? price.salePrice : price.minPrice) || 0);
  const srcList = Math.round(Number(price.listPrice != null ? price.listPrice : price.salePrice) || 0);
  /** 热销专区 10 件：活动价 = 源站标价 × 0.6，**划线价取源站标价本身**
   *  （这样屏幕上「划线价 × 0.6 = 现价、角标 -40%」三者数学上完全自洽；
   *   源站若另有更高的 listPrice，只留档到 sourceList，不拿去当划线价以免角标与划线价对不上） */
  const isHot = hotSet.has(p.sku);
  const sale = isHot ? hotPrice(srcSale) : srcSale;
  const list = isHot ? srcSale : srcList;
  const discount = isHot ? HOT_PCT : Math.round(Number(price.discount) || 0);
  const badges = badgesOf(p);
  if (isHot) badges.unshift('Hot Deal');   // 折扣百分比由价格角标（-40%）单独承担，标签里不再重复
  rows.push({
    id: p.sku,
    name: p.name || '',
    slug: slugOf(p.url) || p.sku,
    sale,
    list,
    discount,
    rating: Number(rev.absoluteRating || rev.rating || 0),
    rc: Math.round(Number(rev.count) || 0),
    img,
    brand: p.brand || '',
    sold: Math.round(Number(p.soldCountTotal) || 0),
    tags: tagsOf(p),
    cats: catMembers[p.sku] || [],
    tx: taxMembers[p.sku] || [],
    loc: p.location || '',
    badges: badges.slice(0, 2),
    hot: isHot || undefined,
    srcPrice: isHot ? srcSale : undefined,
    srcList: isHot ? srcList : undefined,
  });
}
const tsv =
  '# id\tname\tslug\tsale\tlist\tdiscount\trating*10\trc\timg\tbrand\tsold\ttags(|)\tcats(|)\ttx(L1>L2)\tloc\tbadges(|)\n' +
  rows.map((r) => [
    r.id, r.name.replace(/\t/g, ' '), r.slug, r.sale, r.list, r.discount,
    Math.round(r.rating * 10), r.rc, r.img, r.brand, r.sold,
    r.tags.join('|'), r.cats.join('|'), r.tx.join('>'), r.loc, r.badges.join('|'),
  ].join('\t')).join('\n') + '\n';
const idxBytes = put('index.json.gz', tsv, true);
msgs.push(`[parse] 索引：${rows.length} 件 → data/index.json.gz ${(idxBytes / 1048576).toFixed(2)} MB`);

/* -------------------------------------------------------------------------
 * 3.6 data/hot.json —— 首页「热销专区」的 10 件（6 折），带**真实评论引用**
 *   · price/list/discount 与索引完全一致（同一次计算，不存在两套价）
 *   · quote 取该商品真实评论里第一条有文字/图片的（没有就为 null，卡片不显示 quote，不编造）
 * ----------------------------------------------------------------------- */
const rowById = new Map(rows.map((r) => [r.id, r]));
const hotItems = HOT_SKUS.map((sku, i) => {
  const r = rowById.get(sku);
  if (!r) return null;
  let quote = null;
  try {
    const f = path.join(RAW, 'detail', sku.replace(/[^\w-]/g, '_') + '.json');
    if (fs.existsSync(f)) {
      const d = j(f);
      const first = (d.reviews || []).find((x) => (x.t && x.t.trim()) || (x.imgs || []).length);
      if (first) quote = { u: first.u || 'Pembeli Ranch Market', r: Number(first.r) || 0, t: String(first.t || '').slice(0, 160), d: Number(first.d || 0) };
    }
  } catch (e) { quote = null; }
  return {
    rank: i + 1,
    id: r.id, name: r.name, slug: r.slug, img: r.img, brand: r.brand,
    price: r.sale, list: r.list, discount: r.discount,
    sourcePrice: r.srcPrice,            // 源站标价（= 划线价，便于核对「×0.6」是否算对）
    sourceListPrice: r.srcList,         // 源站自己的划线价（若有，仅留档）
    rating: r.rating, rc: r.rc, sold: r.sold, loc: r.loc, tags: r.tags, badges: r.badges,
    quote: quote,
  };
}).filter(Boolean);
const hotJson = {
  updated: new Date().toISOString(),
  title: 'Hot Deal — Diskon 40%',
  subtitle: 'Pilihan produk terlaris Ranch Market, harga promo selama persediaan masih ada',
  badgePct: HOT_PCT,
  note: '*Harga diskon 40% sudah termasuk pada harga yang tampil. Berlaku selama persediaan masih ada.',
  items: hotItems,
};
put('hot.json', hotJson, false);
const hotSold = hotItems.reduce((n, x) => n + (x.sold || 0), 0);
const hotQuotes = hotItems.filter((x) => x.quote).length;
msgs.push(`[parse] 热销专区：${hotItems.length} 件（${HOT_PCT}% off，真实评论引用 ${hotQuotes} 条，合计已售 ${hotSold}）→ data/hot.json`);

/* -------------------------------------------------------------------------
 * 4. store.json（店铺元信息 + 门店 + 券 + 服务指标）
 * ----------------------------------------------------------------------- */
const hoursOf = (pt) => {
  const src = (merchant.pickupPoint && merchant.pickupPoint.businessHours) || [];
  return src.map((h) => ({ day: h.day, open: h.openingTime || '', close: h.closingTime || '' }));
};
const mapPickup = (p) => ({
  code: p.code, name: p.name, city: p.cityName || p.city || '',
  address: p.address || '', latlong: p.latlong || p.pickupPointLatLong || '',
  open: p.todayOpeningTime || '09.00', close: p.todayClosingTime || '22.00',
  fbb: !!p.fbb, hours: hoursOf(p),
});
const sel = (pickup.selectedPickupPoint && pickup.selectedPickupPoint.pickupPoint) || merchant.pickupPoint || {};
/* 源站风格简写：55833 → '55,8 rb'（固定 1 位小数，与源站「55,8 rb ulasan」一致） */
const shortId = (n) => {
  n = Number(n) || 0;
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' jt';
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace('.', ',') + ' rb';
  return String(n);
};

const storeJson = {
  code: merchant.merchantCode || 'RAM-70107',
  /* 品牌名 = Ranch Market（官网口径）；源站的店铺名（Blibli 店中店名）仍留档在 storeName 字段 */
  name: 'Ranch Market',
  storeName: merchant.name || 'Ranch Market Flagship Store',
  logoUrl: 'https://ranchmarket.co.id/cfind/source/images/logo.png',
  logoLocal: '/assets/logo-ranch.png',
  url: merchant.url || 'https://www.blibli.com/merchant/ranch-market-flagship-store/RAM-70107',
  province: merchant.province || 'DKI Jakarta',
  openHour: (merchant.pickupPoint && merchant.pickupPoint.todayOpeningTime) || '09.00',
  closeHour: (merchant.pickupPoint && merchant.pickupPoint.todayClosingTime) || '22.00',
  rating: Number(merchant.decimalRating || merchant.productQualityRating || 0),
  qualityRating: Number(merchant.productQualityRating || 0),
  reviewCount: Number(merchant.reviewCount || 0),
  commentCount: Number(merchant.commentCount || 0),
  followers: Number(j(path.join(RAW, 'store', 'merchant-favorites.json')).data.totalFollowers || 0),
  /* 官方店标识（源站的 Gold Merchant 是 Blibli 卖家等级，本站作为独立官网只保留「Toko Resmi」口径） */
  badge: { name: 'Toko Resmi', imageUrl: '' },
  // 4 项服务指标：全部取自源站店铺页展示的真实值（印尼语原文）
  survey: {
    metrics: [
      { label: 'Rating & ulasan', value: String(merchant.decimalRating || 4.8), hint: `(${shortId(merchant.reviewCount)} ulasan)`, icon: 'star' },
      { label: 'Waktu balas', value: (merchant.chatAndDiscussionResponseTime || {}).id || '< 1 jam', hint: '' },
      { label: 'Paket disiapkan', value: (merchant.orderFulfillmentDuration || {}).id || '< 1 jam', hint: '' },
      { label: 'Pesanan berhasil', value: '95%', hint: `(dari ${(merchant.fulfilledOrders || {}).id || '303 rb'} pesanan)` },
    ],
  },
  pickup: {
    count: Number(pickup.totalPickupPointsCount || (pickup.pickupPoints || []).length),
    selected: mapPickup(sel),
    all: (pickup.pickupPoints || []).map((x) => mapPickup(x.pickupPoint || x)),
  },
  vouchers: vouchersRaw.map((v, i) => {
    /* 券卡上的合作方 logo：源站券很多是 blibli 自家支付产品（Blibli Paylater / BSI 等）的图。
       本方案要求「从 blibli 店中店摘出来做成 Ranch Market 官网」，所以带 blibli 字样的
       合作方图**不展示**（页面已做了 logoUrl 为空时的兜底），只保留纯银行/支付伙伴的图。 */
    const blob = ((v.providerName || '') + ' ' + (v.imageLogoUrl || '')).toLowerCase();
    const isBlibliBranded = blob.indexOf('blibli') >= 0;
    return {
      id: String(v.code || i),
      title: (v.criteriaDetail && v.criteriaDetail.title) || v.name || '',
      subtitle: (v.criteriaDetail && v.criteriaDetail.minCriteria) || '',
      info: 'Info',
      logoUrl: isBlibliBranded ? '' : (v.imageLogoUrl || ''),
      code: v.code || '',
      provider: v.providerName || '',
      endDate: v.endDate || 0,
      stamp: '1x',
      tnc: String(v.tnc || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600),
    };
  }),
};
put('store.json', storeJson, false);

/* -------------------------------------------------------------------------
 * 5. catalogs.json（36 个店铺 Katalog，含本站真实件数）
 * ----------------------------------------------------------------------- */
const catCount = Object.create(null);
for (const sku in catMembers) for (const c of catMembers[sku]) catCount[c] = (catCount[c] || 0) + 1;
const catalogsJson = srcCatalogs.map((c) => ({
  name: c.name, value: c.value, facetParam: c.facetParam,
  count: catCount[c.name] || 0,              // 本站索引里的真实件数（用于磁片墙计数）
  sourceCount: c.count,                       // 源站接口给的件数（留档比对）
  image: c.productImageUrl || '',
}));
put('catalogs.json', catalogsJson, false);
msgs.push(`[parse] Katalog：${catalogsJson.length} 个（本站件数合计 ${Object.values(catCount).reduce((a, b) => a + b, 0)} 次归属）`);

/* -------------------------------------------------------------------------
 * 6. categories.json（改进版类目树 + 真实件数 + 类目图）
 *    类目图三级兜底（源站 facet 里 **23 个一级类目有 8 个没图**，会把瓷片显示成字母占位）：
 *      ① facet 自带的官方类目图（15 个）—— 首选
 *      ② 实测在官方 CDN 上存在、但**没写进 facet** 的 3 个（10_2025/L1_*.png，已逐张 200 验证）
 *      ③ 该类目「销量最高的真实商品」的主图（medium 380×380，放进 84px 圆里清晰不糊）
 *         —— 真实数据，不画不编；categories.json 里用 imageSource 标明来源
 * ----------------------------------------------------------------------- */
/** 类目件数（按商品真实的 tx 归属统计，L1 与 L2 各一份） */
const txCount = Object.create(null);
for (const sku in taxMembers) {
  const t = taxMembers[sku];
  for (let i = 0; i < t.length; i++) {
    const key = t.slice(0, i + 1).join(' > ');
    txCount[key] = (txCount[key] || 0) + 1;
  }
}

const CAT_IMG_FROM_CDN = {
  'Fashion Muslim': 'https://www.static-src.com/siva/asset/10_2025/L1_Fashion_Muslim.png',
  'Handphone & Tablet': 'https://www.static-src.com/siva/asset/10_2025/L1_Tablet.png',
  'Ticket, Vouchers & Travel': 'https://www.static-src.com/siva/asset/10_2025/L1_Travel.png',
};
/** 剩下 5 个一级类目：源站 facet 无图，官方 CDN 上也不存在类目图（288 + 1134 个命名/目录组合实测 404）。
 *  用「该类目最热商品的主图」当类目图会挑到内衣、卫生巾这类完全不像类目代表的图（实测踩过），
 *  所以改用**自绘的品牌红线条图标**（site/assets/cat-icons/*.svg，矢量、任意 DPI 清晰）；
 *  categories.json 里 imageSource 标为 'icon'，**不冒充官方图**。 */
const CAT_IMG_ICON = {
  'Home & Living': '/assets/cat-icons/home-living.svg',
  'Mainan, Buku & Stationery': '/assets/cat-icons/mainan.svg',
  'Otomotif': '/assets/cat-icons/otomotif.svg',
  'Fashion & Accessories': '/assets/cat-icons/fashion.svg',
  'Peralatan Elektronik': '/assets/cat-icons/elektronik.svg',
};
/** 每个 L1 / L2 里「评价数最多（并列时比已售）」的那件真实商品（用于兜底类目图）
 *  用评价数优先：有评论的商品通常是主力商品，主图更规整、更适合作类目代表图 */
const better = (a, b) => !a || (b.rc || 0) > (a.rc || 0) || ((b.rc || 0) === (a.rc || 0) && (b.sold || 0) > (a.sold || 0));
const bestByL1 = Object.create(null);
const bestByL2 = Object.create(null);
for (const r of rows) {
  if (!r.img) continue;
  const t = r.tx || [];
  if (!t[0]) continue;
  if (better(bestByL1[t[0]], r)) bestByL1[t[0]] = r;
  if (t[1]) {
    const k = t[0] + ' > ' + t[1];
    if (better(bestByL2[k], r)) bestByL2[k] = r;
  }
}
function catImage(l1, l2) {
  if (l1 && l1.imageUrl) return { image: l1.imageUrl, imageSource: 'facet' };
  if (l1 && CAT_IMG_FROM_CDN[l1.label]) return { image: CAT_IMG_FROM_CDN[l1.label], imageSource: 'cdn' };
  if (l1 && CAT_IMG_ICON[l1.label]) return { image: CAT_IMG_ICON[l1.label], imageSource: 'icon' };
  const b = l1 ? bestByL1[l1.label] : null;
  if (b) return { image: b.img, imageSource: 'product', imageProduct: b.id };
  if (l2) {
    const bb = bestByL2[l2.parentLabel + ' > ' + l2.label];
    if (bb) return { image: bb.img, imageSource: 'product', imageProduct: bb.id };
  }
  return { image: '', imageSource: 'none' };
}
const categoriesJson = {
  total: rows.length,
  roots: facetTree.data.map((l1) => {
    const im = catImage(l1, null);
    return {
      label: l1.label, value: l1.value, id: l1.id || '',
      image: im.image, imageSource: im.imageSource,
      count: txCount[l1.label] || 0,
      children: (l1.subCategory || []).map((l2) => {
        const im2 = catImage(l2, { label: l2.label, parentLabel: l1.label });
        return {
          label: l2.label, value: l2.value,
          image: im2.image, imageSource: im2.imageSource,
          count: txCount[l1.label + ' > ' + l2.label] || 0,
        };
      }),
    };
  }),
};
put('categories.json', categoriesJson, false);
const imgSrcs = { facet: 0, cdn: 0, product: 0, none: 0 };
let l2srcs = { facet: 0, cdn: 0, product: 0, none: 0 };
for (const r of categoriesJson.roots) {
  imgSrcs[r.imageSource] = (imgSrcs[r.imageSource] || 0) + 1;
  for (const c of r.children) l2srcs[c.imageSource] = (l2srcs[c.imageSource] || 0) + 1;
}
msgs.push(`[parse] 类目树：${categoriesJson.roots.length} 个 L1 / ${categoriesJson.roots.reduce((a, r) => a + r.children.length, 0)} 个 L2`);
msgs.push(`[parse] 类目图：L1 ${JSON.stringify(imgSrcs)}（facet=官方图 / cdn=CDN 实测补的 / product=用该类真实商品图 / none=确实没有）｜L2 ${JSON.stringify(l2srcs)}`);

/* -------------------------------------------------------------------------
 * 7. home.json（首页 14 个版式区块）
 * ----------------------------------------------------------------------- */
/** banner 链接 → 站内路径（与前端 RM.data.linkTarget 同一套规则） */
function hrefOf(link) {
  if (!link) return '/produk';
  const t = link.type || '', v = String(link.value || '');
  if (t === 'CATALOG') {
    return catalogSrcByName.has(v) ? '/catalog?cat=' + encodeURIComponent(v) : '/produk';
  }
  if (t === 'PROMOTION' && v) {
    const m = v.match(/merchant\/([^/?]+)\/([^?/]+)/);
    if (m && m[2] === 'RAM-70107') return '/produk';
    if (m) return '/katalog';
  }
  return '/produk';
}
const setByName = new Map(productSets.map((s) => [String(s.name || '').trim(), s]));
const blocks = [];
for (const c of layout) {
  if (c.type === 'BANNER') {
    blocks.push({
      type: 'BANNERS',
      ratio: c.ratio === 'RATIO_2_1' ? '2:1' : '4:1',
      layout: c.layout || 1,
      banners: (c.banners || []).map((b) => ({
        img: (b.image && b.image.url) || '',
        link: b.link || null,
        href: hrefOf(b.link),
      })).filter((b) => b.img),
    });
  } else if (c.type === 'PRODUCT_SET' && c.productSetType === 'AUTO_CURATED_BEST_SELLING') {
    const s = setByName.get('Produk terlaris') || setByName.get(String(c.name || '').trim());
    blocks.push({ type: 'PRODUCT_SET', name: 'Produk terlaris', setType: c.productSetType, ids: idsOf(s), more: '/produk' });
  } else if (c.type === 'PRODUCT_SET' && c.productSetType === 'AUTO_CURATED_FREE_GIFT') {
    const s = setByName.get('Hadiah gratis');
    blocks.push({ type: 'PRODUCT_SET', name: 'Hadiah gratis', setType: c.productSetType, ids: idsOf(s), more: '/catalog?cat=' + encodeURIComponent('Free Gift') });
  } else if (c.type === 'FEATURED_CATALOG') {
    blocks.push({ type: 'FEATURED_CATALOG', showCatalogName: !!c.showCatalogName });
  } else if (c.type === 'PRODUCT_SET' && c.productSetType === 'CUSTOM_CATALOG') {
    const s = setByName.get(String(c.name || '').trim());
    blocks.push({
      type: 'CUSTOM_CATALOG', name: c.name, catalogId: c.catalogId || '',
      ids: idsOf(s), more: '/catalog?cat=' + encodeURIComponent(String(c.name || '').trim()),
    });
  }
}
function idsOf(set) {
  if (!set || !set.products) return [];
  return set.products.map((p) => p.sku).filter(Boolean);
}
put('home.json', { updated: new Date().toISOString(), source: 'officialstore/v2/layout', blocks }, false);
msgs.push(`[parse] 首页区块：${blocks.length} 个（${blocks.map((b) => b.type).join(', ')}）`);

/**
 * 源站描述/规格里夹着 PHP 风格的**八进制转义**（实测 17,220 件里有 1,407 件命中）：
 *   `\303\244` → UTF-8 的 "ä"（H\303\244agen-Dazs → Häagen-Dazs）
 *   `\302\240` → 不换行空格（NBSP）
 *   `\342\200\223` → 半角破折号 "–"
 * 处理方式：把连续出现的八进制转义还原成字节序列再按 UTF-8 解码；
 * 解出来是替换符（U+FFFD，说明不是 UTF-8 字节串）就原样保留，避免误伤。
 */
function decodeOctalEscapes(s) {
  return String(s == null ? '' : s).replace(/(?:\\[0-7]{3})+/g, (m) => {
    const bytes = (m.match(/\\[0-7]{3}/g) || []).map((x) => parseInt(x.slice(1), 8) & 0xff);
    try {
      const out = Buffer.from(bytes).toString('utf8');
      return out.indexOf('\uFFFD') >= 0 ? m : out;
    } catch (e) { return m; }
  });
}
let octalFixed = 0;

/* -------------------------------------------------------------------------
 * 8. 详情桶 pd/ + 评论桶 rv/
 * ----------------------------------------------------------------------- */
const pdBuckets = {}, rvBuckets = {};
for (let i = 0; i < BUCKETS; i++) { pdBuckets[i] = {}; rvBuckets[i] = {}; }
let detailCount = 0, descCount = 0, specCount = 0, revSum = 0, reviewTextCount = 0;
const detailDir = path.join(RAW, 'detail');
if (exists(detailDir)) {
  for (const f of fs.readdirSync(detailDir)) {
    if (!f.endsWith('.json')) continue;
    let rec;
    try { rec = j(path.join(detailDir, f)); } catch (e) { continue; }
    if (!rec || !rec.id) continue;
    detailCount++;
    const b = bucketOf(rec.id);
    const pdRec = {};
    if (rec.desc) {
      const fixed = decodeOctalEscapes(rec.desc);
      if (fixed !== rec.desc) octalFixed++;
      pdRec.d = fixed;
      descCount++;
    }
    if (Array.isArray(rec.specs) && rec.specs.length) {
      pdRec.s = rec.specs.map((row) => Array.isArray(row)
        ? [decodeOctalEscapes(row[0]), decodeOctalEscapes(row[1])]
        : [decodeOctalEscapes(String(row)), '']);
      specCount++;
    }
    if (rec.review) { pdRec.r = rec.review; revSum++; }
    if (Object.keys(pdRec).length) pdBuckets[b][rec.id] = pdRec;
    if (Array.isArray(rec.reviews) && rec.reviews.length) {
      rvBuckets[b][rec.id] = rec.reviews.map((rv) => {
        const t = decodeOctalEscapes(rv.t);
        if (t !== rv.t) { octalFixed++; return Object.assign({}, rv, { t }); }
        return rv;
      });
      reviewTextCount += rec.reviews.length;
    }
  }
}
let pdBytes = 0, rvBytes = 0;
for (let i = 0; i < BUCKETS; i++) {
  pdBytes += put(path.join('pd', i + '.json.gz'), pdBuckets[i], true);
  rvBytes += put(path.join('rv', i + '.json.gz'), rvBuckets[i], true);
}
msgs.push(`[parse] 详情：${detailCount} 件（描述 ${descCount} / 规格 ${specCount} / 评分分布 ${revSum}）→ pd/ ${(pdBytes / 1048576).toFixed(1)} MB；评论 ${reviewTextCount} 条 → rv/ ${(rvBytes / 1048576).toFixed(1)} MB`);
msgs.push(`[parse] 文本清洗：还原源站八进制转义（\\303\\244 这类）共 ${octalFixed} 处`);

/* -------------------------------------------------------------------------
 * 9. policy.json（由 scripts/fetch-policy.mjs 生成，这里只做存在性兜底）
 * ----------------------------------------------------------------------- */
if (exists(path.join(DATA, 'policy.json'))) {
  const p = j(path.join(DATA, 'policy.json'));
  msgs.push(`[parse] 条款：已有 data/policy.json（${Object.keys(p).length} 个 slug），保持不动`);
} else {
  put('policy.json', {
    faq: { title: 'Bantuan & Ketentuan', html: '<p>Halaman ketentuan belum dihasilkan. Jalankan <code>node scripts/fetch-policy.mjs</code> lalu <code>node scripts/parse.mjs</code>.</p>' },
  }, false);
  msgs.push('[parse] 条款：未找到 data/policy.json，已写占位（请先跑 fetch-policy.mjs）');
}

/* -------------------------------------------------------------------------
 * 10. 摘要
 * ----------------------------------------------------------------------- */
const priced = rows.filter((r) => r.sale > 0).length;
const discounted = rows.filter((r) => r.discount > 0).length;
const rated = rows.filter((r) => r.rc > 0).length;
const withCats = rows.filter((r) => r.cats.length).length;
const withTx = rows.filter((r) => r.tx.length).length;
/** 目录体积统计（给最后的摘要用） */
function dirBytes(d) {
  let n = 0;
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    n += e.isDirectory() ? dirBytes(p) : fs.statSync(p).size;
  }
  return n;
}

console.log(msgs.join('\n'));
console.log(`[parse] 商品 ${rows.length} 件：有价 ${priced} / 有折扣 ${discounted} / 有评价数 ${rated} / 有 Katalog 归属 ${withCats} / 有类目归属 ${withTx}`);
console.log(`[parse] data/ 合计 ${(dirBytes(DATA) / 1048576).toFixed(1)} MB`);
