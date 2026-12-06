/* ============================================================================
   文件：site/assets/cat.js
   页面：site/cat.html —— 类目页（源站 Bliblimart 类目浏览页的 1:1 复刻）
        · `?c=L2-40`：L2 类目页（面包屑 Beranda › L1 › L2 + 同类目快捷入口 + 网格）
        · `?c=L1-8` ：L1 类目页（面包屑 Beranda › L1 + 该 L1 的子类目快捷入口 + 网格）

   用途：
   1) 面包屑 .crumb：Beranda（/）› L1（/c?c=L1-x，可点）› L2（当前页文本）
   2) 同级类目快捷入口 .cat-icons：L2 页 → 同一 L1 下的兄弟 L2；L1 页 → 该 L1 的所有 L2。
      当前类目用 .on 标出（base.css 只有 hover 态，故补 2 条 .on 规则）
   3) 筛选侧栏 .filters（.filter-box）：品牌复选（前 60 个高频，带计数）+ 价格区间
      （minPrice / maxPrice）+ 评分（4 ke atas）；手机端整块变底部 sheet
      （.mfilter-btn 打开、#f-apply 应用，均走 base.css ≤900px 规则）
   4) 右侧/下方：listing-head（类目名 + 件数 + 排序 5 种）+ .grid-products 网格 + .pager 分页
      （60/页）+ 底部统计 + .empty 空态

   依赖（只读）：
     RM.mount()（PAGE-SPEC §1 第一行）｜RM.data.index() 全量 17,220 件索引
     RM.data.categories() → {total, roots:[{label,value,id,count,children:[{label,value,count}]}]}
       （23 个 L1 / 119 个 L2；value 形如 'L1-8'、'L2-40'，label 如 'Minuman'）
     RM.ui.pcard / RM.search.sort / RM.fmt / RM.img / RM.url(category|product)

   过滤口径（PAGE-SPEC §2 末 + §4 类目页）：
   - `row.tx` = ['L1 标签','L2 标签']（源站 categoryNameHierarchy 的第 2、3 级）
       · L2 请求 → row.tx[1] === 该 L2 的 label
       · L1 请求 → row.tx[0] === 该 L1 的 label（该 L1 下全部商品）
   - 类目值 → 标签的映射从 RM.data.categories() 里查（'L2-40' → label），本文件不猜标签。
   - ⚠️ 实测不一致（踩坑记录，已按 raw/listing 实测核对）：源站的「类目树 facet 标签」与
     「商品 categoryNameHierarchy 的标签」是两套不能逐字对齐的体系：
       · L2：cat2-Minuman_Susu_UHT_Bubuk.json 里 800 件商品有 734 件层级写的是 "Susu & Olahan Lainnya"；
         Minuman_Jus_Air_Kelapa → 商品的 L2 写 "Jus"；Minuman_Kopi → 写 "Aneka Kopi"。
       · L1：cat-Home_Living.json 的商品 L1 写的是 "Hewan Peliharaan & Pet Supplies" / "Perlengkapan Dapur"；
         cat-Sayuran_Buah_Segar.json 的商品 L1 写的是 "Sayuran & Buah - buahan"（多空格连字符）。
     所以 scopeRows() 做三档递进：① 严格逐字（SPEC 口径）→ ② 同层标签词面重合
     （停用词 lainnya/dan/atau 不参与）→ ③ 目标标签集合（自身 + L1 子类目）与 row.tx 任一层重合。
     ②③ 生效时列表头会标注「· pencocokan diperluas」，件数一律按实际结果如实显示，
     宁可多显示几条也绝不让类目页变成假空态。
   - 品牌 / 价格 / 评分 全部在前端对内存索引做，**不发后端请求**。
   - URL 状态：?c=&sort=&brand=&minPrice=&maxPrice=&rating=&page=；history.replaceState 就地改写，
     **c 必须保留**（丢了就没有类目了），不 pushState、不清 query。
   - 排序文案跟源站：Terlaris / Termurah / Termahal / Terpopuler / Rating（走 RM.search.sort）。
   - 卡片网格吃 base.css .grid-products（桌面 6 列 / 手机 2 列），手机端不横向溢出。
   - 任何 Promise 都带 catch；失败/为空给 .empty 印尼语空态（不用 RM.showFatal，避免整页被替换）。

   与契约的关系：UTM 内联脚本在 cat.html（契约 §3 ①）；不注册 SW、不写全局 iframe 规则、
   不在捕获阶段 preventDefault（契约 §4.2）；商品卡 ＋ 加购由 app.js 事件委托负责。
   ========================================================================== */

