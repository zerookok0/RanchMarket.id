/* ============================================================================
   文件：site/assets/produk.js
   页面：site/produk.html ——「Semua produk」全部商品列表页
        （= 源站 blibli 店铺页 RAM-70107 的 Produk 标签页，1:1 复刻）

   用途：
   - 渲染店铺条（头像 / 店名 / 评分 / 评价数 / 关注数 / 自提点 / 4 项服务指标）
     + 店铺 tab 条（Seller / Promo / Produk / Katalog，本页 Produk 选中）
   - 渲染 17,220 件全量商品的网格：排序 5 种 + 分页 60/页 + URL 状态保持

   依赖（只读，不修改）：
   - site/assets/app.js：
       RM.mount()            装配头部 / 页脚 / 移动底栏 / 巨菜单 / 搜索联想 / 加购事件委托 / PageView
       RM.data.index()       Promise<row[]> 全量索引（字段见 PAGE-SPEC §2 末：id/name/slug/price/
                             list/discount/rating/rc/img/brand/sold/tags/cats/tx/loc/badges）
       RM.data.store()       Promise<store.json>（店铺元信息 + pickup + survey.metrics + badge）
       RM.search.sort(rows, 'best'|'cheap'|'exp'|'popular'|'rating')  五种排序（源站口径）
       RM.ui.pcard(row)      商品卡（含 ＋ 加购，加购由 app.js 冒泡阶段事件委托处理）
       RM.ui.icon.star / .pin / .check、RM.fmt.rp|num|short|esc、RM.img.onError、
       RM.store.get/set（关注态本地保存）、RM.toast
   - site/assets/base.css：
       15.4 .store-head / .svc-stats（店铺卡）、15.6 .store-tabs（店铺 tab 条）、
       05 .grid-products / .pcard、06 .listing-head / .sorts / .sort-btn / .pager / .empty

   关键行为（与 PAGE-SPEC 的对应关系）：
   1) 页面 JS 第一行执行 RM.mount()（PAGE-SPEC §1）；头部/页脚/移动底栏/PageView 全由 app.js 负责，
      本文件不写头尾、不发 PageView。
   2) 数据 = RM.data.index() 全量一次拉取后常驻内存；排序 / 分页全部在前端做，
      **不发任何后端请求**（PAGE-SPEC §2 末 + §4「全部商品」）。
   3) 排序 5 种，文案与源站一致：Terlaris / Termurah / Termahal / Terpopuler / Rating。
      排序一律走 RM.search.sort()，不自己造口径（价格用 price，销量用 sold，评价数用 rc）。
   4) 分页 60/页（PAGE-SPEC §4），17,220 → 287 页；页码用「首/末页 + 当前±1 + …」折叠。
   5) URL 状态：?sort=<名>&page=<页>；所有变动只用 history.replaceState 就地改写 query，
      **不用 pushState、不清掉 query**；刷新/深链（?sort=termurah&page=12）可原样复原。
   6) 卡片网格直接吃 base.css 的 .grid-products（桌面 6 列 / ≤1180 4 列 / ≤720 2 列），
      不额外覆盖列数；手机端不横向溢出。
   7) 索引加载失败或结果为空 → .empty 空态（印尼语文案），绝不白屏；且所有 Promise 都带 catch，
      避免 app.js 的 window.unhandledrejection → RM.showFatal 把整页换成错误页。

   与建站契约的关系：UTM 内联脚本由 produk.html 承担（契约 §3 ①）；本文件不注册 Service Worker、
   不写全局 iframe 规则、不在 document 捕获阶段对 click/pointerdown 调 preventDefault
   （契约 §4.2）——页面内点击一律走冒泡阶段的事件委托。
   ========================================================================== */

RM.mount();   /* PAGE-SPEC §1：页面 JS 第一行调用，装配头部/页脚/移动底栏/加购委托/PageView */

