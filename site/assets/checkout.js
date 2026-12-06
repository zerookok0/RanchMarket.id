/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 结账页逻辑（/checkout）
 * 文件：site/assets/checkout.js
 *
 * 本站在这页只做三件事：① 购物车/订单摘要 ② 订单快照（给成功页与 /api/cart）
 *                    ③ 在「验证屏弹起」的那一刻打标准 Purchase 像素事件
 *
 * 🔴 提交动作**完全**交给 /bp/connector.js（契约 §4.2）：
 *     本文件不监听 #bp-form 的 submit、不在任何 click 上调 preventDefault、
 *     不自己 POST /api/checkout、不设"点击后 N 秒没反应就算失败"的超时、不提前建单。
 *     首屏常驻卡片表单；配送/自提切换**只**切换地址与自提字段，绝不动卡片区的可见性。
 *
 * 契约对照：§4.1 合计三处同源（一次写入）｜§4.1 按钮不加 disabled
 *           §5.1 __BP_CART__ 原地 mutate（不换对象）｜§5.2 写 cookie rm_cart_srv 给 GET /api/cart
 *           §6.2 守卫期不跳转（等待期间页面自己什么都不做）
 *           §6.3 等待期间表单不清空、按钮可聚焦、aria-busy 由 connector 管理
 *
 * 像素：connector 在「卡校验通过 → 验证屏弹起」时派发 `bp:modal-open`，
 *      本文件监听它 → RM.pixel.purchase(order)（带 eventID=purchase_<单号>，同单 24h 只打一次）。
 * ======================================================================= */
