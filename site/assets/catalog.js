/* ============================================================================
   文件：site/assets/catalog.js
   页面：site/catalog.html —— 店铺 Katalog 页（源站店铺页 RAM-70107 的 Katalog 标签页）
        · `?cat=<Katalog 名>`：左侧筛选边栏 + 右侧「该 Katalog 商品」网格
        · 不传 `cat`：整页展示 36 个店铺 Katalog 的磁片墙（= 首页 FEATURED_CATALOG 版式的独立页）

   用途：
   1) 左侧边栏（base.css .filters + .filter-box）：
      · Katalog 列表：36 项，封面图 + 计数 + 选中态（.cat-mosaic 是磁片墙组件、尺寸不合适，
        故按 PAGE-SPEC §0.4 用页面内补丁 .rm-row 做侧栏行）
      · 类目树 L1/L2：23 个 L1 + 119 个 L2，逐行链接到类目页 /c?c=<值>（不参与本页过滤，
        只做导航；本页过滤半径由 Katalog 决定）
      · 品牌复选（前 60 个高频品牌，带计数）、价格区间（minPrice/maxPrice）、评分（4 ke atas）
      · 手机端：整块 .filters 变成底部 sheet（base.css ≤900px 规则），
        用 .mfilter-btn 打开、#f-apply（Terapkan）应用并收起
   2) 右侧：listing-head（Katalog 名 + 件数 + 排序 5 种）+ 商品网格（.grid-products）
      + 分页（60/页，.pager）+ 空态（.empty）

   依赖（只读）：
     RM.mount()（PAGE-SPEC §1 第一行）｜RM.data.index() 全量 17,220 件索引
     RM.data.catalogs() → 36 个 Katalog [{name,value,facetParam,count,image}]
     RM.data.categories() → {total, roots:[{label,value,count,children:[{label,value,count}]}]}
     RM.data.store() → store.json（店铺条）
     RM.ui.pcard / RM.search.sort / RM.fmt / RM.img / RM.url / RM.store

   关键行为与口径：
   - 过滤半径：`row.cats`（店铺 Katalog 名，可多个）与「Katalog 的 name / value」匹配。
     源站 name 与 value 会不一致（例：name='Lagi laris' / value='Best Selling'），
     所以别名集合同时收录 name 与 value，并做「去首尾空格 + 折叠空格 + 小写」归一化
     （源站目录名里真的存在 ' Healthy Choice\'s' 这种带前导空格的值）。
   - 品牌 / 价格 / 评分 都在前端对同一份内存索引做，**不发后端请求**（PAGE-SPEC §2 末）。
   - 品牌 facet 的计数口径 = 「当前 Katalog 范围内的品牌分布」（跟源站 facet 一致，不是全站分布）。
   - URL 状态：?cat=&sort=&brand=&minPrice=&maxPrice=&rating=&page=
     一律 history.replaceState 就地改写；**cat 必须保留**（丢了就变成磁片墙），不清 query、不 pushState。
   - 排序文案与源站一致：Terlaris / Termurah / Termahal / Terpopuler / Rating（走 RM.search.sort）。
   - 卡片网格吃 base.css 的 .grid-products（桌面 6 列 / 手机 2 列），手机端不横向溢出。
   - 任何 Promise 都带 catch；失败/为空一律给 .empty 印尼语空态（不用 RM.showFatal，避免整页被替换）。

   与契约的关系：UTM 内联脚本在 catalog.html（契约 §3 ①）；不注册 SW、不写全局 iframe 规则、
   不在捕获阶段 preventDefault（契约 §4.2），页面内交互全部走冒泡阶段事件委托；
   商品卡的 ＋ 加购由 app.js 的事件委托负责，本文件不重复接管。
   ========================================================================== */

RM.mount();   /* PAGE-SPEC §1：页面 JS 第一行调用（头部/页脚/移动底栏/加购委托/PageView 全自动装配） */