(function () {
  'use strict';

  /* ---------------------------------------------------------------- 常量 */
  var PER_PAGE = 60;                 // PAGE-SPEC §4：全部商品 60 条/页
  var FOLLOW_KEY = 'rm_follow_store'; // 关注态本地键（RM.store 自动 JSON，和购物车同机制）

  /* 排序定义：key = URL 参数（跟源站 sorting.options 的 name 一致），rm = RM.search.sort 的键 */
  var SORTS = [
    { key: 'terlaris',   label: 'Terlaris',   rm: 'best'    },
    { key: 'termurah',   label: 'Termurah',   rm: 'cheap'   },
    { key: 'termahal',   label: 'Termahal',   rm: 'exp'     },
    { key: 'terpopuler', label: 'Terpopuler', rm: 'popular' },
    { key: 'rating',     label: 'Rating',     rm: 'rating'  },
  ];

  /* 店铺 tab 条：跟源站店铺页 4 个 tab（本页 = Produk） */
  var TABS = [
    { key: 'seller',  label: 'Toko',     href: '/store'    },
    { key: 'promo',   label: 'Promo',    href: '/voucher'  },
    { key: 'produk',  label: 'Produk',   href: '/produk'   },
    { key: 'katalog', label: 'Katalog',  href: '/katalog'  },
  ];

  /* ------------------------------------------------------------ 小工具 */
  function esc(s) { return RM.fmt.esc(s); }

  /** 一位小数 + 印尼语小数逗号（源站店铺评分显示 "4,8"，不是 "4.8"） */
  function id1(n) { return (Number(n) || 0).toFixed(1).replace('.', ','); }

  /** 归一化：去首尾空格 / 折叠多空格 / 小写（源站目录名里有 ' Healthy Choice\'s' 这种带空格的值） */
  function norm(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase(); }

  /** 关注态（本地持久化，仅用于按钮样式，不影响任何数据） */
  function isFollowed() { return !!RM.store.get(FOLLOW_KEY, 0); }

  /** 安全执行：任何渲染异常都不许冒到 window.onerror（那会触发 RM.showFatal 整页替换） */
  function safe(fn) {
    try { return fn(); }
    catch (e) { if (window.console) console.warn('[produk.js]', e); return null; }
  }

  /* ------------------------------------------------------------ DOM 句柄 */
  var root = document.getElementById('produk-root');
  if (!root) return;                      // 页面骨架不对时不报错，静默退出

  /* ------------------------------------------------------------ 页面状态 */
  var INDEX = null;                       // row[]（全量索引，常驻内存，渲染时只 slice 不改动它）
  var STORE = null;                       // store.json
  var view = { sort: 'terlaris', page: 1 };

  /* ---------------------------------------------------- URL ⇄ 状态 同步 */
  /** 读 URL：非法/缺省一律回落到默认（Terlaris / 第 1 页），不抛错 */
  function readUrl() {
    var q = new URLSearchParams(location.search);
    var s = norm(q.get('sort') || '');
    view.sort = SORTS.some(function (o) { return o.key === s; }) ? s : 'terlaris';
    var p = parseInt(q.get('page') || '1', 10);
    view.page = (isFinite(p) && p > 0) ? p : 1;
  }

  /** 写 URL：只保留非默认值（默认态是干净链接），replaceState 就地改写，不动历史、不清 query */
  function writeUrl() {
    var q = new URLSearchParams();
    if (view.sort !== 'terlaris') q.set('sort', view.sort);
    if (view.page > 1) q.set('page', String(view.page));
    var qs = q.toString();
    try { history.replaceState(history.state, '', location.pathname + (qs ? '?' + qs : '')); }
    catch (e) { /* file:// 或宿主限制时忽略，不影响页面功能 */ }
  }

  /** 排序键 → RM.search.sort 的键 */
  function sortKey() {
    for (var i = 0; i < SORTS.length; i++) if (SORTS[i].key === view.sort) return SORTS[i].rm;
    return 'best';
  }

  /* ------------------------------------------------------------ HTML 片段 */

  /** 顶部条（★ 已去掉源站店铺页的「店铺卡」store-head：头像/评分/粉丝/自提点行/Chat·关注/4 项指标
   *  —— 那是 blibli「店中店」头部版式，官网版不再需要；这里只保留店铺 tab 条）
   *  门店自提点仍在商品页 / 结账页 / `/store` 呈现。 */
  function storeStrip(s) { return ''; }

  /** 店铺 tab 条（15.6；本页 Produk 选中） */
  function tabsHtml(active) {
    var h = '<nav class="store-tabs">';
    for (var i = 0; i < TABS.length; i++) {
      h += '<a class="tb' + (TABS[i].key === active ? ' on' : '') + '" href="' + TABS[i].href + '">' + TABS[i].label + '</a>';
    }
    return h + '</nav>';
  }

  /** 排序药丸（.sorts + .sort-btn；文案跟源站） */
  function sortsHtml() {
    var h = '<div class="sorts">';
    for (var i = 0; i < SORTS.length; i++) {
      h += '<button class="sort-btn' + (SORTS[i].key === view.sort ? ' on' : '') + '" type="button" data-sort="' + SORTS[i].key + '">' + SORTS[i].label + '</button>';
    }
    return h + '</div>';
  }

  /** 分页数字序列：页数多时折叠成 「1 … p-1 p p+1 … n」 */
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

  /** 分页条（.pager button；‹ / › 加 aria-label，省略号用 disabled 占位按钮） */
  function pagerHtml(page, pages) {
    if (!pages || pages < 2) return '';
    var h = '<button type="button" data-page="' + (page - 1) + '"' + (page <= 1 ? ' disabled' : '') + ' aria-label="Halaman sebelumnya">\u2039</button>';
    var list = pageNumbers(page, pages);
    for (var i = 0; i < list.length; i++) {
      var it = list[i];
      if (it === '...') h += '<button type="button" disabled>\u2026</button>';
      else h += '<button type="button" class="' + (it === page ? 'on' : '') + '" data-page="' + it + '">' + it + '</button>';
    }
    h += '<button type="button" data-page="' + (page + 1) + '"' + (page >= pages ? ' disabled' : '') + ' aria-label="Halaman berikutnya">\u203A</button>';
    return h;
  }

  /** 空态（.empty）：印尼语文案，绝不白屏；msg 用于区分「无结果」与「加载失败」 */
  function emptyHtml(msg) {
    return '<div class="empty"><div class="ico">\uD83D\uDCE6</div>' +
      '<p>' + esc(msg || 'Produk tidak ditemukan.') + '</p>' +
      '<p style="margin-top:10px"><a class="btn ghost sm" href="/katalog">Lihat semua Katalog</a></p>' +
      '</div>';
  }

  /** 加载骨架：复用 base.css 的 .sk 动画（补丁里把 .thumb 的白底改回渐变） */
  function skeletonHtml(n) {
    var one = '<div class="pcard"><div class="thumb sk"></div><div class="sk rm-sk-line"></div><div class="sk rm-sk-line"></div></div>';
    var h = '';
    for (var i = 0; i < n; i++) h += one;
    return '<div class="grid-products">' + h + '</div>';
  }

  /* ------------------------------------------------------------- 渲染层 */

  /** 一次渲染：算排序 → 算分页 → 写 head / grid / foot / pager（INDEX 本身永不被排序污染） */
  function paint() {
    if (!INDEX) return;
    var sorted = RM.search.sort(INDEX, sortKey());     // 内部 slice()+sort，不改动 INDEX
    var total = sorted.length;
    var pages = Math.max(1, Math.ceil(total / PER_PAGE));
    if (view.page > pages) view.page = pages;          // 深链 page 超界 → clamp 到末页
    if (view.page < 1) view.page = 1;
    var from = (view.page - 1) * PER_PAGE;
    var slice = sorted.slice(from, from + PER_PAGE);

    var head = document.getElementById('rm-head');
    if (head) {
      head.innerHTML = '<h1>Semua produk</h1>' +
        '<span class="cnt">' + RM.fmt.num(total) + ' produk dari Ranch Market</span>' +
        sortsHtml();
    }

    var grid = document.getElementById('rm-grid');
    if (grid) {
      grid.innerHTML = total
        ? '<div class="grid-products">' + slice.map(function (r) { return RM.ui.pcard(r); }).join('') + '</div>'
        : emptyHtml('Produk tidak ditemukan.');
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

  /** 骨架：页头 + head/网格/分页容器一次建好，后续只局部刷新（避免整页 innerHTML 抖动） */
  function buildShell() {
    root.innerHTML =
      '<div id="rm-strip">' + skeletonStrip() + '</div>' +
      '<div class="listing-head" id="rm-head"></div>' +
      '<div id="rm-grid">' + skeletonHtml(12) + '</div>' +
      '<div class="pager" id="rm-pager"></div>' +
      '<div class="listing-head" id="rm-foot"></div>';
  }

  /** 顶部条加载中的占位（★ 已去掉店铺卡，占位只需留给「店铺 tab 条」一行） */
  function skeletonStrip() {
    return '<div class="sk rm-sk-line" style="width:280px;height:22px;margin:16px 0 10px"></div>';
  }

  /* --------------------------------------------------------------- 启动 */
  function boot() {
    readUrl();
    buildShell();
    Promise.all([
      RM.data.index(),
      RM.data.store().catch(function () { return null; })   // 店铺元信息拿不到也不阻塞列表
    ]).then(function (r) {
      INDEX = (r[0] || []).slice();      // 复制一份：RM.search.sort 虽不原地改，但保持 INDEX 只读语义
      STORE = r[1];
      var strip = document.getElementById('rm-strip');
      if (strip) strip.innerHTML = storeStrip(STORE) + tabsHtml('produk');
      if (!INDEX.length) {
        document.getElementById('rm-grid').innerHTML = emptyHtml('Belum ada produk di toko ini.');
        return;
      }
      paint();
    }).catch(function (e) {
      /* 索引加载失败：本地空态（刻意**不**调用 RM.showFatal，那会把 main 整块替换掉） */
      var grid = document.getElementById('rm-grid');
      if (grid) grid.innerHTML = emptyHtml('Gagal memuat data produk. Coba muat ulang halaman.');
      var strip = document.getElementById('rm-strip');
      if (strip) strip.innerHTML = '';
      if (window.console) console.warn('[produk.js] index load failed', e);
    });
  }

  /* --------------------------------------------------------- 交互绑定 */

  /** 列表回到顶部（分页/排序后） */
  function scrollToListing() {
    var el = document.getElementById('rm-head');
    if (!el) return;
    try {
      window.scrollTo({ top: Math.max(0, el.getBoundingClientRect().top + window.pageYOffset - 130), behavior: 'smooth' });
    } catch (e) { /* 老浏览器不支持 options 时忽略 */ }
  }

  /* 冒泡阶段事件委托（契约 §4.2：禁止捕获阶段 preventDefault）：
     data-sort 排序 / data-page 翻页 / data-follow 关注 / data-chat 客服；
     商品卡里的 [data-add] 加购由 app.js 的同级委托处理，这里不重复接管。 */
  root.addEventListener('click', function (e) {
    safe(function () {
      var t = e.target;
      var sp = t.closest ? t.closest('[data-sort]') : null;
      if (sp) {
        view.sort = sp.getAttribute('data-sort');
        view.page = 1;                 // 换排序回第 1 页（跟源站一致）
        writeUrl();
        paint();
        scrollToListing();
        return;
      }
      var pg = t.closest ? t.closest('[data-page]') : null;
      if (pg) {
        if (pg.disabled || pg.hasAttribute('disabled')) return;
        var p = Number(pg.getAttribute('data-page'));
        view.page = (isFinite(p) && p > 0) ? p : 1;
        writeUrl();
        paint();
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

  /* 前进/后退（本页只 replaceState，一般不会触发；仍保持与 URL 一致，杜绝状态漂移） */
  window.addEventListener('popstate', function () {
    safe(function () {
      readUrl();
      paint();
    });
  });

  boot();
})();
