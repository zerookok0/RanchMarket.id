/* ==========================================================================
   Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）
   文件：site/assets/order.js —— 下单成功页（/order/<order_number>）逻辑

   · 用在哪个页面：site/order.html
     （functions/order/[[path]].js 把 /order/<单号> 200 直出这个页面；URL 原样保留，
       所以单号从 location.pathname 最后一段读，服务端不做跳转——契约 §6.1 / R3）

   · 依赖的数据 / 接口（全部来自 site/assets/app.js，本文件不改 app.js / checkout.js）：
       RM.mount()                装配头部 / 页脚 / 移动底栏 / PageView
       RM.data.store()           store.json —— 自提点 code → 门店名（19 家门店 + 默认点）
       RM.auth.orders()          本地订单列表（结账成功时 checkout.js 已写入同一单）
       RM.auth.addOrder(o)       本地没有这单时补写（内部按 order_number 去重）
       RM.fmt.rp / date / esc    金额 / 日期 / 转义口径（与全站一致）
       RM.img.medium / onError   明细缩略图 + 兜底占位
       存储键（结账页 checkout.js 写入，本页只读）：
         `rm_order_snapshot`  🔴 写在 **sessionStorage**（同一次会话刷新单号不变），
                              本页 sessionStorage 优先、localStorage 兜底（兼容旧写法）；
                              真实结构（checkout.js paint() 写出）：
                              { order_number, total, currency:'IDR', subtotal, shipping:0,
                                mode:'ship'|'pickup',
                                items:[{id,name,qty,price,img,brand}], created_at }
         `rm_pickup`          **自提点 code 字符串**（如 'PP-3573654'，由门店下拉 change 时写入），
                              **不是门店名** → 本页用 store.json 的 pickup.all[code] 反查门店名；
                              也兼容对象形态 {code,name} / {selected:{code,name}} 与直接写门店名。

   · 关键行为：
       1. 单号取 URL：pathname 最后一段（忽略尾斜杠；/order 本身不算单号）；
       2. 顶部 .alert.ok：「Terima kasih! Pesanan kamu sudah diterima.」+ 单号放大醒目；
       3. 详情：单号 / 时间 / 实付金额 / 支付方式（固定 Kartu Kredit / Debit）/
          配送方式（Dikirim ke alamat 或 Ambil di toko · <所选门店名>）；
          模式判定优先级（与 checkout.js 口径一致）：快照/本地订单里的 mode 'ship'|'pickup'
          → 其次 rm_pickup 的存在（checkout 只在选了门店时才写，等价于"上次选自提"）
          → 最后默认配送；快照里 pickup:false 可硬否定自提；
       4. 预计到达：配送 → Diperkirakan tiba besok；自提 → Siap diambil hari ini di <门店名>；
       5. 商品明细读 `rm_order_snapshot`；读不到就用 RM.auth.orders() 里同一单号兜底；
       6. 两者都没有 → 仍显示单号 + 「Detail pesanan tidak tersedia di perangkat ini.」，
          不白屏、不编造数据；
       7. 底部：Lihat semua pesanan（/account）+ Lanjut belanja（/produk），
          并把本单写进 RM.auth.addOrder()（本地列表里已有同一单号就不重复写）；
       8. 自提且门店名尚未解析（rm_pickup 只有 code）时：等 store.json 一下（最多 300ms）再渲染，
          避免先闪出 'PP-3573654' 这种 code；超时/失败就按兜底名渲染，到货后再补渲染一次。

   · 快照字段兼容（多别名，避免结账/成功页两侧口径不一致就白屏）：
       order_number | number | orderNo      单号
       created_at   | ts | time | date      下单时间（毫秒/秒时间戳、ISO 字符串都认）
       items[{id|sku, name|title, img|image, price, list|origin_price, qty|quantity}]
       subtotal | total_harga                 合计（没有就按 items 现价×数量算）
       shipping                              运费（本站全场免运费＝0）
       total | grand_total | amount           实付
       mode | delivery | delivery_type | deliveryType | shipping_method | method
       pickup | pickup_name | pickup_code    自提门店（对象/字符串均可；false → 配送）

   · 契约相关：§6.1 成功页由前端 location.href 决定、单号复用不换号；
     §8 禁止清单——无 Service Worker、无 <base>、无捕获阶段 preventDefault；
     Purchase 像素由 checkout.js 在「验证屏弹起」那一刻打，本页不重复打。

   · 样式：只用 site/assets/base.css 已有类名；order.html 里带 3 行小补丁
     （.ord-no 单号字号 / .sum-card .btn 间距 / .spec-table td 断行）。
   ========================================================================== */