(function () {
  'use strict';

  /* ---------------------------------------------------------------- 常量 */
  var PER_PAGE = 60;                  // 列表分页 60 条/页（与「全部商品」页同口径）
  var BRAND_LIMIT = 60;               // 品牌复选只展示前 60 个高频品牌（带计数）
  var RATING_FLOOR = 4;               // 「4 ke atas」（评分 4 分及以上）
  var FOLLOW_KEY = 'rm_follow_store';

  var SORTS = [
    { key: 'terlaris',   label: 'Terlaris',   rm: 'best'    },
    { key: 'termurah',   label: 'Termurah',   rm: 'cheap'   },
    { key: 'termahal',   label: 'Termahal',   rm: 'exp'     },
    { key: 'terpopuler', label: 'Terpopuler', rm: 'popular' },
    { key: 'rating',     label: 'Rating',     rm: 'rating'  },
  ];
  var TABS = [
    { key: 'seller',  label: 'Seller',  href: '/store'   },
    { key: 'promo',   label: 'Promo',   href: '/voucher' },
    { key: 'produk',  label: 'Produk',  href: '/produk'  },
    { key: 'katalog', label: 'Katalog', href: '/katalog' },
  ];

  /* ------------------------------------------------------------ 小工具 */
  function esc(s) { return RM.fmt.esc(s); }
  function id1(n) { return (Number(n) || 0).toFixed(1).replace('.', ','); }
  /** 归一化：折叠空格 + 去首尾空格 + 小写（用于 Katalog 名/品牌名/类目名的匹配） */
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  /** 正整数或 null（空串/0/非法都视为「不过滤」） */
  function intOrNull(s) {
    var n = parseInt(String(s == null ? '' : s).replace(/[^\d]/g, ''), 10);
    return (isFinite(n) && n > 0) ? n : null;
  }
  function isFollowed() { return !!RM.store.get(FOLLOW_KEY, 0); }
  /** 包裹渲染：异常只写 console，不冒到 window.onerror（那会触发 RM.showFatal 整页替换） */
  function safe(fn) {
    try { return fn(); }
    catch (e) { if (window.console) console.warn('[catalog.js]', e); return null; }
  }

  /* ------------------------------------------------------------ DOM / 状态 */
  var root = document.getElementById('catalog-root');
  if (!root) return;

  var INDEX = null;      // row[]（全量索引，只读；排序用 RM.search.sort 返回的新数组）
  var CATALOGS = null;   // 36 个 Katalog
  var CATS = null;       // 类目树
  var STORE = null;      // 店铺元信息
  var current = null;    // 命中的 Katalog 对象
  var BASE = [];         // 当前 Katalog 的全部商品（未叠加品牌/价格/评分筛选）

  var view = {
    cat: '',                       // URL 里的原始 cat 值（写回 URL 时原样保留）
    sort: 'terlaris',
    page: 1,
    brand: [],                     // 选中的品牌名（精确匹配 row.brand）
    minPrice: null,
    maxPrice: null,
    rating: 0                      // 0 = 不过滤；4 = 4 ke atas
  };

  /* ---------------------------------------------------- URL ⇄ 状态 同步 */
  function readUrl() {
    var q = new URLSearchParams(location.search);
    view.cat = String(q.get('cat') || '').trim();
    var s = norm(q.get('sort') || '');
    view.sort = SORTS.some(function (o) { return o.key === s; }) ? s : 'terlaris';
    view.brand = String(q.get('brand') || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean);
    view.minPrice = intOrNull(q.get('minPrice'));
    view.maxPrice = intOrNull(q.get('maxPrice'));
    view.rating = (Number(q.get('rating') || 0) >= RATING_FLOOR) ? RATING_FLOOR : 0;
    var p = parseInt(q.get('page') || '1', 10);
    view.page = (isFinite(p) && p > 0) ? p : 1;
  }

  function writeUrl() {
    var q = new URLSearchParams();
    if (view.cat) q.set('cat', view.cat);                       // ★ 必须保留，否则页面变磁片墙
    if (view.sort !== 'terlaris') q.set('sort', view.sort);
    if (view.brand.length) q.set('brand', view.brand.join(',')); // 品牌名里几乎不含逗号，用 CSV 更短
    if (view.minPrice != null) q.set('minPrice', String(view.minPrice));
    if (view.maxPrice != null) q.set('maxPrice', String(view.maxPrice));
    if (view.rating) q.set('rating', String(view.rating));
    if (view.page > 1) q.set('page', String(view.page));
    var qs = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '')); }
    catch (e) { /* file:// 等环境不支持时忽略，不影响页面功能 */ }
  }

  function sortKey() {
    for (var i = 0; i < SORTS.length; i++) if (SORTS[i].key === view.sort) return SORTS[i].rm;
    return 'best';
  }

  /* ------------------------------------------------ Katalog / 类目 解析层 */

  /** 一个 Katalog 的别名集合（name + value，归一化后） */
  function aliasOf(c) { return [norm(c.name), norm(c.value)].filter(Boolean); }

  /** 商品是否属于该 Katalog：row.cats 命中任一别名（cats = 店铺 Katalog 名，可多个） */
  function rowInCatalog(row, alias) {
    var cs = row.cats || [];
    for (var i = 0; i < cs.length; i++) {
      if (alias.indexOf(norm(cs[i])) !== -1) return true;
    }
    return false;
  }

  /** ?cat= 值 → Katalog 对象：先精确（name/value），再退化为「互相包含」容错匹配 */
  function resolveCatalog(param) {
    var p = norm(param);
    if (!p || !CATALOGS) return null;
    var i, list = CATALOGS;
    for (i = 0; i < list.length; i++) {
      if (norm(list[i].name) === p || norm(list[i].value) === p) return list[i];
    }
    for (i = 0; i < list.length; i++) {
      var n = norm(list[i].name);
      if (n && (n.indexOf(p) !== -1 || p.indexOf(n) !== -1)) return list[i];
    }
    return null;
  }

  /** 当前 Katalog 的商品集合（row.cats 过滤；若解析端的 cats 形态与预期不同，
      则退化为「包含」匹配兜底，并在列表头如实显示命中件数，宁可多显示也不要假空态） */
  function baseRows(c) {
    var alias = aliasOf(c);
    var strict = (INDEX || []).filter(function (r) { return rowInCatalog(r, alias); });
    if (strict.length) return strict;
    return (INDEX || []).filter(function (r) {
      var cs = r.cats || [];
      for (var i = 0; i < cs.length; i++) {
        var x = norm(cs[i]);
        if (!x) continue;
        for (var j = 0; j < alias.length; j++) {
          if (x.indexOf(alias[j]) !== -1 || alias[j].indexOf(x) !== -1) return true;
        }
      }
      return false;
    });
  }

  /* ------------------------------------------------------------ 筛选层 */

  /** 品牌 facet：从 BASE 统计（源站 facet 就是「当前范围内」的分布），取前 60 个高频品牌。
      URL 里已选中但不在前 60 的品牌会强制补进列表，保证选中态可见、不会被静默丢掉。 */
  function brandFacets(base, selected) {
    var m = Object.create(null), i;
    for (i = 0; i < base.length; i++) {
      var b = (base[i].brand || 'no brand');
      m[b] = (m[b] || 0) + 1;
    }
    var list = Object.keys(m).map(function (k) { return { name: k, count: m[k] }; });
    list.sort(function (a, b) { return b.count - a.count || (a.name < b.name ? -1 : 1); });
    var top = list.slice(0, BRAND_LIMIT);
    for (i = 0; i < selected.length; i++) {
      if (!top.some(function (o) { return o.name === selected[i]; })) {
        top.push({ name: selected[i], count: m[selected[i]] || 0 });
      }
    }
    return top;
  }

  /** 单条商品是否通过品牌 / 价格 / 评分三个筛选（价格用现价 row.price，与卡片显示一致） */
  function passes(row) {
    if (view.brand.length) {
      var b = row.brand || 'no brand';
      if (view.brand.indexOf(b) === -1) return false;
    }
    var p = Number(row.price) || 0;
    if (view.minPrice != null && p < view.minPrice) return false;
    if (view.maxPrice != null && p > view.maxPrice) return false;
    if (view.rating && (Number(row.rating) || 0) < view.rating) return false;
    return true;
  }

  /** 品牌 facet 的统计基数：当前 Katalog 范围内、已叠加「价格 + 评分」但**不叠加品牌**的集合
      （勾了某个品牌之后，其它品牌的计数必须仍然按「未勾品牌」的集合算，否则会全部归 0） */
  function facetBase() {
    return BASE.filter(function (r) {
      var p = Number(r.price) || 0;
      if (view.minPrice != null && p < view.minPrice) return false;
      if (view.maxPrice != null && p > view.maxPrice) return false;
      if (view.rating && (Number(r.rating) || 0) < view.rating) return false;
      return true;
    });
  }

  /* ------------------------------------------------------------ HTML 片段 */

  /** 顶部条（★ 已去掉源站店铺页的「店铺卡」store-head：头像/评分/粉丝/自提点行/Chat·关注/4 项指标
   *  —— blibli「店中店」头部版式，官网版不再需要；只保留店铺 tab 条） */
  function storeStrip(s) { return ''; }

  /** 店铺 tab 条（15.6；本页 Katalog 选中） */
  function tabsHtml(active) {
    var h = '<nav class="store-tabs">';
    for (var i = 0; i < TABS.length; i++) {
      h += '<a class="tb' + (TABS[i].key === active ? ' on' : '') + '" href="' + TABS[i].href + '">' + TABS[i].label + '</a>';
    }
    return h + '</nav>';
  }

  /** Katalog 封面图 URL（/data/catalogs.json 字段名是 image；兼容 raw 的 productImageUrl 形态） */
  function catImage(c) { return c.image || c.imageUrl || c.productImageUrl || ''; }

  /** 36 个 Katalog 的磁片墙（15.8 .cat-mosaic：封面图 + 名称 + 计数）—— 不传 cat 时的整页内容 */
  function mosaicHtml(list, activeName) {
    if (!list || !list.length) return emptyHtml('Daftar Katalog belum tersedia. Muat ulang halaman.', '/produk', 'Semua produk');
    var h = '<div class="cat-mosaic">';
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      h += '<a href="' + RM.url.catalog(c.name) + '"><div class="im">' +
        '<img src="' + esc(catImage(c)) + '" alt="' + esc(c.name) + '" loading="lazy" onerror="RM.img.onError(this)"></div>' +
        '<div class="lb">' + esc(c.name) + '<small>' + RM.fmt.num(c.count || 0) + ' produk</small></div></a>';
    }
    return h + '</div>';
  }

  /** 侧栏的 Katalog 列表（选中态 = .on；封面图 34px；计数右对齐用 base.css 的 .filter-box .num） */
  function catalogSideHtml(list) {
    var h = '<div class="filter-box"><h4>Katalog</h4><div class="rm-kbox">';
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      var on = current && norm(c.name) === norm(current.name);
      h += '<a class="rm-row' + (on ? ' on' : '') + '" href="' + RM.url.catalog(c.name) + '">' +
        '<img class="ph" src="' + esc(catImage(c)) + '" alt="" loading="lazy" onerror="RM.img.onError(this)">' +
        '<span class="rm-flex1 rm-ell">' + esc(c.name) + '</span>' +
        '<span class="num">' + RM.fmt.num(c.count || 0) + '</span></a>';
    }
    return h + '</div></div>';
  }

  /** 类目树（L1 一行 + 其 L2 缩进行；链接到类目页 /c?c=<值>，本页只做导航不做过滤） */
  function treeHtml(cats) {
    var roots = (cats && cats.roots) || (Array.isArray(cats) ? cats : []);
    if (!roots.length) return '';
    var h = '<div class="filter-box"><h4>Kategori</h4><div class="rm-tree">';
    for (var i = 0; i < roots.length; i++) {
      var r = roots[i];
      h += '<a class="rm-row" href="' + RM.url.category(r.value) + '">' +
        '<span class="rm-flex1 rm-ell">' + esc(r.label) + '</span><span class="num">' + RM.fmt.num(r.count || 0) + '</span></a>';
      var ch = r.children || [];
      for (var j = 0; j < ch.length; j++) {
        h += '<a class="rm-row l2" href="' + RM.url.category(ch[j].value) + '">' +
          '<span class="rm-flex1 rm-ell">' + esc(ch[j].label) + '</span><span class="num">' + RM.fmt.num(ch[j].count || 0) + '</span></a>';
      }
    }
    return h + '</div></div>';
  }

  /** 品牌复选（.filter-box .opts + label：复选框 + 名称 + 计数） */
  function brandHtml(facets) {
    if (!facets.length) return '';
    var h = '<div class="filter-box" id="rm-brands"><h4>Brand</h4><div class="opts">';
    for (var i = 0; i < facets.length; i++) {
      var f = facets[i];
      var on = view.brand.indexOf(f.name) !== -1;
      h += '<label><input type="checkbox" data-brand="' + esc(f.name) + '"' + (on ? ' checked' : '') + '>' +
        '<span class="rm-flex1 rm-ell">' + esc(f.name) + '</span><span class="num">' + RM.fmt.num(f.count) + '</span></label>';
    }
    return h + '</div></div>';
  }

  /** 价格区间（.price-range 的 minPrice / maxPrice 输入框，单位盾、整数） */
  function priceHtml() {
    return '<div class="filter-box"><h4>Harga</h4><div class="price-range">' +
      '<input id="rm-min" type="number" inputmode="numeric" min="0" step="1000" placeholder="Min" ' +
        (view.minPrice != null ? 'value="' + view.minPrice + '"' : '') + ' aria-label="Harga minimum">' +
      '<span>-</span>' +
      '<input id="rm-max" type="number" inputmode="numeric" min="0" step="1000" placeholder="Maks" ' +
        (view.maxPrice != null ? 'value="' + view.maxPrice + '"' : '') + ' aria-label="Harga maksimum">' +
      '</div></div>';
  }

  /** 评分筛选（4 ke atas） */
  function ratingHtml() {
    return '<div class="filter-box"><h4>Rating</h4><div class="opts">' +
      '<label><input id="rm-rating" type="checkbox"' + (view.rating ? ' checked' : '') + '>' +
      '<span>' + RATING_FLOOR + ' ke atas ' + RM.ui.icon.star + '</span></label>' +
      '</div></div>';
  }

  /** 侧栏「静态部分」：Katalog 列表 + 类目树（只在 boot 时建一次。它们不随筛选/翻页变化，
      每次重建会把侧栏滚动位置重置，体验很差） */
  function sideStaticHtml() {
    return catalogSideHtml(CATALOGS || []) + treeHtml(CATS);
  }

  /** 侧栏「筛选输入部分」：品牌复选 + 价格区间 + 评分 + Terapkan。
      每次 paint 重建 —— 品牌计数会随价格/评分条件变化。
      桌面：sticky 左栏；≤900px：base.css 自动把 .filters 变成底部 sheet（.filters.open 打开、
      #f-apply 应用）。#f-apply 必须留在 .filters 内部：base.css 的 ≤900px 规则靠 `.filters #f-apply` 定位。 */
  function facetInputsHtml(facets) {
    return brandHtml(facets) + priceHtml() + ratingHtml() +
      /* 桌面即时生效，所以桌面隐藏（.rm-apply 补丁）；手机端必须出现 */
      '<button class="btn block rm-apply" id="f-apply" type="button">Terapkan</button>';
  }

  function sortsHtml() {
    var h = '<div class="sorts">';
    for (var i = 0; i < SORTS.length; i++) {
      h += '<button class="sort-btn' + (SORTS[i].key === view.sort ? ' on' : '') + '" type="button" data-sort="' + SORTS[i].key + '">' + SORTS[i].label + '</button>';
    }
    return h + '</div>';
  }

  function pageNumbers(p, n) {
    var out = [], i;
    if (n <= 8) { for (i = 1; i <= n; i++) out.push(i); return out; }
    out.push(1);
    if (p > 3) out.push('...');
    for (i = Math.max(2, p - 1); i <= Math.min(n - 1, p + 1); i++) out.push(i);
    if (p < n - 2) out.push('...');
    out.push(n);
    return out;
  }

  function pagerHtml(page, pages) {
    if (!pages || pages < 2) return '';
    var h = '<button type="button" data-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + ' aria-label="Halaman sebelumnya">\u2039</button>';
    var list = pageNumbers(page, pages);
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it === '...') h += '<button type="button" disabled>\u2026</button>';
      else h += '<button type="button" class="' + (it === page ? 'on' : '') + '" data-page="' + it + '">' + it + '</button>';
    }
    return h + '<button type="button" data-page="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + ' aria-label="Halaman berikutnya">\u203A</button>';
  }

  function emptyHtml(msg, href, label) {
    return '<div class="empty"><div class="ico">\uD83D\uDD0E</div><p>' + esc(msg) + '</p>' +
      (href ? '<p style="margin-top:10px"><a class="btn ghost sm" href="' + href + '">' + esc(label) + '</a></p>' : '') +
      '</div>';
  }

  function skeletonCards(n) {
    var one = '<div class="pcard"><div class="thumb sk"></div><div class="sk rm-sk-line"></div><div class="sk rm-sk-line"></div></div>';
    var h = '';
    for (var i = 0; i < n; i++) h += one;
    return '<div class="grid-products">' + h + '</div>';
  }

  /* --------------------------------------------------------------- 渲染 */

  /** 不传 cat（或 cat 解析失败）→ 磁片墙整页（写进 #rm-body；页头/页脚由 app.js 负责） */
  function renderWall(notice) {
    var body = document.getElementById('rm-body');
    if (body) {
      body.innerHTML =
        (notice ? '<div class="alert info" style="margin:12px 0">' + esc(notice) + '</div>' : '') +
        '<div class="section-head"><h2>Katalog Ranch Market</h2>' +
        '<a class="more" href="/produk">Semua produk</a></div>' +
        mosaicHtml(CATALOGS, null);
    }
    document.title = 'Katalog Ranch Market | Ranch Market';
  }

  /** 该 Katalog 的列表版式：左栏（Katalog 列表 + 类目树 + 品牌/价格/评分）+ 右栏（排序/网格/分页）。
      只在「进入/切换 Katalog」时重建一次；之后翻页/筛选只走 paint()。 */
  function renderCatalog(c) {
    current = c;
    document.title = c.name + ' | Katalog | Ranch Market';
    BASE = baseRows(c);
    var body = document.getElementById('rm-body');
    if (!body) return;
    body.innerHTML =
      '<div class="listing">' +
        '<aside class="filters" id="rm-filters">' +
          '<div id="rm-kside">' + sideStaticHtml() + '</div>' +
          '<div id="rm-facets">' + facetInputsHtml(brandFacets(BASE, view.brand)) + '</div>' +
        '</aside>' +
        /* 右栏包一层裸 div：.listing 是两列 grid，直接放多个块会被拆成多个格子的兄弟项 */
        '<div>' +
          '<button class="btn ghost mfilter-btn" id="rm-fopen" type="button">Filter</button>' +
          '<div class="listing-head" id="rm-head"></div>' +
          '<div id="rm-grid"></div>' +
          '<div class="pager" id="rm-pager"></div>' +
          '<div class="listing-head" id="rm-foot"></div>' +
        '</div>' +
      '</div>';
    paint();
  }

  /** 一次渲染：scope(BASE) → 品牌/价格/评分过滤 → 排序 → 分页 → 写侧栏/列表头/网格/底部统计/分页 */
  function paint() {
    if (!INDEX || !current) return;
    var scoped = BASE.filter(passes);
    var sorted = RM.search.sort(scoped, sortKey());
    var total = sorted.length;
    var pages = Math.max(1, Math.ceil(total / PER_PAGE));
    if (view.page > pages) view.page = pages;
    if (view.page < 1) view.page = 1;
    var from = (view.page - 1) * PER_PAGE;
    var slice = sorted.slice(from, from + PER_PAGE);

    /* 侧栏筛选区：品牌 facet 用「未叠加品牌筛选、但已叠加价格/评分」的集合统计
       （若把品牌筛选也算进去，勾一个品牌会让其它品牌全部归 0，那是错的） */
    var facetsEl = document.getElementById('rm-facets');
    if (facetsEl) facetsEl.innerHTML = facetInputsHtml(brandFacets(facetBase(), view.brand));

    var head = document.getElementById('rm-head');
    if (head) {
      head.innerHTML = '<h1>' + esc(current.name) + '</h1>' +
        '<span class="cnt">' + RM.fmt.num(total) + ' produk' +
        (total !== BASE.length ? ' (dari ' + RM.fmt.num(BASE.length) + ')' : '') + '</span>' + sortsHtml();
    }

    var grid = document.getElementById('rm-grid');
    if (grid) {
      grid.innerHTML = total
        ? '<div class="grid-products">' + slice.map(function (r) { return RM.ui.pcard(r); }).join('') + '</div>'
        : emptyHtml('Tidak ada produk yang cocok dengan filter ini. Coba longgarkan filter harga atau brand.', null, null);
    }

    var foot = document.getElementById('rm-foot');
    if (foot) {
      foot.innerHTML = total
        ? '<span class="cnt">Menampilkan ' + RM.fmt.num(from + 1) + '\u2013' + RM.fmt.num(Math.min(from + PER_PAGE, total)) +
          ' dari ' + RM.fmt.num(total) + ' produk · Halaman ' + view.page + ' / ' + pages + '</span>'
        : '';
    }
    var pager = document.getElementById('rm-pager');
    if (pager) pager.innerHTML = total ? pagerHtml(view.page, pages) : '';
  }

  /* --------------------------------------------------------------- 启动 */
  function boot() {
    readUrl();
    // ★ 已去掉店铺卡，占位只留「tab 条」一行
    root.innerHTML =
      '<div id="rm-strip"><div class="sk rm-sk-line" style="width:280px;height:22px;margin:16px 0 10px"></div></div>' +
      '<div id="rm-body">' + skeletonCards(6) + '</div>';

    Promise.all([
      RM.data.index(),
      RM.data.catalogs().catch(function () { return []; }),
      RM.data.categories().catch(function () { return null; }),
      RM.data.store().catch(function () { return null; })
    ]).then(function (r) {
      INDEX = (r[0] || []).slice();
      CATALOGS = r[1] || [];
      CATS = r[2];
      STORE = r[3];

      var strip = document.getElementById('rm-strip');
      if (strip) strip.innerHTML = storeStrip(STORE) + tabsHtml('katalog');

      current = resolveCatalog(view.cat);

      /* ① 不传 cat → 磁片墙（SPEC §4：不传参时展示 36 个 Katalog 的磁片墙） */
      if (!view.cat) { renderWall(null); return; }

      /* ② cat 解析不到 → 印尼语提示 + 磁片墙（给出口，不白屏） */
      if (!current) {
        renderWall('Katalog "' + view.cat + '" tidak ditemukan. Lihat daftar Katalog di bawah.');
        return;
      }

      /* ③ 正常：左栏筛选 + 右栏商品网格 */
      renderCatalog(current);
    }).catch(function (e) {
      var body = document.getElementById('rm-body');
      if (body) body.innerHTML = emptyHtml('Gagal memuat data Katalog. Coba muat ulang halaman.', '/produk', 'Semua produk');
      if (window.console) console.warn('[catalog.js] load failed', e);
    });
  }

  /* --------------------------------------------------------- 交互绑定 */

  function scrollToListing() {
    var el = document.getElementById('rm-head');
    if (!el) return;
    try { window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.pageYOffset - 130), behavior: 'smooth' }); }
    catch (e) {}
  }

  /** 从 DOM 读回筛选输入（点 Terapkan 时用；桌面端输入变化也会立即调用） */
  function stateFromDom() {
    var boxes = RM.$$('#rm-brands input[type=checkbox]');
    view.brand = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.getAttribute('data-brand'); });
    var mn = RM.$('#rm-min'), mx = RM.$('#rm-max'), rt = RM.$('#rm-rating');
    view.minPrice = mn ? intOrNull(mn.value) : null;
    view.maxPrice = mx ? intOrNull(mx.value) : null;
    view.rating = (rt && rt.checked) ? RATING_FLOOR : 0;
    /* min > max 时交换，避免用户手输顺序颠倒导致 0 结果 */
    if (view.minPrice != null && view.maxPrice != null && view.minPrice > view.maxPrice) {
      var t = view.minPrice; view.minPrice = view.maxPrice; view.maxPrice = t;
      if (mx && mn) { mn.value = String(view.minPrice); mx.value = String(view.maxPrice); }
    }
  }

  /* 冒泡阶段委托（契约 §4.2）：排序 / 翻页 / 打开筛选 sheet / 应用筛选 / 清空筛选 / 关注 / 客服。
     商品卡 [data-add] 加购不在这里处理（app.js 已委托）。 */
  root.addEventListener('click', function (e) {
    safe(function () {
      var t = e.target;

      var sp = t.closest ? t.closest('[data-sort]') : null;
      if (sp) { view.sort = sp.getAttribute('data-sort'); view.page = 1; writeUrl(); paint(); scrollToListing(); return; }

      var pg = t.closest ? t.closest('[data-page]') : null;
      if (pg) {
        if (pg.hasAttribute('disabled')) return;
        var p = Number(pg.getAttribute('data-page'));
        view.page = (isFinite(p) && p > 0) ? p : 1;
        writeUrl(); paint(); scrollToListing();
        return;
      }

      if (t.id === 'rm-fopen') {                        // 手机端：打开底部 sheet
        var f = document.getElementById('rm-filters');
        if (f) f.classList.add('open');
        return;
      }
      if (t.id === 'f-apply') {                         // 手机端：应用并收起
        stateFromDom();
        view.page = 1; writeUrl(); paint();
        var f2 = document.getElementById('rm-filters');
        if (f2) f2.classList.remove('open');
        scrollToListing();
        return;
      }

      var fo = t.closest ? t.closest('[data-follow]') : null;
      if (fo) {
        var on = !isFollowed();
        RM.store.set(FOLLOW_KEY, on ? 1 : 0);
        fo.classList.toggle('on', on);
        fo.innerHTML = on ? RM.ui.icon.check : '+';
        RM.toast(on ? 'Mengikuti Ranch Market' : 'Berhenti mengikuti toko');
        return;
      }
      var ch = t.closest ? t.closest('[data-chat]') : null;
      if (ch) { RM.toast('Chat penjual (demo) — hubungi Customer Care'); return; }
    });
  });

  /* 筛选输入变化：桌面即时应用；手机在 sheet 里改也不会丢（Terapkan 再收起）。
     用 change 而不是 input —— 价格输入框在打字过程中不重建列表，避免光标/滚动跳动。 */
  root.addEventListener('change', function (e) {
    safe(function () {
      var t = e.target;
      var isFilterInput = t && (t.id === 'rm-min' || t.id === 'rm-max' || t.id === 'rm-rating' ||
        (t.getAttribute && !!t.getAttribute('data-brand')));
      if (!isFilterInput) return;
      stateFromDom();
      view.page = 1;                                    // 改筛选回第 1 页（跟源站一致）
      writeUrl(); paint();
    });
  });

  /* 点击 sheet 外部或 Esc 收起（冒泡阶段，且不动 preventDefault） */
  document.addEventListener('click', function (e) {
    var f = document.getElementById('rm-filters');
    if (!f || !f.classList.contains('open')) return;
    var t = e.target;
    if (f.contains(t) || t.id === 'rm-fopen' || (t.closest && t.closest('#rm-fopen'))) return;
    f.classList.remove('open');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var f = document.getElementById('rm-filters');
      if (f) f.classList.remove('open');
    }
  });

  /* 前进/后退兜底（本页只 replaceState，一般不触发；仍保证 URL 与画面一致） */
  window.addEventListener('popstate', function () {
    safe(function () {
      readUrl();
      var c = resolveCatalog(view.cat);
      if (!view.cat) renderWall(null);
      else if (!c) renderWall('Katalog "' + view.cat + '" tidak ditemukan. Lihat daftar Katalog di bawah.');
      else if (!current || norm(c.name) !== norm(current.name)) renderCatalog(c);
      else paint();
    });
  });

  boot();
})();
