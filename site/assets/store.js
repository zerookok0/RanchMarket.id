/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 店铺信息页（/store）
 * 文件：site/assets/store.js
 *
 * 内容（全部取源站真实数据，不编造）：
 *   · 店铺卡：logo 圆标 / 店名 / Toko Resmi 徽章 / 粉丝数 / 评分 / 评价数 / 营业时间 / 所在省份
 *   · 4 项服务指标（Rating & ulasan 4.8 (55,8 rb ulasan) / Waktu balas / Paket disiapkan / Pesanan berhasil）
 *   · 25 张店铺券
 *   · **20 家 Ranch Market 实体门店**（名称/城市/地址/经纬度/营业时间）+ 「设为自提点」按钮
 *     （写入 localStorage `rm_pickup`，商品页与结账页都会读它）
 *   · 店铺条款入口（/policy?slug=…）
 * 数据来源：/data/store.json
 * 像素：PageView 由 RM.mount() 打。
 * ======================================================================= */
(function () {
  'use strict';
  RM.mount();
  var esc = RM.fmt.esc;

  var DAYS = { MONDAY: 'Senin', TUESDAY: 'Selasa', WEDNESDAY: 'Rabu', THURSDAY: 'Kamis', FRIDAY: 'Jumat', SATURDAY: 'Sabtu', SUNDAY: 'Minggu' };

  RM.data.store().then(function (s) {
    /* ★ 官网版：这里不再是 blibli「店中店」的店铺卡（头像/粉丝/评分/卖家徽章/Chat·关注/4 项服务指标全去掉），
       而是品牌自己的介绍块 —— 官方 logo + 品牌名 + 官方 slogan + 品牌介绍（取自品牌官网的描述原文）。 */
    RM.$('#store-head').innerHTML =
      '<div class="brand-hero">' +
        '<img class="bh-logo" src="/assets/logo-ranch.png" alt="Ranch Market">' +
        '<h1>Ranch Market</h1>' +
        '<p class="bh-tag">it&rsquo;s a balanced life</p>' +
        '<p class="bh-desc">Ranch Market presents high-quality products and products related to the healthy lifestyle of its customers — such as fresh products, organic products, specialty items, dairy &amp; frozen food, and household needs. Belanja online di sini, atau ambil langsung di gerai terdekat.</p>' +
        '<div class="bh-facts">' +
          '<span>' + RM.ui.icon.pin + ' ' + RM.fmt.num((s.pickup && s.pickup.count) || 20) + ' gerai di Indonesia</span>' +
          '<span>' + RM.ui.icon.check + ' Fresh · Organic · Specialty · Dairy &amp; Frozen</span>' +
          '<span>' + RM.ui.icon.check + ' Gratis ongkir · Ambil di toko (Click &amp; Collect)</span>' +
          '<span>' + RM.ui.icon.check + ' Jam buka ' + esc(s.openHour || '09.00') + '–' + esc(s.closeHour || '22.00') + ' WIB</span>' +
        '</div>' +
      '</div>';

    /* 店铺券 */
    var vhost = RM.$('#store-vouchers');
    if (vhost) {
      vhost.innerHTML = '<div class="section-head"><h2>Voucher toko</h2><a class="more" href="/voucher">Lihat semua</a></div>' +
        '<div class="voucher-row">' + (s.vouchers || []).map(function (v) {
          return '<div class="vcard">' +
            (v.logoUrl ? '<img class="vlogo" src="' + esc(v.logoUrl) + '" alt="" loading="lazy" onerror="RM.img.onError(this)">' : '') +
            '<div class="vtxt"><b>' + esc(v.title) + '</b><small>' + esc(v.subtitle) + ' · <span class="info">Info</span></small></div>' +
            '<span class="stamp">1x</span></div>';
        }).join('') + '</div>';
    }

    /* 20 家门店 + 设为自提点 */
    var all = (s.pickup && s.pickup.all) || [];
    RM.$('#pickup-count').textContent = all.length + ' toko';
    var saved = '';
    try { saved = localStorage.getItem('rm_pickup') || ''; } catch (e) {}
    var def = saved || (s.pickup.selected && s.pickup.selected.code) || '';
    RM.$('#pickup-list').innerHTML = all.map(function (pt) {
      var hours = (pt.hours || []).map(function (h) { return DAYS[h.day] + ' ' + h.open + '–' + h.close; }).join(' · ');
      return '<div class="pickup" style="margin:0" data-pt="' + esc(pt.code) + '">' +
        '<h5>' + RM.ui.icon.pin + ' ' + esc(pt.name) + (pt.code === def ? ' <span class="badge ori">Toko pilihan</span>' : '') + '</h5>' +
        '<div style="font-size:12px;color:var(--muted);margin-top:6px">' + esc(pt.city || '') + '<br>' + esc(pt.address || '') + '</div>' +
        (hours ? '<div style="font-size:11.5px;color:var(--muted-2);margin-top:6px">' + esc(hours) + '</div>' : '') +
        '<button class="btn ghost sm" type="button" style="margin-top:10px" data-set-pickup="' + esc(pt.code) + '">Ambil di toko ini</button>' +
        '</div>';
    }).join('');

    document.addEventListener('click', function (e) {
      var b = e.target.closest('[data-set-pickup]');
      if (!b) return;
      var code = b.getAttribute('data-set-pickup');
      try { localStorage.setItem('rm_pickup', code); } catch (er) {}
      var hit = all.filter(function (x) { return x.code === code; })[0];
      RM.toast('Toko pilihan: ' + ((hit && hit.name) || code));
      // 重新渲染以免多选中态混淆（同时刷新头部地址行）
      RM.mount.paintCart();
      var el = RM.$('#hdr-pickup');
      if (el && hit) el.textContent = hit.name;
    });
  }).catch(function (e) {
    RM.$('#store-head').innerHTML = '<div class="empty"><div class="ico">🏬</div>Info toko gagal dimuat: ' + esc(e.message) + '</div>';
  });
})();