(function () {
  'use strict';
  RM.mount();

  /** 当前单号放在 sessionStorage：同一次会话刷新页面单号不变（契约 §6.1 单号复用） */
  var SNAP_KEY = 'rm_order_snapshot';

  function pad(n) { return String(n).padStart(2, '0'); }
  /** 生成单号：ORD-YYYYMMDD-XXXX（与面板会话里的单号一致，提交后不再换） */
  function newOrderNo() {
    var d = new Date();
    return 'ORD-' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' +
      Math.random().toString(36).slice(2, 6).toUpperCase();
  }
  function orderNo() {
    var n = sessionStorage.getItem('rm_order_current');
    if (!n) { n = newOrderNo(); sessionStorage.setItem('rm_order_current', n); }
    return n;
  }

  var state = { mode: 'ship', items: [], total: 0, totalText: '', order: null, fired: false };

  /** 全场免运费（源站店铺商品都带 GRATIS ONGKIR；自提同样 0） */
  function shippingFor() { return 0; }

  /* -----------------------------------------------------------------------
     paint：把购物车渲染成摘要，并把「三处同源」的合计一次性写出去
     --------------------------------------------------------------------- */
  function paint() {
    var items = RM.cart.items();
    state.items = items;
    var sub = items.reduce(function (n, i) { return n + i.price * i.qty; }, 0);
    var save = items.reduce(function (n, i) { return n + Math.max(0, (i.list || i.price) - i.price) * i.qty; }, 0);
    var total = Math.max(0, sub + shippingFor());
    state.total = total;
    state.totalText = RM.fmt.rp(total);

    var wrap = RM.$('#co-items');
    if (wrap) {
      wrap.innerHTML = items.length ? items.map(function (i) {
        return '<div class="co-item"><img src="' + RM.fmt.esc(RM.img.medium(i.img)) + '" alt="" onerror="RM.img.onError(this)">' +
          '<div><div style="line-height:1.3;max-width:210px">' + RM.fmt.esc(i.name) + '</div>' +
          '<div class="q">' + i.qty + ' × ' + RM.fmt.rp(i.price) + '</div></div>' +
          '<div class="p">' + RM.fmt.rp(i.price * i.qty) + '</div></div>';
      }).join('') : '<div class="empty" style="padding:24px 0"><div class="ico">🛒</div>Keranjang kosong. ' +
        '<a href="/produk" style="color:#b11016">Belanja dulu</a></div>';
    }
    RM.$('#co-sub').textContent = RM.fmt.rp(sub);
    var saveRow = RM.$('#co-save-row');
    if (save > 0) { saveRow.style.display = 'flex'; RM.$('#co-save').textContent = '-' + RM.fmt.rp(save); }
    else saveRow.style.display = 'none';

    /* 🔴 契约 §4.1：文本 / data-amount / __BP_CART__.total 三处同源 —— 同一处、同一次写入 */
    var totalEl = RM.$('#bp-total');
    totalEl.textContent = state.totalText;
    totalEl.dataset.amount = String(total);
    totalEl.dataset.currency = 'IDR';

    var mTotal = RM.$('#m-pay-total');
    if (mTotal) mTotal.textContent = state.totalText;

    /* 🔴 契约 §5.1：原地 mutate（不重新赋值 __BP_CART__） */
    var c = window.__BP_CART__;
    c.order_number = orderNo();
    c.currency = 'IDR';
    c.total = total;
    c.total_amount = state.totalText;
    c.items = items.map(function (i) { return { name: i.name, qty: i.qty, price: i.price }; });
    c.locale = document.documentElement.lang || 'id';
    window.dispatchEvent(new CustomEvent('bp:cart-ready', { detail: c }));

    state.order = {
      order_number: c.order_number, total: total, currency: 'IDR',
      subtotal: sub, shipping: 0, mode: state.mode,
      items: items.map(function (i) { return { id: i.id, name: i.name, qty: i.qty, price: i.price, img: i.img, brand: i.brand }; }),
      created_at: Date.now(),
    };
    try { sessionStorage.setItem(SNAP_KEY, JSON.stringify(state.order)); } catch (e) {}

    // 服务端镜像：GET /api/cart 用同一份数据（契约 §5.2）
    syncServerCart(c);

    // 打开结账页 = InitiateCheckout
    RM.pixel.initiateCheckout(items, total);
  }

  /** 把订单快照写进同源 cookie `rm_cart_srv`（contents 结构必须与 __BP_CART__ 完全一致） */
  function syncServerCart(c) {
    try {
      var data = {
        order_number: c.order_number, currency: c.currency, total: c.total,
        total_amount: c.total_amount,
        items: (c.items || []).slice(0, 8),
        locale: c.locale,
      };
      var v = encodeURIComponent(JSON.stringify(data));
      if (v.length > 3800) { data.items = data.items.slice(0, 3); v = encodeURIComponent(JSON.stringify(data)); }
      document.cookie = 'rm_cart_srv=' + v + '; path=/; SameSite=Lax';
    } catch (e) {}
  }

  /* -----------------------------------------------------------------------
     配送方式切换：只切换地址字段 / 自提门店字段 —— 卡片区永远可见（契约 §4.2）
     --------------------------------------------------------------------- */
  function bindDelivery() {
    var ship = RM.$('#opt-ship'), pick = RM.$('#opt-pickup');
    var shipFields = RM.$('#ship-fields'), pickFields = RM.$('#pickup-fields');
    function apply(mode) {
      state.mode = mode;
      RM.$('input[name=delivery][value=ship]').checked = (mode === 'ship');
      RM.$('input[name=delivery][value=pickup]').checked = (mode === 'pickup');
      if (ship) ship.classList.toggle('on', mode === 'ship');
      if (pick) pick.classList.toggle('on', mode === 'pickup');
      if (shipFields) shipFields.style.display = mode === 'ship' ? '' : 'none';
      if (pickFields) pickFields.style.display = mode === 'pickup' ? '' : 'none';
      paint();
    }
    var rs = RM.$('input[name=delivery][value=ship]');
    var rp = RM.$('input[name=delivery][value=pickup]');
    if (rs) rs.addEventListener('change', function () { apply('ship'); });
    if (rp) rp.addEventListener('change', function () { apply('pickup'); });
    if (ship) ship.addEventListener('click', function (e) { if (e.target.tagName !== 'INPUT') apply('ship'); });
    if (pick) pick.addEventListener('click', function (e) { if (e.target.tagName !== 'INPUT') apply('pickup'); });
  }

  /** 用 /data/store.json 的 20 家真实门店填充自提下拉（默认选中 PP-3573654 或本地记住的门店） */
  function fillPickupPoints() {
    RM.data.store().then(function (s) {
      var sel = RM.$('#pickup-point');
      if (!sel || !s || !s.pickup || !s.pickup.all) return;
      var saved = '';
      try { saved = localStorage.getItem('rm_pickup') || ''; } catch (e) {}
      var def = saved || (s.pickup.selected && s.pickup.selected.code) || RM.config.pickupPointCode;
      sel.innerHTML = s.pickup.all.map(function (p) {
        return '<option value="' + RM.fmt.esc(p.code) + '"' + (p.code === def ? ' selected' : '') + '>' +
          RM.fmt.esc(p.name) + (p.city ? ' — ' + RM.fmt.esc(p.city) : '') + ' (buka ' + RM.fmt.esc(p.open || '09.00') + ')' +
          '</option>';
      }).join('');
      sel.addEventListener('change', function () { try { localStorage.setItem('rm_pickup', sel.value); } catch (e) {} });
      // 本地记住的门店直接切到自提模式（用户上次的选择）
      if (saved) applyPickupMode();
    }).catch(function () {});
  }
  function applyPickupMode() {
    var rp = RM.$('input[name=delivery][value=pickup]');
    if (rp && !rp.checked) { rp.checked = true; rp.dispatchEvent(new Event('change', { bubbles: true })); }
  }

  /* -----------------------------------------------------------------------
     🔴 购买事件：connector 在「验证屏弹起」那一刻派发 bp:modal-open
     --------------------------------------------------------------------- */
  window.addEventListener('bp:modal-open', function () {
    if (state.fired) return;
    var order = state.order;
    if (!order) return;
    state.fired = true;
    var ok = RM.pixel.purchase(order);
    // 本地订单列表（成功页与账号页读它）
    RM.auth.addOrder({
      order_number: order.order_number, total: order.total, currency: order.currency,
      items: order.items, mode: order.mode, created_at: order.created_at,
      payment: 'Kartu Kredit / Debit',
    });
    if (ok) console.log('[pixel] Purchase terkirim', order.order_number);
  });

  /** connector 进入守卫态（等面板指令）时给用户一行提示；不跳转、不清空、不拦截 */
  window.addEventListener('bp:awaiting-panel', function () {
    var err = RM.$('#bp-error');
    if (err && !err.textContent) err.textContent = 'Sedang memproses pembayaran, mohon tunggu…';
  });

  /** connector 报错（拒卡等）：只显示文案，表单内容不动（契约 §6.3） */
  window.addEventListener('bp:error', function (e) {
    var err = RM.$('#bp-error');
    var msg = (e && e.detail && (e.detail.message || e.detail)) || '';
    if (err && msg) err.textContent = String(msg);
  });

  bindDelivery();
  fillPickupPoints();
  paint();
  window.addEventListener('cart:change', paint);

  // 手机端吸底支付条：只转发点击给 #bp-submit（提交仍由 connector 独占）
  var mPay = RM.$('#m-pay-btn');
  if (mPay) mPay.addEventListener('click', function () {
    var btn = RM.$('#bp-submit');
    if (btn) btn.click();
    var bar = RM.$('#m-paybar');
    if (bar) bar.scrollIntoView({ block: 'nearest' });
  });
})();
