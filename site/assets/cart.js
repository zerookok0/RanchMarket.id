/* ==========================================================================
   Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）
   文件：site/assets/cart.js —— 购物车页（/cart）逻辑

   · 用在哪个页面：site/cart.html（构建后同时产出 /cart 与 /cart/index.html）

   · 依赖的数据 / 接口（全部来自 site/assets/app.js，本文件不改 app.js）：
       RM.mount()            装配头部 / 页脚 / 移动底栏 / 搜索联想 / 加购委托 / PageView
       RM.cart.items()       localStorage `rm_cart` → [{id,name,img,price,list,qty,brand,loc}]
       RM.cart.setQty(id,n)  改数量（内部：n<=0 → 删除；n>99 → 截到 99）
       RM.cart.remove(id)    删除一行
       RM.cart.subtotal()    现价合计；RM.cart.savings() 划线价 - 现价 的合计
       RM.cart.count()       件数合计（数量求和，不是行数）
       RM.url.product(row)   '/p/<slug>/ps--<id>'（row 没 slug 时退化成 '/p/<id>/ps--<id>'）
       RM.data.index()       全量索引（本页只在后台用它把行的链接补成真 slug）
       RM.data.store()       store.json（取店铺名做分组店头，拿不到用常量兜底）
       RM.img.medium/onError 列表图口径 + 图片兜底占位
       事件：window 'cart:change'（add/setQty/remove/clear 都会派发）→ 本页重新渲染

   · 关键行为：
       1. 按店铺分组渲染（本站购物车条目没有 store 字段，全部属于 RAM-70107，
          仍然按 item.store||RM.config.storeCode 分组，将来多店数据也能正确渲染）；
       2. 每行：图片 / 名称（点进 /p/<slug>/ps--<id>）/ 现价 + 划线原价 /
          数量步进（.qty，− + 输入框，改完调 RM.cart.setQty）/ 删除（.rm → RM.cart.remove）；
       3. 右侧 .sum-card：Total harga / Hemat（绿色，>0 才显示）/ Pengiriman=Gratis /
          Total bayar / Buat pesanan → /checkout；
       4. 手机端（≤720px）base.css 自动隐藏 .sum-card，改用吸底 .m-cartbar
          （Total bayar + Buat pesanan (N)）；base.css 里有 body:has(.m-cartbar) 的底部留白；
       5. 空车 → .empty +「Keranjang kamu masih kosong」+ 回 /produk 的按钮；
       6. 任何变更后监听 'cart:change' 重新渲染（数据源仍是 localStorage，单一事实来源）。

   · 契约相关：
       《建站结账页契约》v1.0 §2 路由（/checkout 为目录形式、/order/<单号> 由前端决定）、
       §8 禁止清单——本页没有 Service Worker、没有 <base>、没有捕获阶段
       preventDefault、没有 iframe 相关规则；PAGE-SPEC §1 页面骨架 / §5 混合口径
       （价格一律 RM.fmt.rp()、文案印尼语、空态用 .empty）。

   · 样式：只用 site/assets/base.css 已有类名；本页在 cart.html 里带了 4 行
     小补丁（.sum-card .btn 间距 / .badge.free 字号 / .empty .btn 间距 /
     .cart-row .pr s 换行），base.css 本身未改动。
   ========================================================================== */
RM.mount();