RM.mount();   /* PAGE-SPEC §1：页面 JS 第一行调用（头部/页脚/移动底栏/加购委托/PageView 全自动装配） */

(function () {
  'use strict';

  /* ---------------------------------------------------------------- 常量 */
  var PER_PAGE = 60;        // 每页 60 条
  var BRAND_LIMIT = 60;     // 品牌复选只展示前 60 个高频品牌（带计数）
  var RATING_FLOOR = 4;     // 「4 ke atas」
  /* 词面重合匹配的停用词：这些词出现在太多标签里（"…Lainnya" / "A & B"），参与匹配会过宽 */
  var STOP = ['dan', 'atau', 'lainnya', 'other', 'lain', 'the', 'and', 'or'];

  var SORTS = [
    { key: 'terlaris',   label: 'Terlaris',   rm: 'best'    },
    { key: 'termurah',   label: 'Termurah',   rm: 'cheap'   },
    { key: 'termahal',   label: 'Termahal',   rm: 'exp'     },
    { key: 'terpopuler', label: 'Terpopuler', rm: 'popular' },
    { key: 'rating',     label: 'Rating',     rm: 'rating'  },
  ];

  /* 类目快捷入口的图标：按 L1 名称关键词给 emoji（源站手机版是实拍小图，这里用 emoji 占位；
     拿不到匹配时用 🛒 兜底，绝不空着） */
  var EMOJI = [
    ['sayur', '\uD83E\uDD6C'], ['buah', '\uD83C\uDF4E'], ['daging', '\uD83E\uDD69'],
    ['seafood', '\uD83D\uDC1F'], ['ikan', '\uD83D\uDC1F'], ['beku', '\uD83E\uDDCA'],
    ['minuman', '\uD83E\uDD64'], ['susu', '\uD83E\uDD5B'], ['telur', '\uD83E\uDD5A'],
    ['roti', '\uD83C\uDF5E'], ['sarapan', '\uD83C\uDF73'], ['snack', '\uD83C\uDF6A'],
    ['biskuit', '\uD83C\uDF6A'], ['permen', '\uD83C\uDF6C'], ['coklat', '\uD83C\uDF6B'],
    ['sembako', '\uD83C\uDF3E'], ['bumbu', '\uD83E\uDDC2'], ['minyak', '\uD83E\uDED7'],
    ['beras', '\uD83C\uDF5A'], ['mie', '\uD83C\uDF5C'], ['kopi', '\u2615'],
    ['teh', '\uD83C\uDF75'], ['kesehatan', '\uD83D\uDC8A'], ['kecantikan', '\uD83D\uDC84'],
    ['perawatan', '\uD83E\uDDF4'], ['ibu', '\uD83D\uDC76'], ['anak', '\uD83E\uDDF8'],
    ['rumah', '\uD83C\uDFE0'], ['elektronik', '\uD83D\uDD0C'], ['otomotif', '\uD83D\uDE97'],
    ['pet', '\uD83D\uDC3E'], ['fashion', '\uD83D\uDC55'], ['mainan', '\uD83E\uDE80'],
    ['buku', '\uD83D\uDCDA'], ['kertas', '\uD83E\uDDFB'], ['tiket', '\uD83C\uDFAB'],
    ['voucher', '\uD83C\uDF9F\uFE0F'], ['halal', '\uD83D\uDD4C'], ['organik', '\uD83C\uDF31'],
    ['gift', '\uD83C\uDF81'], ['hadiah', '\uD83C\uDF81'], ['masker', '\uD83D\uDE37']
  ];

  /* ------------------------------------------------------------ 小工具 */
  function esc(s) { return RM.fmt.esc(s); }
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }
  function eq(a, b) { return norm(a) === norm(b); }
  function intOrNull(s) {
    var n = parseInt(String(s == null ? '' : s).replace(/[^\d]/g, ''), 10);
    return (isFinite(n) && n > 0) ? n : null;
  }
  function words(s) {
    return norm(s).split(/[^a-z0-9\u00a0-\u00ff]+/).filter(function (w) {
      return w.length >= 3 && STOP.indexOf(w) === -1;
    });
  }
  /** 词面重合：两个标签至少共享一个「有意义的词」（长度 ≥3 且非停用词） */
  function looseHit(a, b) {
    var wa = words(a), wb = words(b), i, j;
    for (i = 0; i < wa.length; i++) for (j = 0; j < wb.length; j++) if (wa[i] === wb[j]) return true;
    return false;
  }
  function emojiFor(label) {
    var n = norm(label);
    for (var i = 0; i < EMOJI.length; i++) if (n.indexOf(EMOJI[i][0]) !== -1) return EMOJI[i][1];
    return '\uD83D\uDED2';
  }
  function safe(fn) {
    try { return fn(); }
    catch (e) { if (window.console) console.warn('[cat.js]', e); return null; }
  }

  /* ------------------------------------------------------------ DOM / 状态 */
  var root = document.getElementById('cat-root');
  if (!root) return;

  var INDEX = null;      // row[]（全量索引，只读）
  var CATS = null;       // categories.json
  var target = null;     // 解析出来的类目对象（见 resolveCategory）
  var BASE = [];         // 当前类目的全部商品（未叠加品牌/价格/评分）
  var scopeLevel = 0;    // 类目匹配档位：0 严格命中 / 1 词面重合 / 2 任意层词面重合（非 0 时列表头会标注）

  var view = {
    c: '',                          // URL 里的原始类目值（如 'L2-40'），写回 URL 时原样保留
    sort: 'terlaris',
    page: 1,
    brand: [],
    minPrice: null,
    maxPrice: null,
    rating: 0
  };

  /* ---------------------------------------------------- URL ⇄ 状态 同步 */
  function readUrl() {
    var q = new URLSearchParams(location.search);
    view.c = String(q.get('c') || '').trim();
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
    if (view.c) q.set('c', view.c);                              // ★ 必须保留，丢了就没有类目
    if (view.sort !== 'terlaris') q.set('sort', view.sort);
    if (view.brand.length) q.set('brand', view.brand.join(','));
    if (view.minPrice != null) q.set('minPrice', String(view.minPrice));
    if (view.maxPrice != null) q.set('maxPrice', String(view.maxPrice));
    if (view.rating) q.set('rating', String(view.rating));
    if (view.page > 1) q.set('page', String(view.page));
    var qs = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '')); }
    catch (e) { /* file:// 等环境不支持时忽略 */ }
  }

  function sortKey() {
    for (var i = 0; i < SORTS.length; i++) if (SORTS[i].key === view.sort) return SORTS[i].rm;
    return 'best';
  }

  /* ------------------------------------------------------------ 类目解析层 */

  function rootsOf() {
    if (!CATS) return [];
    if (Array.isArray(CATS)) return CATS;
    return CATS.roots || [];
  }

  /** 类目值（'L2-40' / 'L1-8'）→ 目标对象；
      先按 value 精确匹配（PAGE-SPEC 的 URL 口径），再容错按 label 匹配（方便手工敲 URL） */
  function resolveCategory(param) {
    var p = norm(param);
    if (!p) return null;
    var roots = rootsOf(), i, j, r, ch;
    for (i = 0; i < roots.length; i++) {
      r = roots[i];
      if (norm(r.value) === p) {
        return { kind: 'L1', label: r.label, value: r.value, count: r.count, children: r.children || [] };
      }
      ch = r.children || [];
      for (j = 0; j < ch.length; j++) {
        if (norm(ch[j].value) === p) {
          return { kind: 'L2', label: ch[j].label, value: ch[j].value, count: ch[j].count,
                   parentLabel: r.label, parentValue: r.value, siblings: ch };
        }
      }
    }
    for (i = 0; i < roots.length; i++) {
      r = roots[i];
      if (eq(r.label, p)) {
        return { kind: 'L1', label: r.label, value: r.value, count: r.count, children: r.children || [] };
      }
      ch = r.children || [];
      for (j = 0; j < ch.length; j++) {
        if (eq(ch[j].label, p)) {
          return { kind: 'L2', label: ch[j].label, value: ch[j].value, count: ch[j].count,
                   parentLabel: r.label, parentValue: r.value, siblings: ch };
        }
      }
    }
    return null;
  }

  /** 目标类目的「标签集合」：自身 label + （L1 时）全部子 L2 的 label。
      用于最宽松的一档兜底匹配（见 scopeRows ③） */
  function targetLabels(t) {
    var out = [t.label];
    if (t.kind === 'L1') {
      var ch = t.children || [];
      for (var i = 0; i < ch.length; i++) out.push(ch[i].label);
    }
    return out;
  }

  /** 当前类目的商品集合，三档递进（返回 {rows, level}，level 会在列表头标注出来）：
      ① 严格：完全按 PAGE-SPEC §2 口径 —— L2 请求看 row.tx[1]，L1 请求看 row.tx[0]，逐字相等（归一化后）
      ② 词面重合：同层标签共享一个 ≥3 字母的实义词（L2 先限制在同一 L1 内，再放到全量）
      ③ 任意层词面重合：目标标签集合（自身 + L1 的子类目）与 row.tx 的任一层重合
      为什么要这三档：源站的「类目树 facet 标签」和「商品 categoryNameHierarchy 标签」是两套
      并不能逐字对齐的体系（实测 raw/listing/cat2-Minuman_Susu_UHT_Bubuk.json 的 800 件商品里
      734 件的层级写的是 "Susu & Olahan Lainnya"；cat-Home_Living.json 的商品 L1 写的是
      "Hewan Peliharaan & Pet Supplies" / "Perlengkapan Dapur"…）。
      只做严格匹配的话，这些类目页会变成「假空态」，比多显示几条严重得多。 */
  function scopeRows(t) {
    var rows = INDEX || [];

    /* ① 严格（SPEC 口径） */
    var s1 = rows.filter(function (r) {
      return t.kind === 'L2' ? eq(r.tx && r.tx[1], t.label) : eq(r.tx && r.tx[0], t.label);
    });
    if (s1.length) return { rows: s1, level: 0 };

    /* ② 同层词面重合 */
    var s2 = [];
    if (t.kind === 'L2' && t.parentLabel) {
      s2 = rows.filter(function (r) {
        return eq(r.tx && r.tx[0], t.parentLabel) && looseHit(r.tx && r.tx[1], t.label);
      });
    }
    if (!s2.length) {
      s2 = rows.filter(function (r) {
        return looseHit(t.kind === 'L2' ? (r.tx && r.tx[1]) : (r.tx && r.tx[0]), t.label);
      });
    }
    if (s2.length) return { rows: s2, level: 1 };

    /* ③ 任意层词面重合（最宽松一档） */
    var labels = targetLabels(t);
    var s3 = rows.filter(function (r) {
      var tx = r.tx || [];
      for (var a = 0; a < tx.length; a++) {
        for (var b = 0; b < labels.length; b++) if (looseHit(tx[a], labels[b])) return true;
      }
      return false;
    });
    return { rows: s3, level: 2 };
  }

  /* ------------------------------------------------------------ 筛选层 */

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

  /** 品牌 facet 统计基数：已叠加价格/评分、**不叠加品牌**（否则勾一个品牌会让其它品牌全归 0） */
  function facetBase() {
    return BASE.filter(function (r) {
      var p = Number(r.price) || 0;
      if (view.minPrice != null && p < view.minPrice) return false;
      if (view.maxPrice != null && p > view.maxPrice) return false;
      if (view.rating && (Number(r.rating) || 0) < view.rating) return false;
      return true;
    });
  }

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

  /* ------------------------------------------------------------ HTML 片段 */

  /** 面包屑：Beranda › L1（可点）› L2（当前页）；L1 页时是 Beranda › L1 */
  function crumbHtml(t) {
    var h = '<div class="crumb"><a href="/">Beranda</a><span class="sep">\u203A</span>';
    if (t.kind === 'L2' && t.parentLabel) {
      h += '<a href="' + RM.url.category(t.parentValue) + '">' + esc(t.parentLabel) + '</a>' +
        '<span class="sep">\u203A</span><span>' + esc(t.label) + '</span>';
    } else {
      h += '<span>' + esc(t.label) + '</span>';
    }
    return h + '</div>';
  }

  /** 同级类目快捷入口（.cat-icons 横滑）：L2 页 → 兄弟 L2；L1 页 → 该 L1 的子类目。
      当前类目加 .on（base.css 无该态，故在页面补丁里定义） */
  function iconsHtml(t) {
    var kids = (t.kind === 'L2') ? (t.siblings || []) : (t.children || []);
    if (!kids.length) return '';
    var h = '<div class="cat-icons">';
    for (var i = 0; i < kids.length; i++) {
      var k = kids[i];
      var on = (t.kind === 'L2') ? eq(k.value, t.value) : false;
      h += '<a' + (on ? ' class="on"' : '') + ' href="' + RM.url.category(k.value) + '">' +
        '<span class="ic">' + emojiFor(t.kind === 'L2' ? t.parentLabel : k.label) + '</span>' + esc(k.label) + '</a>';
    }
    return h + '</div>';
  }

  /** 首选 L1 列表（?c= 缺失时的出口：23 个 L1 快捷入口） */
  function rootIconsHtml() {
    var roots = rootsOf();
    if (!roots.length) return '';
    var h = '<div class="cat-icons">';
    for (var i = 0; i < roots.length; i++) {
      h += '<a href="' + RM.url.category(roots[i].value) + '"><span class="ic">' + emojiFor(roots[i].label) + '</span>' +
        esc(roots[i].label) + '</a>';
    }
    return h + '</div>';
  }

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

  function priceHtml() {
    return '<div class="filter-box"><h4>Harga</h4><div class="price-range">' +
      '<input id="rm-min" type="number" inputmode="numeric" min="0" step="1000" placeholder="Min" ' +
        (view.minPrice != null ? 'value="' + view.minPrice + '"' : '') + ' aria-label="Harga minimum">' +
      '<span>-</span>' +
      '<input id="rm-max" type="number" inputmode="numeric" min="0" step="1000" placeholder="Maks" ' +
        (view.maxPrice != null ? 'value="' + view.maxPrice + '"' : '') + ' aria-label="Harga maksimum">' +
      '</div></div>';
  }

  function ratingHtml() {
    return '<div class="filter-box"><h4>Rating</h4><div class="opts">' +
      '<label><input id="rm-rating" type="checkbox"' + (view.rating ? ' checked' : '') + '>' +
      '<span>' + RATING_FLOOR + ' ke atas ' + RM.ui.icon.star + '</span></label>' +
      '</div></div>';
  }

  /** 筛选输入区（每次 paint 重建，品牌计数会随价格/评分变化）；
      #f-apply 必须留在 .filters 内部：base.css ≤900px 规则靠 `.filters #f-apply` 定位 */
  function facetInputsHtml(facets) {
    return brandHtml(facets) + priceHtml() + ratingHtml() +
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

  /** 一次渲染：BASE → 品牌/价格/评分过滤 → 排序 → 分页 → 写侧栏/列表头/网格/底部统计/分页 */
  function paint() {
    if (!INDEX || !target) return;
    var scoped = BASE.filter(passes);
    var sorted = RM.search.sort(scoped, sortKey());
    var total = sorted.length;
    var pages = Math.max(1, Math.ceil(total / PER_PAGE));
    if (view.page > pages) view.page = pages;
    if (view.page < 1) view.page = 1;
    var from = (view.page - 1) * PER_PAGE;
    var slice = sorted.slice(from, from + PER_PAGE);

    var facetsEl = document.getElementById('rm-facets');
    if (facetsEl) facetsEl.innerHTML = facetInputsHtml(brandFacets(facetBase(), view.brand));

    var head = document.getElementById('rm-head');
    if (head) {
      head.innerHTML = '<h1>' + esc(target.label) + '</h1>' +
        '<span class="cnt">' + RM.fmt.num(total) + ' produk' +
        (total !== BASE.length ? ' (dari ' + RM.fmt.num(BASE.length) + ')' : '') +
        (scopeLevel ? ' \u00b7 pencocokan diperluas' : '') + '</span>' + sortsHtml();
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

  /** ?c= 缺失 / 类目值查不到的出口页：印尼语提示 + 23 个 L1 快捷入口（给出口，不白屏） */
  function paintNoCategory(msg) {
    var el = document.getElementById('rm-body');
    if (!el) return;
    el.innerHTML =
      '<div class="alert info" style="margin:12px 0">' + esc(msg) + '</div>' +
      '<div class="section-head"><h2>Pilih kategori</h2><a class="more" href="/produk">Semua produk</a></div>' +
      rootIconsHtml() +
      emptyHtml('Belum ada kategori yang dipilih.', '/katalog', 'Lihat Katalog Ranch Market');
    document.title = 'Kategori | Ranch Market';
  }

  /** 整页（类目页）渲染：面包屑 + 同级类目快捷入口 + 左栏筛选 + 右栏网格。
      只在「进入/切换类目」时重建；之后翻页/筛选只走 paint()。 */
  function renderCategory(t) {
    target = t;
    document.title = t.label + ' | Ranch Market';
    var scoped = scopeRows(t);
    BASE = scoped.rows;
    scopeLevel = scoped.level;
    var el = document.getElementById('rm-body');
    if (!el) return;
    el.innerHTML =
      crumbHtml(t) +
      iconsHtml(t) +
      '<div class="listing">' +
        '<aside class="filters" id="rm-filters">' +
          '<div id="rm-facets">' + facetInputsHtml(brandFacets(BASE, view.brand)) + '</div>' +
        '</aside>' +
        /* 右栏包一层裸 div：.listing 是两列 grid，直接平铺多个块会被当成多个格子 */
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

  /* --------------------------------------------------------------- 启动 */
  function boot() {
    readUrl();
    root.innerHTML = '<div id="rm-body">' + skeletonCards(6) + '</div>';

    Promise.all([
      RM.data.index(),
      RM.data.categories().catch(function () { return null; })
    ]).then(function (r) {
      INDEX = (r[0] || []).slice();
      CATS = r[1];

      var t = resolveCategory(view.c);

      /* ① 没传 c → 出口页（23 个 L1 入口） */
      if (!view.c) { paintNoCategory('Pilih kategori lewat menu Kategori, atau buka salah satu di bawah ini.'); return; }

      /* ② 类目值查不到（categories.json 缺失或参数写错）→ 印尼语提示 + 出口 */
      if (!t) { paintNoCategory('Kategori "' + view.c + '" tidak ditemukan.'); return; }

      /* ③ 正常：面包屑 + 同级类目 + 左栏筛选 + 右栏网格 */
      renderCategory(t);
    }).catch(function (e) {
      var el = document.getElementById('rm-body');
      if (el) el.innerHTML = emptyHtml('Gagal memuat data kategori. Coba muat ulang halaman.', '/produk', 'Semua produk');
      if (window.console) console.warn('[cat.js] load failed', e);
    });
  }

  /* --------------------------------------------------------- 交互绑定 */

  function scrollToListing() {
    var el = document.getElementById('rm-head');
    if (!el) return;
    try { window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.pageYOffset - 130), behavior: 'smooth' }); }
    catch (e) {}
  }

  function stateFromDom() {
    var boxes = RM.$$('#rm-brands input[type=checkbox]');
    view.brand = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.getAttribute('data-brand'); });
    var mn = RM.$('#rm-min'), mx = RM.$('#rm-max'), rt = RM.$('#rm-rating');
    view.minPrice = mn ? intOrNull(mn.value) : null;
    view.maxPrice = mx ? intOrNull(mx.value) : null;
    view.rating = (rt && rt.checked) ? RATING_FLOOR : 0;
    if (view.minPrice != null && view.maxPrice != null && view.minPrice > view.maxPrice) {
      var t = view.minPrice; view.minPrice = view.maxPrice; view.maxPrice = t;
      if (mn && mx) { mn.value = String(view.minPrice); mx.value = String(view.maxPrice); }
    }
  }

  /* 冒泡阶段委托（契约 §4.2）：排序 / 翻页 / 手机筛选 sheet / 关注类按钮不在此页存在。
     商品卡 [data-add] 加购由 app.js 的同级委托处理。 */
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

      if (t.id === 'rm-fopen') {
        var f = document.getElementById('rm-filters');
        if (f) f.classList.add('open');
        return;
      }
      if (t.id === 'f-apply') {
        stateFromDom();
        view.page = 1; writeUrl(); paint();
        var f2 = document.getElementById('rm-filters');
        if (f2) f2.classList.remove('open');
        scrollToListing();
        return;
      }
    });
  });

  /* 筛选输入变化：桌面即时应用（change 而非 input —— 价格框打字过程中不重建列表，避免光标跳动） */
  root.addEventListener('change', function (e) {
    safe(function () {
      var t = e.target;
      var isFilterInput = t && (t.id === 'rm-min' || t.id === 'rm-max' || t.id === 'rm-rating' ||
        (t.getAttribute && !!t.getAttribute('data-brand')));
      if (!isFilterInput) return;
      stateFromDom();
      view.page = 1;
      writeUrl(); paint();
    });
  });

  /* 点 sheet 外部或 Esc 收起手机端筛选（冒泡阶段，不 preventDefault） */
  document.addEventListener('click', function (e) {
    var f = document.getElementById('rm-filters');
    if (!f || !f.classList.contains('open')) return;
    var t = e.target;
    if (f.contains(t) || (t.closest && t.closest('#rm-fopen'))) return;
    f.classList.remove('open');
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') {
      var f = document.getElementById('rm-filters');
      if (f) f.classList.remove('open');
    }
  });

  window.addEventListener('popstate', function () {
    safe(function () {
      readUrl();
      var t = resolveCategory(view.c);
      if (!t) { paintNoCategory('Kategori "' + view.c + '" tidak ditemukan.'); return; }
      if (!target || norm(t.value) !== norm(target.value)) renderCategory(t);
      else paint();
    });
  });

  boot();
})();
