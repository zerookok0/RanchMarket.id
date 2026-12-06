/* ==========================================================================
   文件：site/assets/account.js
   用途：账号页（/account，对应 site/account.html）的全部前端逻辑。
        全部 DOM 都由本文件渲染进 account.html 的 #acct-root，不改头部页脚
        （RM.mount() 装配）、不发 PageView（RM.mount 末端统一发）。

   依赖数据 / 接口：
     · RM.auth（site/assets/app.js 06b 段）
         current()      当前登录用户（localStorage rm_user）
         setUser(user)  写回登录态
         updateLocal()  资料/地址的本地兜底更新（address 走 addresses 数组）
         orders()       本机订单历史（rm_orders，结账成功后由 checkout.js 写入）
         logoutLocal()  只清 rm_user（保留 rm_accounts）
         accounts()     本机账号表（退出时保留，不删）
     · RM.store —— 读写 rm_pickup（自提点所选门店 code）
     · RM.data.store() —— store.json 的 pickup.all（20 家门店）做下拉
     · 后端只读接口：
         POST /api/customer/update  更新资料与地址（address 对象追加进 addresses）
         POST /api/customer/logout  只清会话 cookie，账号保留

   关键行为：
     1. 未登录 → .empty 空态 + 「Masuk」/「Daftar」按钮（绝不白屏）。
     2. 已登录 → 左栏资料卡（头像圆=姓名首字母 / 姓名 / 邮箱 / 手机 / tier / points /
        Bergabung sejak <joined>）+ 右栏 4 个区块：
        ① Alamat pengiriman：列出 user.addresses（可空）+ Tambah alamat 表单
           （label/recipient/phone/addr/city/zip）→ POST /api/customer/update
           （body 里带 address 对象），失败兜底 RM.auth.updateLocal({address})，
           成功后 RM.auth.setUser(user) 并按本地口径合并 addresses，然后重渲染。
        ② Toko pilihan (Ambil di toko)：RM.data.store().pickup.all 20 家门店下拉，
           选中写入 localStorage rm_pickup（值是门店 code），并显示已选门店名。
        ③ Pesanan saya：RM.auth.orders() 列表（单号/时间/金额/件数/配送方式），
           每条可点 /order/<单号>；空则「Belum ada pesanan」。
        ④ 资料更新：姓名 / 手机（POST /api/customer/update + 本地兜底）。
     3. 退出登录：POST /api/customer/logout（失败兜底 RM.auth.logoutLocal()），
        清 rm_user（保留 rm_accounts）→ 跳 /login。

   契约相关：
     · PAGE-SPEC.md 第 0 节（中文标头注释 / 只用 base.css 已有类名 + 页面内最小补丁）
     · PAGE-SPEC.md 第 1 节（页面骨架 + 页面 JS 第一行 RM.mount()）
     · functions/api/customer/[[action]].js（update 分支：patch.address 追加进 addresses、
       最多保留 8 条住址；logout 分支只清 cookie）
     · 方案 §7 会员口径（账号页 = 资料 / 地址 / 自提点 / 订单史 / 退出）
   ========================================================================== */

RM.mount();