(function () {
  'use strict';

  /** 渲染宿主：同时是 app.js 里 RM.showFatal() 的兜底宿主（id=cart-root） */
  var ROOT_ID = 'cart-root';
  /** 店头 logo 用本地资源（源站店铺头像已被本站 logo-ranch-round.png 复刻） */
  var STORE_LOGO = '/assets/logo-ranch-round.png';
  /** store.json 拿不到时的店头兜底文案（与 store.json 里 name / badge 一致） */
  var STORE_FALLBACK = { name: 'Ranch Market', badge: 'Toko Resmi' };
  /** store.json 里的店铺信息（异步到；到了再补渲染一次店头） */
  var storeInfo = null;
  /** 商品 id → slug 映射（购物车行里只有 id，没有 slug；后台补全链接用） */
  var slugMap = null;
  var slugLoading = false;

  function esc(s) { return RM.fmt.esc(s); }

  function root() { return document.getElementById(ROOT_ID); }

  function storeName() { return (storeInfo && storeInfo.name) || STORE_FALLBACK.name; }

  function storeBadge() {
    // 官网口径：店头徽标直接取 store.json 的 badge.name（现在 = 'Toko Resmi'）
    var n = (storeInfo && storeInfo.badge && storeInfo.badge.name) || '';
    return n || STORE_FALLBACK.badge;
  }

  /** 商品链接：有 slug（后台补全过）就用真 slug，否则用 id 兜底（路由按 ps--<id> 取商品） */
  function productHref(it) {
    var slug = (slugMap && slugMap[it.id]) || it.slug || '';
    return '/p/' + encodeURIComponent(slug || String(it.id)) + '/ps--' + encodeURIComponent(String(it.id));
  }

  /** 单行：图片 / 名称（可点）/ 现价 + 划线原价 / 数量步进 / 删除
      结构顺序与 base.css 手机端 grid-template-areas（img nm pr qty rm）一一对应 */
  function rowHtml(it) {
    var id = esc(it.id);
    var list = Number(it.list || 0);
    var strike = (list > Number(it.price || 0)) ? '<s>' + RM.fmt.rp(list) + '</s>' : '';
    return '' +
      '<div class="cart-row" data-id="' + id + '">' +
        '<img src="' + esc(RM.img.medium(it.img)) + '" alt="' + esc(it.name) + '" loading="lazy" decoding="async" onerror="RM.img.onError(this)">' +
        '<a class="nm" data-nm="' + id + '" href="' + esc(productHref(it)) + '">' + esc(it.name) + '</a>' +
        '<div class="pr">' + RM.fmt.rp(it.price) + strike + '</div>' +
        '<div class="qty">' +
          '<button type="button" data-dec="' + id + '" aria-label="Kurangi jumlah">&minus;</button>' +
          '<input type="text" inputmode="numeric" pattern="[0-9]*" value="' + (Number(it.qty) || 1) +
            '" data-qty="' + id + '" aria-label="Jumlah ' + esc(it.name) + '">' +
          '<button type="button" data-inc="' + id + '" aria-label="Tambah jumlah">+</button>' +
        '</div>' +
        '<button class="rm" type="button" data-del="' + id + '" title="Hapus dari keranjang" aria-label="Hapus ' + esc(it.name) + '">&times;</button>' +
      '</div>';
  }

  /** 按店铺分组（Ranch Market 单店：只会有一组；分组键保留 item.store 以便将来扩展） */
  function groupsHtml(items) {
    var groups = [], map = Object.create(null);
    for (var i = 0; i < items.length; i++) {
      var key = items[i].store || items[i].storeCode || RM.config.storeCode;
      if (!map[key]) { map[key] = { key: key, items: [] }; groups.push(map[key]); }
      map[key].items.push(items[i]);
    }
    return groups.map(function (g) {
      return '<section class="cart-store">' +
        '<div class="st-head">' +
          '<img src="' + STORE_LOGO + '" width="22" height="22" alt="' + esc(storeName()) + '" onerror="RM.img.onError(this)">' +
          '<b>' + esc(storeName()) + '</b>' +
          '<span class="st-badge">' + esc(storeBadge()) + '</span>' +
        '</div>' +
        g.items.map(rowHtml).join('') +
      '</section>';
    }).join('');
  }

  /** 右侧合计卡（桌面）；金额口径与 app.js 完全一致：subtotal / savings */
  function sumHtml() {
    var sub = RM.cart.subtotal();
    var save = RM.cart.savings();
    var h = '<aside class="sum-card">' +
      '<h3>Ringkasan pesanan</h3>' +
      '<div class="sum-row"><span>Total harga</span><span>' + RM.fmt.rp(sub) + '</span></div>';
    // 有省才有「Hemat」行；绿色数字复用 base.css 的 .badge.free（绿字 + 浅绿底）
    if (save > 0) h += '<div class="sum-row"><span>Hemat</span><span class="badge free">-' + RM.fmt.rp(save) + '</span></div>';
    h += '<div class="sum-row"><span>Pengiriman</span><span>Gratis</span></div>' +
      '<div class="sum-row total"><span>Total bayar</span><span>' + RM.fmt.rp(sub) + '</span></div>' +
      '<a class="btn block" href="/checkout">Buat pesanan</a>' +
      '</aside>';
    return h;
  }

  /** 手机端吸底条（≤720px 由 base.css 显示；桌面 display:none） */
  function barHtml() {
    var n = RM.cart.count();
    return '<div class="m-cartbar">' +
      '<div class="tot">Total bayar<b>' + RM.fmt.rp(RM.cart.subtotal()) + '</b></div>' +
      '<a class="btn" href="/checkout">Buat pesanan (' + n + ')</a>' +
      '</div>';
  }

  /** 空车态 */
  function emptyHtml() {
    return '<div class="empty">' +
      '<div class="ico">🛒</div>' +
      '<p>Keranjang kamu masih kosong</p>' +
      '<p>Yuk pilih produk segar dari Ranch Market dulu.</p>' +
      '<a class="btn" href="/produk">Mulai belanja</a>' +
      '</div>';
  }

  /** 全量渲染（唯一出口；任何数据变更后都走这里） */
  function render() {
    var host = root();
    if (!host) return;
    var items = RM.cart.items();
    if (!items.length) { host.innerHTML = emptyHtml(); return; }
    host.innerHTML = '<div class="cart-grid">' +
        '<div>' + groupsHtml(items) + '</div>' +
        sumHtml() +
      '</div>' + barHtml();
    upgradeLinks();
  }

  /** 后台把行内链接补成真 slug（/p/<slug>/ps--<id>）
      索引体积大，不阻塞首屏：先按 id 渲染可用的链接，到货后再原地替换 href */
  function upgradeLinks() {
    if (slugMap || slugLoading) { if (slugMap) applySlugs(); return; }
    slugLoading = true;
    RM.data.index().then(function (rows) {
      slugMap = Object.create(null);
      for (var i = 0; i < rows.length; i++) slugMap[rows[i].id] = rows[i].slug || '';
      applySlugs();
    }).catch(function () { slugLoading = false; });  // 索引拿不到不影响购物车功能
  }

  function applySlugs() {
    var items = RM.cart.items();
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      if (!slugMap[it.id]) continue;
      var a = document.querySelector('[data-nm="' + it.id + '"]');
      if (a) a.setAttribute('href', productHref(it));
    }
  }

  /* ---------------------------------------------------------------- 交互 */

  /* 步进 / 删除：document 冒泡阶段事件委托（契约 §8 禁止捕获阶段 preventDefault；
     这里按钮是 <button type="button">，本来就没有默认行为，不需要 preventDefault） */
  document.addEventListener('click', function (e) {
    var el = e.target && e.target.closest ? e.target.closest('[data-inc],[data-dec],[data-del]') : null;
    if (!el) return;
    var host = root();
    if (!host || !host.contains(el)) return;
    var id;
    if (el.hasAttribute('data-del')) {
      RM.cart.remove(el.getAttribute('data-del'));      // remove() 内部会派发 cart:change → 重渲染
      return;
    }
    id = el.getAttribute('data-inc') || el.getAttribute('data-dec');
    var items = RM.cart.items();
    var cur = 1;
    for (var i = 0; i < items.length; i++) if (items[i].id === id) cur = Number(items[i].qty) || 1;
    var next = cur + (el.hasAttribute('data-inc') ? 1 : -1);
    RM.cart.setQty(id, next);                           // next<=0 时 setQty 内部会转成删除
  });

  /* 数量输入框：失焦/回车后提交（change 事件），清空视为 1，非数字一律忽略成 1 */
  document.addEventListener('change', function (e) {
    var inp = e.target;
    if (!inp || !inp.getAttribute || !inp.getAttribute('data-qty')) return;
    var host = root();
    if (!host || !host.contains(inp)) return;
    var v = parseInt(String(inp.value).replace(/[^\d]/g, ''), 10);
    RM.cart.setQty(inp.getAttribute('data-qty'), isNaN(v) ? 1 : v);   // >99 会被 setQty 截到 99
  });

  /* ---------------------------------------------------------------- 启动 */

  render();
  window.addEventListener('cart:change', render);   // 任何变更后重渲染（含头部角标由 app.js 负责）

  // 店头店铺名走 store.json；拿到后重渲染一次（不阻塞首屏）
  RM.data.store().then(function (s) {
    if (!s) return;
    storeInfo = s;
    var host = root();
    if (host && host.querySelector('.cart-store')) render();
  }).catch(function () {});
})();