RM.mount();

(function () {
  'use strict';

  /** 渲染宿主：同时是 app.js 里 RM.showFatal() 的兜底宿主（id=order-root） */
  var ROOT_ID = 'order-root';
  /** 结账页写入的键（本页只读；快照在 sessionStorage，见文件头） */
  var SNAP_KEY = 'rm_order_snapshot';
  var PICKUP_KEY = 'rm_pickup';
  /** 站点只做卡付（契约：卡号字段同源、不跳第三方） */
  var PAY_LABEL = 'Kartu Kredit / Debit';
  /** 自提点 code → 门店名（store.json 的 pickup.all / pickup.selected 填充） */
  var pickupNames = Object.create(null);
  /** store.json 默认自提点名（rm_pickup 为空、但模式=自提时兜底） */
  var storePickupName = '';
  /** store.json 是否已到（到了就不再重复请求） */
  var storeReady = false;

  function esc(s) { return RM.fmt.esc(s); }
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function root() { return document.getElementById(ROOT_ID); }

  /** 单号：/order/<order_number> → pathname 最后一段（去掉尾斜杠与 URL 编码） */
  function orderNoFromUrl() {
    var segs = location.pathname.split('/').filter(Boolean);
    var last = segs.length ? segs[segs.length - 1] : '';
    if (/^order$/i.test(last)) last = '';           // 只有 /order（没有单号）时不算单号
    try { last = decodeURIComponent(last); } catch (e) {}
    return last || '';
  }

  /** 读原始字符串（不 JSON.parse，因为 rm_pickup 可能就是一个裸字符串 code） */
  function readRaw(key, area) {
    try { return area.getItem(key); } catch (e) { return null; }
  }

  /** 收集所有订单快照：sessionStorage 优先（checkout.js 真实写入位置），localStorage 兜底 */
  function snapshots() {
    var out = [];
    var areas = [];
    try { areas.push(sessionStorage); } catch (e) {}
    try { areas.push(localStorage); } catch (e) {}
    areas.forEach(function (area) {
      var raw = readRaw(SNAP_KEY, area);
      if (!raw) return;
      var v = null;
      try { v = JSON.parse(raw); } catch (e) { return; }
      if (Array.isArray(v)) {
        v.forEach(function (x) { if (x && typeof x === 'object') out.push(x); });
      } else if (v && typeof v === 'object') {
        if (v.items || v.total || v.order_number || v.subtotal) out.push(v);      // 单个快照
        else Object.keys(v).forEach(function (k) {                                  // 单号为键的对象表
          var x = v[k];
          if (x && typeof x === 'object') out.push(x);
        });
      }
    });
    return out;
  }

  /** 按单号精确取快照；单号对不上的快照**不**乱用（宁可不给明细，也不显示别人的订单） */
  function findSnapshot(no) {
    var list = snapshots();
    if (!list.length) return null;
    for (var i = list.length - 1; i >= 0; i--) {
      var on = String(list[i].order_number || list[i].number || list[i].orderNo || '');
      if (no && on && on === no) return list[i];
    }
    // 只有一条且没写单号时才敢当成本单（旧版写法 / 手工构造的快照）
    var anon = list.filter(function (x) {
      return !String(x.order_number || x.number || x.orderNo || '');
    });
    return anon.length === 1 && list.length === 1 ? anon[0] : null;
  }

  /** 本地订单列表里按单号找（RM.auth.orders()，结账成功时 checkout.js 已写入同一单） */
  function findRecord(no) {
    if (!no) return null;
    var list = RM.auth.orders();
    for (var i = 0; i < list.length; i++) {
      if (String(list[i] && list[i].order_number) === String(no)) return list[i];
    }
    return null;
  }

  /** 明细归一：快照 / 本地订单记录都过这一层（字段别名见文件头） */
  function itemsOf(o) {
    var raw = (o && o.items) || [];
    var out = [];
    for (var i = 0; i < raw.length; i++) {
      var it = raw[i] || {};
      out.push({
        id: String(it.id || it.sku || ''),
        name: it.name || it.title || 'Produk',
        img: it.img || it.image || '',
        price: num(it.price),
        list: num(it.list || it.origin_price || 0),
        qty: Math.max(1, num(it.qty || it.quantity || 1)),
      });
    }
    return out;
  }

  /** 读 rm_pickup（checkout.js 写的是自提点 code 字符串；同时兼容对象/门店名） */
  function pickFromStore() {
    var raw = readRaw(PICKUP_KEY, localStorage);
    if (raw == null || raw === '') return { code: '', name: '', mode: '' };
    var s = String(raw).trim();
    if (s.charAt(0) === '{' || s.charAt(0) === '"') {
      var o = null;
      try { o = JSON.parse(s); } catch (e) {}
      if (typeof o === 'string') s = o.trim();
      else if (o && typeof o === 'object') {
        var nm = o.name || o.point_name || o.pointName || (o.selected && o.selected.name) || '';
        var cd = o.code || o.point_code || o.pointCode || (o.selected && o.selected.code) || '';
        return { code: String(cd || ''), name: String(nm || ''), mode: String(o.mode || o.type || 'pickup') };
      }
    }
    // 纯字符串：'PP-xxxx' 是自提点 code（需要查 store.json 换门店名）；否则当成门店名
    var isCode = /^PP-/i.test(s) || (/^[A-Z0-9-]{4,}$/.test(s) && s.indexOf(' ') < 0);
    return { code: isCode ? s : '', name: isCode ? '' : s, mode: 'pickup' };
  }

  /** 把 store.json 里的 20 家门店建成 code → 名 映射（自提点 code 反查门店名） */
  function buildPickupMap(s) {
    storeReady = true;
    var pk = (s && s.pickup) || {};
    var list = pk.all || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].code) pickupNames[String(list[i].code)] = list[i].name || '';
    }
    var sel = pk.selected || {};
    if (sel.code) pickupNames[String(sel.code)] = sel.name || '';
    if (sel.name) storePickupName = sel.name;
  }

  /** 配送 / 自提判定 + 门店名解析（优先级与 checkout.js 口径一致，见文件头） */
  function deliveryInfo(snap, rec) {
    var pk = pickFromStore();
    var modeSrc = '';
    // ① 订单侧（快照优先，本地订单记录仅兜底）里的 mode 最权威：'ship' | 'pickup'
    //    快照是 checkout.js 在结账页当场写下的口径；本地订单记录可能来自更早的一次下单
    [snap, rec].forEach(function (o) {
      if (modeSrc || !o) return;
      modeSrc = String(o.mode || o.delivery || o.delivery_type || o.deliveryType ||
        o.shipping_method || o.method || '');
    });
    // ② rm_pickup 有值 ⇒ 上一次选了门店（checkout.js 只在选门店时才写这个键）
    if (!modeSrc) modeSrc = pk.mode;

    var isPickup;
    if (/pick|ambil|collect|toko/i.test(modeSrc)) isPickup = true;
    else if (/deliv|kirim|alamat|address|ship/i.test(modeSrc)) isPickup = false;
    else isPickup = !!(pk.code || pk.name);
    if (snap && snap.pickup === false) isPickup = false;      // 快照可硬否定自提

    // 门店名：订单里写了就用订单的；否则用 rm_pickup 的 code 反查门店名
    var code = (snap && (snap.pickup_code || (snap.pickup && typeof snap.pickup === 'object' ? snap.pickup.code : ''))) ||
      (rec && (rec.pickup_code || (rec.pickup && typeof rec.pickup === 'object' ? rec.pickup.code : ''))) || pk.code || '';
    var name = (snap && (snap.pickup_name || snap.pickup_point ||
        (snap.pickup && typeof snap.pickup === 'object' ? snap.pickup.name : (typeof snap.pickup === 'string' ? snap.pickup : '')))) ||
      (rec && (rec.pickup_name || rec.pickup_point)) || pk.name ||
      (code ? pickupNames[code] : '') || storePickupName || '';
    return { pickup: isPickup, name: String(name || ''), code: String(code || '') };
  }

  /** 时间显示：印尼语长日期 + 24 小时制（源站口径 "5 Desember 2026 · 23.10 WIB"） */
  function timeLabel(ts) {
    var d = new Date(ts || Date.now());
    var date = RM.fmt.date(d.getTime());
    var hm = '';
    try { hm = d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }); } catch (e) {}
    return date + (hm ? ' · ' + hm + ' WIB' : '');
  }

  /** 时间戳归一：毫秒数、秒数、ISO 字符串都认 */
  function tsOf(v) {
    if (v == null || v === '') return 0;
    if (typeof v === 'number') return v < 1e12 ? v * 1000 : v;
    var s = String(v);
    if (/^\d+$/.test(s)) { var n = Number(s); return n < 1e12 ? n * 1000 : n; }
    var t = Date.parse(s);
    return isNaN(t) ? 0 : t;
  }

  /** 明细行（base.css 的 .co-item：图 46px + 名称/数量 + 右侧金额） */
  function itemHtml(it) {
    return '<div class="co-item">' +
      '<img src="' + esc(RM.img.medium(it.img)) + '" alt="' + esc(it.name) + '" loading="lazy" decoding="async" onerror="RM.img.onError(this)">' +
      '<div><div>' + esc(it.name) + '</div>' +
        '<div class="q">' + it.qty + ' &times; ' + RM.fmt.rp(it.price) + '</div></div>' +
      '<div class="p">' + RM.fmt.rp(it.price * it.qty) + '</div>' +
      '</div>';
  }

  /** 底部按钮（两页一致：回订单列表 / 继续逛） */
  function actionsHtml() {
    return '<a class="btn block" href="/account">Lihat semua pesanan</a>' +
      '<a class="btn ghost block" href="/produk">Lanjut belanja</a>';
  }

  /** 兜底：取不到快照时也要可读（显示单号 + 提示），绝不白屏 */
  function fallbackHtml(no, msg) {
    var h = '';
    if (no) h += '<div class="alert ok">Terima kasih! Pesanan kamu sudah diterima.<br>No. pesanan: <b class="ord-no">' + esc(no) + '</b></div>';
    h += '<div class="alert ' + (no ? 'info' : 'err') + '">' + esc(msg) + '</div>';
    h += '<div class="sum-card">' + actionsHtml() + '</div>';
    return h;
  }

  /** 把本单写进本地订单列表（已存在同一单号则跳过，addOrder 内部也会去重） */
  function saveOrder(o) {
    if (!o || !o.order_number) return;
    if (findRecord(o.order_number)) return;
    RM.auth.addOrder(o);
  }

  /** 主渲染（同步，不白屏） */
  function render() {
    var host = root();
    if (!host) return;

    var no = orderNoFromUrl();
    var snap = findSnapshot(no);
    var rec = findRecord(no);
    if (!no) no = (snap && (snap.order_number || snap.number)) || (rec && rec.order_number) || '';
    var src = snap || rec;

    // ① 单号与快照都没有 → 明确的空态文案（不白屏）
    if (!no && !src) {
      host.innerHTML = fallbackHtml('', 'Nomor pesanan tidak ditemukan di tautan ini. Buka halaman ini dari tautan pesanan kamu.');
      return;
    }
    // ② 有单号但本机没有快照 / 订单记录 → 显示单号 + 提示（要求原文）
    if (!src) {
      host.innerHTML = fallbackHtml(no, 'Detail pesanan tidak tersedia di perangkat ini.');
      return;
    }

    var items = itemsOf(src);
    var sub = num(src.subtotal) || items.reduce(function (n, it) { return n + it.price * it.qty; }, 0);
    var ship = num(src.shipping);
    var total = num(src.total || src.grand_total || src.amount) || (sub + ship);
    var created = tsOf(src.created_at || src.ts || src.time || src.date) || Date.now();
    var d = deliveryInfo(snap, rec);
    var qtyAll = items.reduce(function (n, it) { return n + it.qty; }, 0);

    var shop = d.name || (d.code ? d.code : 'Ranch Market');
    var delivLabel = d.pickup ? ('Ambil di toko · ' + shop) : 'Dikirim ke alamat';
    var eta = d.pickup ? ('Siap diambil hari ini di ' + shop) : 'Diperkirakan tiba besok';

    host.innerHTML = '' +
      '<div class="alert ok">Terima kasih! Pesanan kamu sudah diterima.<br>' +
        'No. pesanan: <b class="ord-no">' + esc(no) + '</b></div>' +
      '<div class="alert info">' + esc(eta) + '</div>' +
      '<div class="co-card">' +
        '<h3>Detail pesanan</h3>' +
        '<table class="spec-table">' +
          '<tr><td>Nomor pesanan</td><td><b>' + esc(no) + '</b></td></tr>' +
          '<tr><td>Waktu pemesanan</td><td>' + esc(timeLabel(created)) + '</td></tr>' +
          '<tr><td>Metode pembayaran</td><td>' + esc(PAY_LABEL) + '</td></tr>' +
          '<tr><td>Metode pengiriman</td><td>' + esc(delivLabel) + '</td></tr>' +
          '<tr><td>Estimasi</td><td>' + esc(eta) + '</td></tr>' +
          '<tr><td>Total bayar</td><td><b>' + RM.fmt.rp(total) + '</b></td></tr>' +
        '</table>' +
      '</div>' +
      '<div class="co-card">' +
        '<h3>Rincian produk (' + qtyAll + ' barang)</h3>' +
        (items.length ? '<div class="co-items">' + items.map(itemHtml).join('') + '</div>'
                      : '<p>Produk tidak tercatat di perangkat ini.</p>') +
      '</div>' +
      '<div class="sum-card">' +
        '<h3>Ringkasan pembayaran</h3>' +
        '<div class="sum-row"><span>Total harga</span><span>' + RM.fmt.rp(sub) + '</span></div>' +
        '<div class="sum-row"><span>Pengiriman</span><span>' + (ship > 0 ? RM.fmt.rp(ship) : 'Gratis') + '</span></div>' +
        '<div class="sum-row total"><span>Total bayar</span><span>' + RM.fmt.rp(total) + '</span></div>' +
        actionsHtml() +
      '</div>';

    // 把本单写进本地订单列表（/account 的「我的订单」直接读它）
    saveOrder({
      order_number: no,
      created_at: created,
      currency: (src.currency || RM.config.currency),
      subtotal: sub,
      shipping: ship,
      total: total,
      items: items,
      payment: PAY_LABEL,
      mode: (d.pickup ? 'pickup' : 'ship'),
      // account.js 的订单列表把 delivery 当「展示文案」直接输出（orderDeliv()），
      // 所以这里写印尼语文案；机器可读的模式统一放 mode（与 checkout.js 口径一致）
      delivery: delivLabel,
      qty: qtyAll,
      pickup_code: d.code,
      pickup_name: d.pickup ? d.name : '',
      status: 'Diproses',
    });
  }

  /* ------------------------------------------------------------------ 启动 */

  /** 自提且门店名还没解析出来（rm_pickup 只有 code）→ 需要等一下 store.json */
  function needsNameWait(snap, rec) {
    var d = deliveryInfo(snap, rec);
    return !!d.pickup && !d.name;
  }

  var no = orderNoFromUrl();
  var snap0 = findSnapshot(no);
  var rec0 = findRecord(no);

  if ((snap0 || rec0) && !storeReady && needsNameWait(snap0, rec0)) {
    // 最多等 300ms：避免先闪一下 'PP-3573654' 这种自提点 code；
    // store.json 通常已被 RM.mount() 提前请求（同一次会话里是同一个 promise，几毫秒就回）
    var rendered = false;
    var timer = setTimeout(function () { if (!rendered) { rendered = true; render(); } }, 300);
    RM.data.store().then(function (s) {
      buildPickupMap(s);
      if (!rendered) { rendered = true; clearTimeout(timer); render(); }
    }).catch(function () {
      if (!rendered) { rendered = true; clearTimeout(timer); render(); }
    });
  } else {
    render();
    // 门店名兜底：store.json 到达后补一次渲染（只在页面已渲染出明细时才补，避免覆盖兜底态）
    RM.data.store().then(function (s) {
      buildPickupMap(s);
      var host = root();
      if (host && host.querySelector('.co-card')) render();
    }).catch(function () {});
  }
})();