(function () {
  'use strict';

  /* ---------------------------------------------------------------------
     0. 常量 / 工具
     --------------------------------------------------------------------- */
  var ACC_KEY = 'rm_accounts';     // ⚠ 与 app.js 一致：退出登录只清 rm_user，保留这个
  var USER_KEY = 'rm_user';        // ⚠ 与 app.js 一致
  var PICKUP_KEY = 'rm_pickup';    // 自提点所选门店 code

  var root = RM.$('.acct-root-box');
  if (!root) return;

  function esc(s) { return RM.fmt.esc(s); }
  function get(k, def) { try { return RM.store.get(k, def); } catch (e) { return def; } }
  function set(k, v) { try { RM.store.set(k, v); } catch (e) {} }

  function user() {
    try { return RM.auth.current(); } catch (e) { return null; }
  }

  function postJson(path, payload) {
    return fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload || {}),
    }).then(function (r) {
      if (!r.ok) return { server: false, error: 'HTTP ' + r.status };
      return r.text().then(function (t) {
        try { return { server: true, data: JSON.parse(t) }; }
        catch (e) { return { server: false, error: 'bad json' }; }
      });
    }).catch(function (e) { return { server: false, error: (e && e.message) || 'network' }; });
  }

  /** 提示条（放在区块卡片内部，避免整页重渲染时提示被冲掉） */
  function say(boxId, kind, msg) {
    var box = RM.$(boxId);
    if (!box) return;
    box.innerHTML = msg ? '<div class="alert ' + kind + '" style="margin:0 0 12px">' + esc(msg) + '</div>' : '';
  }

  function fmtWhen(ts) {
    if (!ts) return '';
    // rm_orders 里的 created_at 可能是毫秒时间戳，也可能是 ISO 串
    if (typeof ts === 'number' || /^\d{10,}$/.test(String(ts))) {
      var n = Number(ts);
      if (n < 1e12) n *= 1000;
      return RM.fmt.date(n);
    }
    var d = new Date(String(ts));
    return isNaN(d.getTime()) ? String(ts) : RM.fmt.date(d.getTime());
  }

  /* ---------------------------------------------------------------------
     1. 未登录：.empty 空态 + Masuk / Daftar
        （注意：DOM 由本文件渲染，空态出现即说明「未登录」这一状态已被正确识别）
     --------------------------------------------------------------------- */
  function renderEmpty() {
    root.innerHTML = '' +
      '<div class="empty">' +
        '<div class="ico">' + RM.ui.icon.user + '</div>' +
        '<h2 style="font-size:18px;margin-bottom:6px">Kamu belum masuk</h2>' +
        '<p style="margin-bottom:16px">Masuk untuk melihat pesanan, alamat pengiriman, dan poin keanggotaanmu.</p>' +
        '<div style="display:grid;grid-auto-flow:column;gap:10px;justify-content:center">' +
          '<a class="btn" href="/login">Masuk</a>' +
          '<a class="btn ghost" href="/register">Daftar</a>' +
        '</div>' +
      '</div>';
  }

  /* ---------------------------------------------------------------------
     2. 资料卡（头像圆 = 姓名首字母）
     --------------------------------------------------------------------- */
  function initials(u) {
    var src = String((u && (u.name || u.email)) || 'R').trim();
    var parts = src.split(/[\s._-]+/).filter(Boolean);
    var s = parts.length >= 2 ? (parts[0].charAt(0) + parts[1].charAt(0)) : src.slice(0, 2);
    return s.toUpperCase();
  }

  function profileCard(u) {
    var points = Number(u.points) || 0;
    return '' +
      '<aside class="acct-card acct-profile">' +
        '<div class="acct-avatar" aria-hidden="true">' + esc(initials(u)) + '</div>' +
        '<div class="nm">' + esc(u.name || 'Member Ranch Market') + '</div>' +
        '<div class="em">' + esc(u.email || '') + '</div>' +
        '<div class="acct-meta">' +
          '<div class="r"><span>Nomor HP</span><b>' + esc(u.phone || '—') + '</b></div>' +
          '<div class="r"><span>Level</span><b>' + esc(u.tier || 'Member baru') + '</b></div>' +
          '<div class="r"><span>Poin</span><b>' + esc(RM.fmt.num(points)) + '</b></div>' +
          '<div class="r"><span>Bergabung sejak</span><b>' + esc(u.joined || '—') + '</b></div>' +
        '</div>' +
        '<div class="acct-acts auth-acts" style="margin-top:14px">' +
          '<a class="btn ghost" href="/produk" style="flex:1">Belanja lagi</a>' +
          '<button class="btn soft" type="button" id="acct-logout">Keluar</button>' +
        '</div>' +
      '</aside>';
  }

  /* ---------------------------------------------------------------------
     3. 区块骨架（4 个区块 + 各自的提示位，一次渲染，局部刷新）
     --------------------------------------------------------------------- */
  function pageHtml(u) {
    return '' +
      '<div class="acct">' +
        profileCard(u) +
        '<div class="acct-main">' +
          '<section class="acct-card">' +
            '<h3>Alamat pengiriman</h3>' +
            '<div id="addr-msg"></div>' +
            '<div id="addr-list"></div>' +
            '<details style="margin-top:12px">' +
              '<summary style="cursor:pointer;font-size:13px;font-weight:700;color:var(--blue)">Tambah alamat</summary>' +
              '<form id="addr-form" novalidate style="margin-top:12px">' +
                '<div class="field">' +
                  '<label for="ad-label">Label</label>' +
                  '<input id="ad-label" name="label" type="text" placeholder="Rumah / Kantor">' +
                  '<div class="err" id="e-label"></div>' +
                '</div>' +
                '<div class="field-row">' +
                  '<div class="field">' +
                    '<label for="ad-recipient">Nama penerima</label>' +
                    '<input id="ad-recipient" name="recipient" type="text" autocomplete="name" placeholder="Nama lengkap">' +
                    '<div class="err" id="e-recipient"></div>' +
                  '</div>' +
                  '<div class="field">' +
                    '<label for="ad-phone">Nomor HP</label>' +
                    '<input id="ad-phone" name="phone" type="tel" inputmode="tel" placeholder="08xxxxxxxxxx">' +
                    '<div class="err" id="e-phone"></div>' +
                  '</div>' +
                '</div>' +
                '<div class="field">' +
                  '<label for="ad-addr">Alamat lengkap</label>' +
                  '<textarea id="ad-addr" name="addr" placeholder="Jalan, nomor rumah, RT/RW, patokan"></textarea>' +
                  '<div class="err" id="e-addr"></div>' +
                '</div>' +
                '<div class="field-row">' +
                  '<div class="field">' +
                    '<label for="ad-city">Kota</label>' +
                    '<input id="ad-city" name="city" type="text" placeholder="Kota Jakarta Pusat">' +
                    '<div class="err" id="e-city"></div>' +
                  '</div>' +
                  '<div class="field">' +
                    '<label for="ad-zip">Kode pos</label>' +
                    '<input id="ad-zip" name="zip" type="text" inputmode="numeric" placeholder="10110">' +
                    '<div class="err" id="e-zip"></div>' +
                  '</div>' +
                '</div>' +
                '<button class="btn sm" type="submit" id="ad-submit">Simpan alamat</button>' +
              '</form>' +
            '</details>' +
          '</section>' +

          '<section class="acct-card">' +
            '<h3>Toko pilihan (Ambil di toko)</h3>' +
            '<div id="pickup-msg"></div>' +
            '<div class="field" style="margin-bottom:10px">' +
              '<label for="pickup-select">Pilih gerai Ranch Market</label>' +
              '<select id="pickup-select"><option value="">Memuat 20 gerai…</option></select>' +
            '</div>' +
            '<div id="pickup-info"><p class="sub" style="margin:0">Toko pilihan dipakai untuk pengambilan pesanan (Click &amp; Collect).</p></div>' +
          '</section>' +

          '<section class="acct-card">' +
            '<h3>Pesanan saya</h3>' +
            '<div id="order-list"></div>' +
          '</section>' +

          '<section class="acct-card">' +
            '<h3>Perbarui data akun</h3>' +
            '<div id="prof-msg"></div>' +
            '<form id="prof-form" novalidate>' +
              '<div class="field-row">' +
                '<div class="field">' +
                  '<label for="pr-name">Nama lengkap</label>' +
                  '<input id="pr-name" name="name" type="text" autocomplete="name" value="' + esc(u.name || '') + '">' +
                  '<div class="err" id="e-pname"></div>' +
                '</div>' +
                '<div class="field">' +
                  '<label for="pr-phone">Nomor HP</label>' +
                  '<input id="pr-phone" name="phone" type="tel" inputmode="tel" value="' + esc(u.phone || '') + '" placeholder="08xxxxxxxxxx">' +
                  '<div class="err" id="e-pphone"></div>' +
                '</div>' +
              '</div>' +
              '<div class="field" style="margin-bottom:8px"><label for="pr-email">Email</label>' +
                '<input id="pr-email" type="email" value="' + esc(u.email || '') + '" disabled>' +
                '<div class="hint">Email adalah identitas akun dan tidak bisa diubah.</div>' +
              '</div>' +
              '<button class="btn sm" type="submit" id="pr-submit">Simpan perubahan</button>' +
            '</form>' +
          '</section>' +
        '</div>' +
      '</div>';
  }

  /* ---------------------------------------------------------------------
     4. 区块①地址：渲染 + 添加（API 优先 + 本地兜底 + 双写本机）
     --------------------------------------------------------------------- */
  function renderAddresses() {
    var host = RM.$('#addr-list');
    var u = user();
    if (!host || !u) return;
    var list = Array.isArray(u.addresses) ? u.addresses : [];
    if (!list.length) {
      host.innerHTML = '<div class="empty" style="padding:24px 12px">' +
        '<p style="margin:0">Belum ada alamat pengiriman. Tambahkan alamat supaya pesanan bisa dikirim.</p></div>';
      return;
    }
    host.innerHTML = list.map(function (a, i) {
      var parts = [a.addr, a.city, a.zip].filter(Boolean).join(', ');
      return '<div class="acct-row">' +
        '<div class="top"><b>' + esc(a.label || 'Alamat ' + (i + 1)) + '</b>' + esc(a.recipient || '') + '</div>' +
        '<div class="sub"><span>' + esc(parts) + '</span>' +
          (a.phone ? '<span>' + esc(a.phone) + '</span>' : '') + '</div>' +
        '</div>';
    }).join('');
  }

  function onAddrSubmit(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var u = user();
    if (!u) return;
    ['label', 'recipient', 'phone', 'addr', 'city', 'zip'].forEach(function (k) { var b = RM.$('#e-' + k); if (b) b.textContent = ''; });
    say('#addr-msg', '', '');

    function v(id) { var el = RM.$(id); return String((el && el.value) || '').trim(); }
    var address = {
      label: v('#ad-label'), recipient: v('#ad-recipient'),
      phone: v('#ad-phone').replace(/[^\d+]/g, ''),
      addr: v('#ad-addr'), city: v('#ad-city'), zip: v('#ad-zip'),
    };

    var bad = false;
    if (!address.label) { var b1 = RM.$('#e-label'); if (b1) b1.textContent = 'Label wajib diisi (mis. Rumah).'; bad = true; }
    if (address.recipient.length < 2) { var b2 = RM.$('#e-recipient'); if (b2) b2.textContent = 'Nama penerima wajib diisi.'; bad = true; }
    if (!/^(\+?62|0)\d{8,14}$/.test(address.phone)) { var b3 = RM.$('#e-phone'); if (b3) b3.textContent = 'Nomor HP harus 9–15 digit (08xx / +62).'; bad = true; }
    if (!address.addr) { var b4 = RM.$('#e-addr'); if (b4) b4.textContent = 'Alamat lengkap wajib diisi.'; bad = true; }
    if (!address.city) { var b5 = RM.$('#e-city'); if (b5) b5.textContent = 'Kota wajib diisi.'; bad = true; }
    if (address.zip && !/^\d{4,6}$/.test(address.zip)) { var b6 = RM.$('#e-zip'); if (b6) b6.textContent = 'Kode pos 4–6 digit angka.'; bad = true; }
    if (bad) return;

    var btn = RM.$('#ad-submit');
    if (btn) { btn.setAttribute('aria-busy', 'true'); btn.disabled = true; }

    // 1) 本地先合并（与 RM.auth.updateLocal 的口径一致：addresses 追加、最多保留 8 条）
    function mergeLocal(serverUser) {
      var base = serverUser || u;
      var prev = Array.isArray(base.addresses) ? base.addresses.slice(0, 7) : [];
      var merged = Object.assign({}, base, { addresses: prev.concat([address]) });
      try { RM.auth.setUser(merged); } catch (e) {}
      // 账号表（rm_accounts）里同一邮箱的条目同步一份，避免下次登录读到旧数据
      try {
        var list = RM.auth.accounts() || [];
        if (Array.isArray(list)) {
          RM.store.set(ACC_KEY, list.map(function (a) {
            return (a && a.email === merged.email) ? Object.assign({}, a, { addresses: merged.addresses }) : a;
          }));
        }
      } catch (e) {}
      return merged;
    }

    postJson('/api/customer/update', { address: address }).then(function (r) {
      if (btn) { btn.setAttribute('aria-busy', 'false'); btn.disabled = false; }

      if (r.server && r.data && r.data.ok && r.data.user) {
        // 后端可用：带回的服务端用户为准，再用本地口径补一次 addresses（后端 update 返回的
        // merged.addresses 已包含新地址，这里直接沿用），最后落到本机供本页与头部读取
        var merged = Object.assign({}, u, r.data.user, {
          addresses: (Array.isArray(r.data.user.addresses) && r.data.user.addresses.length)
            ? r.data.user.addresses : (Array.isArray(u.addresses) ? u.addresses.slice(0, 7) : []).concat([address]),
        });
        try { RM.auth.setUser(merged); } catch (e) {}
        renderAddresses();
      } else if (r.server && r.data && r.data.ok === false && r.data.error === 'Belum masuk.') {
        // 后端进程里没有会话，但本机是登录态 → 走本地兜底
        try { RM.auth.updateLocal({ address: address }); } catch (e) {}
        mergeLocal(null);
        renderAddresses();
      } else if (r.server && r.data && r.data.ok === false && r.data.error) {
        say('#addr-msg', 'err', r.data.error);
        return;
      } else {
        // 纯静态预览 / 404 / 网络异常 → 本地兜底
        try { RM.auth.updateLocal({ address: address }); } catch (e) {}
        mergeLocal(null);
        renderAddresses();
      }

      say('#addr-msg', 'ok', 'Alamat berhasil disimpan.');
      var form = RM.$('#addr-form');
      if (form) {
        ['#ad-label', '#ad-recipient', '#ad-phone', '#ad-addr', '#ad-city', '#ad-zip'].forEach(function (id) {
          var el = RM.$(id); if (el) el.value = '';
        });
      }
    });
  }

  /* ---------------------------------------------------------------------
     5. 区块②自提点：store.json 的 pickup.all（20 家）下拉 + rm_pickup 记忆
     --------------------------------------------------------------------- */
  function renderPickup() {
    var sel = RM.$('#pickup-select');
    var info = RM.$('#pickup-info');
    if (!sel) return;

    RM.data.store().then(function (s) {
      var all = (s && s.pickup && Array.isArray(s.pickup.all)) ? s.pickup.all : [];
      var def = (s && s.pickup && s.pickup.selected) || null;
      if (!all.length) {
        sel.innerHTML = '<option value="">Daftar gerai tidak tersedia</option>';
        if (info) info.innerHTML = '<p class="sub" style="margin:0">Daftar gerai sedang tidak bisa dimuat. Coba muat ulang halaman.</p>';
        return;
      }
      sel.innerHTML = all.map(function (p) {
        return '<option value="' + esc(p.code) + '">' + esc(p.name) + (p.city ? ' — ' + esc(p.city) : '') + '</option>';
      }).join('');
      // 默认选中：本机记忆（rm_pickup）→ 店铺默认自提点 → 第一家
      var saved = String(get(PICKUP_KEY, '') || '');
      var pick = saved || (def && def.code) || all[0].code;
      sel.value = pick;
      showPickup(all, pick, def);

      sel.addEventListener('change', function () {
        var code = String(sel.value || '');
        set(PICKUP_KEY, code);                     // 值 = 门店 code
        showPickup(all, code, def);
        say('#pickup-msg', 'ok', 'Toko pilihan disimpan: ' + nameOf(all, code));
      });
    }).catch(function () {
      sel.innerHTML = '<option value="">Daftar gerai tidak tersedia</option>';
      if (info) info.innerHTML = '<p class="sub" style="margin:0">Daftar gerai sedang tidak bisa dimuat (data toko tidak tersedia). Pilihanmu tetap tersimpan di perangkat ini.</p>';
    });
  }

  function nameOf(all, code) {
    for (var i = 0; i < all.length; i++) if (all[i].code === code) return all[i].name || code;
    return code || '—';
  }

  function showPickup(all, code, def) {
    var info = RM.$('#pickup-info');
    if (!info) return;
    var hit = null;
    for (var i = 0; i < all.length; i++) if (all[i].code === code) hit = all[i];
    var isDefault = !!(def && hit && hit.code === def.code);
    if (!hit) {
      info.innerHTML = '<p class="sub" style="margin:0">Toko pilihan belum dipilih. Pilih gerai di atas untuk Click &amp; Collect.</p>';
      return;
    }
    info.innerHTML = '' +
      '<div class="alert info" style="margin:0">Toko pilihan: <b>' + esc(hit.name || hit.code) + '</b>' +
        (isDefault ? ' <span style="color:var(--muted)">(toko utama)</span>' : '') + '</div>' +
      '<div class="acct-row" style="margin-top:0">' +
        '<div class="top"><b>' + esc(hit.code) + '</b>' + esc(hit.city || '') + '</div>' +
        '<div class="sub"><span>' + esc(hit.address || '') + '</span></div>' +
        '<div class="sub"><span>Jam buka ' + esc((hit.open || '09.00') + '–' + (hit.close || '22.00')) +
          '</span><span>Gratis ambil di toko</span></div>' +
      '</div>';
  }

  /* ---------------------------------------------------------------------
     6. 区块③订单：RM.auth.orders()
     --------------------------------------------------------------------- */
  function orderTotal(o) {
    if (o.total != null) return Number(o.total) || 0;
    if (typeof o.subtotal === 'number') return o.subtotal;
    var items = Array.isArray(o.items) ? o.items : [];
    return items.reduce(function (n, i) { return n + (Number(i.price) || 0) * (Number(i.qty) || 1); }, 0);
  }
  function orderQty(o) {
    if (o.qty != null) return Number(o.qty) || 0;
    var items = Array.isArray(o.items) ? o.items : [];
    return items.reduce(function (n, i) { return n + (Number(i.qty) || 1); }, 0);
  }
  function orderDeliv(o) {
    return String(o.delivery || o.delivery_method || o.shipping || o.method || 'Dikirim (Gratis ongkir)');
  }

  function renderOrders() {
    var host = RM.$('#order-list');
    if (!host) return;
    var list = [];
    try { list = RM.auth.orders() || []; } catch (e) { list = []; }
    if (!Array.isArray(list) || !list.length) {
      host.innerHTML = '<div class="empty" style="padding:24px 12px">' +
        '<p style="margin:0 0 10px">Belum ada pesanan</p>' +
        '<a class="btn sm ghost" href="/produk">Mulai belanja</a></div>';
      return;
    }
    host.innerHTML = list.map(function (o) {
      var no = String(o.order_number || o.orderNumber || o.id || '');
      return '<a class="acct-row" href="/order/' + encodeURIComponent(no) + '" style="display:block;color:inherit">' +
        '<div class="top"><span class="no">#' + esc(no) + '</span>' +
          '<span class="when">' + esc(fmtWhen(o.created_at || o.createdAt || o.date)) + '</span></div>' +
        '<div class="sub"><span>' + esc(RM.fmt.rp(orderTotal(o))) + '</span>' +
          '<span>' + esc(String(orderQty(o))) + ' barang</span>' +
          '<span>' + esc(orderDeliv(o)) + '</span></div>' +
        '</a>';
    }).join('');
  }

  /* ---------------------------------------------------------------------
     7. 区块④资料更新：姓名 / 手机（API 优先 + 本地兜底 + 双写本机）
     --------------------------------------------------------------------- */
  function onProfileSubmit(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    var u = user();
    if (!u) return;
    var eN = RM.$('#e-pname'), eP = RM.$('#e-pphone');
    if (eN) eN.textContent = '';
    if (eP) eP.textContent = '';
    say('#prof-msg', '', '');

    var name = String((RM.$('#pr-name') || {}).value || '').trim();
    var phone = String((RM.$('#pr-phone') || {}).value || '').replace(/[^\d+]/g, '');
    var phoneEl = RM.$('#pr-phone');
    if (phoneEl && phoneEl.value !== phone) phoneEl.value = phone;

    var bad = false;
    if (name.length < 2) { if (eN) eN.textContent = 'Nama lengkap wajib diisi (minimal 2 karakter).'; bad = true; }
    if (phone && !/^(\+?62|0)\d{8,14}$/.test(phone)) { if (eP) eP.textContent = 'Nomor HP harus 9–15 digit (08xx / +62).'; bad = true; }
    if (bad) return;

    var btn = RM.$('#pr-submit');
    if (btn) { btn.setAttribute('aria-busy', 'true'); btn.disabled = true; }
    var patch = { name: name, phone: phone };

    function persist(serverUser) {
      var merged = Object.assign({}, serverUser || u, patch);
      try { RM.auth.setUser(merged); } catch (e) {}
      try {
        var list = RM.auth.accounts() || [];
        if (Array.isArray(list)) {
          RM.store.set(ACC_KEY, list.map(function (a) {
            return (a && a.email === merged.email) ? Object.assign({}, a, patch) : a;
          }));
        }
      } catch (e) {}
      return merged;
    }

    postJson('/api/customer/update', patch).then(function (r) {
      if (btn) { btn.setAttribute('aria-busy', 'false'); btn.disabled = false; }
      var merged = null;

      if (r.server && r.data && r.data.ok && r.data.user) {
        merged = persist(r.data.user);
      } else if (r.server && r.data && r.data.ok === false && r.data.error && r.data.error !== 'Belum masuk.') {
        say('#prof-msg', 'err', r.data.error);
        return;
      } else {
        // 后端无会话 / 纯静态预览 → 本地兜底
        try { RM.auth.updateLocal(patch); } catch (e) {}
        merged = persist(null);
      }

      // 资料卡与资料表单都要跟着更新
      var aside = RM.$('.acct-profile');
      if (aside && merged) {
        var tmp = document.createElement('div');
        tmp.innerHTML = profileCard(merged);
        aside.parentNode.replaceChild(tmp.firstChild, aside);
        var lo = RM.$('#acct-logout');
        if (lo) lo.addEventListener('click', function () { doLogout(lo); });
      }
      say('#prof-msg', 'ok', 'Data akun berhasil diperbarui.');
    });
  }

  /* ---------------------------------------------------------------------
     8. 退出登录：POST /api/customer/logout（失败兜底 logoutLocal）
        清 rm_user、**保留 rm_accounts**，然后跳 /login
     --------------------------------------------------------------------- */
  function doLogout(btn) {
    if (btn) { btn.setAttribute('aria-busy', 'true'); btn.disabled = true; }
    postJson('/api/customer/logout', {}).then(function (r) {
      if (!r.server) {
        try { RM.auth.logoutLocal(); } catch (e) {}
      } else {
        // 后端清了 cookie，本机 key 也要清（rm_accounts 保留，方便登录页联想）
        try { RM.store.del(USER_KEY); } catch (e) {}
      }
      try { location.href = '/login'; } catch (e) {}
    });
  }

  /* ---------------------------------------------------------------------
     9. 入口：渲染 + 事件绑定
     --------------------------------------------------------------------- */
  function boot() {
    var u = user();
    if (!u || !u.email) { renderEmpty(); return; }

    root.innerHTML = pageHtml(u);

    // 资料卡里的退出按钮
    var lo = RM.$('#acct-logout');
    if (lo) lo.addEventListener('click', function () { doLogout(lo); });

    // 各区块（各自 try/catch 包住，任何一块失败都不影响其它块）
    try { renderAddresses(); } catch (e) {}
    try { renderPickup(); } catch (e) {}
    try { renderOrders(); } catch (e) {}

    var af = RM.$('#addr-form');
    if (af) af.addEventListener('submit', onAddrSubmit);
    var pf = RM.$('#prof-form');
    if (pf) pf.addEventListener('submit', onProfileSubmit);
  }

  try {
    boot();
  } catch (e) {
    // 兜底：渲染阶段出错也给可读页面，不留白屏
    root.innerHTML = '<div class="empty"><p>Halaman akun gagal dimuat. Coba muat ulang halaman.</p></div>';
  }
})();
