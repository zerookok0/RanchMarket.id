/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 首页（源站店铺页 Seller 版式 1:1 复刻）
 * 文件：site/assets/home.js
 *
 * 渲染顺序（与源站 officialstore layout 的 components[] 完全同序）：
 *   ① 店铺卡：头像 96px / 店名 / 粉丝数 / 营业时间 / 自提点行 / 4 项服务指标 / Chat + 关注
 *   ② Voucher 条：25 张真实券（横滑，点「Lihat semua」去 /voucher）
 *   ③ 店铺 tab 条：Seller（本页）/ Promo / Produk / Katalog + 店铺内搜索框（带 q 跳 /search）
 *   ④ home.json 的 14 个区块：
 *        BANNERS        → 一组 2 张时做轮播（自动播放 5s / 箭头 / 圆点 / 触摸滑动），1 张时静置
 *        PRODUCT_SET    → 横滑商品行（Produk terlaris 28 件 / Hadiah gratis 10 件）
 *        FEATURED_CATALOG → 36 个店铺 Katalog 磁片墙（封面图 + 真实计数）
 *        CUSTOM_CATALOG → 六组活动集合（USDA FAIR / Thanks Giving / The Gift Of Christmas /
 *                         Homecare Fair / A New Breeze of Ranch / Promo Special Christmas）
 *   ⑤「How to shop at Ranch Market」六步条已静态写在 index.html 里
 *
 * 数据来源：/data/store.json（店铺+券）、/data/catalogs.json（36 Katalog）、
 *           /data/home.json（版式区块）、/data/index.json.gz（商品行，按 id 取）
 * 口径：价格/折扣/评分/已售全部取源站真实值，不自己加价、不改折扣（有折扣如实显示 -N%）。
 * 像素：PageView 由 RM.mount() 打；点击商品进详情页后由 product.js 打 ViewContent。
 * ======================================================================= */
(function () {
  'use strict';
  RM.mount();

  var esc = RM.fmt.esc;

  /* ---------------------------------------------------------------------
     ① 券条 + ② tab 条
     （★ 已去掉源站店铺页的「店铺卡」：头像/粉丝/营业时间/Toko Resmi/自提点行/Chat·关注/4 项服务指标
       —— 那是 blibli「店中店」的头部版式，本方案是 Ranch Market 官网，首页不需要它。
       门店自提点信息仍在商品页「Ambil di toko」、结账页与 /store 页呈现。）
     ------------------------------------------------------------------- */
  function renderStore(store) {
    var vs = RM.$('#voucher-sec');
    if (vs && store && (store.vouchers || []).length) {
      vs.innerHTML =
        '<div class="vh"><h2>Voucher</h2><a href="/voucher">Lihat semua</a></div>' +
        '<div class="voucher-row">' + store.vouchers.map(function (v) {
          return '<div class="vcard">' +
            (v.logoUrl
              ? '<img class="vlogo" src="' + esc(v.logoUrl) + '" alt="" loading="lazy" onerror="RM.img.onError(this)">'
              : '<span class="vlogo" style="display:grid;place-items:center;background:var(--blue-soft);border-radius:8px;color:var(--blue)">' +
                '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9V7a1 1 0 0 1 1-1h16a1 1 0 0 1 1 1v2a2.5 2.5 0 0 0 0 6v2a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-2a2.5 2.5 0 0 0 0-6z"/><path d="M12 6v12" stroke-dasharray="2 2"/></svg>' +
              '</span>') +
            '<div class="vtxt"><b>' + esc(v.title) + '</b><small>' + esc(v.subtitle) + ' · <span class="info">Info</span></small></div>' +
            '<span class="stamp">1x</span>' +
            '<button class="copy" type="button" data-copy="' + esc(v.code || v.title) + '">Salin</button>' +
            '</div>';
        }).join('') + '</div>';
      // Salin：真复制券码（clipboard 不可用时兜底 execCommand，再不行就把码显示出来）
      vs.addEventListener('click', function (e) {
        var b = e.target.closest('[data-copy]');
        if (!b) return;
        var code = b.getAttribute('data-copy');
        function done() { b.textContent = 'Tersalin'; RM.toast('Voucher disalin: ' + code); setTimeout(function () { b.textContent = 'Salin'; }, 1800); }
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(code).then(done).catch(function () { RM.toast('Kode voucher: ' + code); });
        } else { RM.toast('Kode voucher: ' + code); }
      });
    }

    var tb = RM.$('#store-tabs');
    if (tb) {
      var tab = (new URLSearchParams(location.search)).get('tab') || 'seller';
      var items = [
        { k: 'seller', t: 'Toko', href: '/' },
        { k: 'promo', t: 'Promo', href: '/produk' },
        { k: 'produk', t: 'Produk', href: '/produk' },
        { k: 'katalog', t: 'Katalog', href: '/katalog' },
      ];
      tb.innerHTML = items.map(function (i) {
        return '<a class="tb ' + (i.k === tab ? 'on' : '') + '" href="' + i.href + '">' + i.t + '</a>';
      }).join('') +
        '<span class="tsearch"><input id="store-q" type="search" placeholder="Cari di Ranch Market" aria-label="Cari di toko">' +
        '<span class="ic">' + RM.ui.icon.search + '</span></span>';
      var sq = RM.$('#store-q');
      if (sq) {
        sq.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') location.href = '/search?q=' + encodeURIComponent(sq.value.trim());
        });
      }
    }
  }

  /* ---------------------------------------------------------------------
     ④ 首页版式区块
     ------------------------------------------------------------------- */
  /** 商品集合区块（横滑行 + Lihat semua + 左右箭头） */
  function productSet(block, rows) {
    var cards = rows.map(function (r) { return RM.ui.pcard(r); }).join('');
    return '<section class="section pset" id="pset-' + esc(block.name || '') + '">' +
      '<div class="section-head"><h2>' + esc(block.name || 'Produk') + '</h2>' +
        '<a class="more" href="' + esc(block.more || '/produk') + '">Lihat semua</a></div>' +
      '<div class="row">' + cards + '</div>' +
      '<button class="row-arrow in-panel" data-dir="prev" aria-label="Sebelumnya">‹</button>' +
      '<button class="row-arrow" data-dir="next" aria-label="Berikutnya">›</button>' +
      '</section>';
  }

  /** Katalog 磁片墙（36 个店铺 Katalog：封面图 + 名称 + 真实计数）
   *  图片按原生 110px 显示（不放大 → 不糊），见 base.css 15.8b */
  function catalogMosaic(catalogs) {
    if (!catalogs || !catalogs.length) return '';
    return '<section class="section"><div class="section-head"><h2>Katalog Ranch Market</h2>' +
      '<a class="more" href="/katalog">Lihat semua</a></div>' +
      '<div class="cat-mosaic">' + catalogs.map(function (c) {
        return '<a href="' + RM.url.catalog(c.name) + '">' +
          '<div class="im"><img src="' + esc(c.image) + '" alt="' + esc(c.name) + '" loading="lazy" decoding="async" onerror="RM.img.onError(this)"></div>' +
          '<div class="lb">' + esc(c.name) + '<small>' + RM.fmt.num(c.count) + ' produk</small></div></a>';
      }).join('') + '</div></section>';
  }

  /** 官方类目瓷片行（23 个一级类目，用官方 200×200 类目图；没有官方图的用首字母圆牌兜底）
   *  这就是源站店铺页「Kategori」菜单在首页的展示形态 —— 点进去是 `/c?c=<L1 值>`。 */
  function categoryTiles(cats) {
    var roots = (cats && cats.roots) || [];
    if (!roots.length) return '';
    return '<section class="section" id="sec-kategori"><div class="section-head">' +
      '<h2>Kategori</h2><a class="more" href="/produk">Semua produk</a></div>' +
      '<div class="cat-tiles-official">' + roots.map(function (r) {
        return '<a href="' + RM.url.category(r.value) + '">' +
          '<span class="ci">' + (r.image
            ? '<img src="' + esc(r.image) + '" alt="' + esc(r.label) + '" loading="lazy" decoding="async" onerror="RM.img.onError(this)">'
            : '<span class="ph">' + esc((r.label || '?').slice(0, 1).toUpperCase()) + '</span>') + '</span>' +
          '<span class="cl">' + esc(r.label) + '</span>' +
          '<span class="cn">' + RM.fmt.num(r.count) + ' produk</span></a>';
      }).join('') + '</div></section>';
  }

  /** 热销专区（Hot Deal · 6 折，10 件运营指定商品，价格与索引同源）
   *  位置：插在首页 hero（第一组 banner 轮播）**之后**，其余源站区块顺序不动。 */
  function renderHotZone(host) {
    RM.data.hot().then(function (h) {
      if (!h || !(h.items || []).length) return;
      var zone = document.createElement('section');
      zone.className = 'section hot-zone';
      zone.id = 'sec-hot';
      zone.innerHTML =
        '<div class="hz-head">' +
          '<span class="hz-title">' + esc(h.title || 'Hot Deal') + '</span>' +
          '<span class="hz-badge">Diskon ' + (h.badgePct || 40) + '%</span>' +
          '<span class="hz-sub">' + esc(h.subtitle || '') + '</span>' +
          '<a class="hz-more" href="/produk">Lihat semua</a>' +
        '</div>' +
        '<div class="hot-grid">' + h.items.map(function (it) { return RM.ui.hotCard(it); }).join('') + '</div>' +
        '<div class="hz-note">' + esc(h.note || '') + '</div>';
      var firstBlock = host.querySelector('.layout-block');
      if (firstBlock && firstBlock.nextSibling) host.insertBefore(zone, firstBlock.nextSibling);
      else if (firstBlock) host.appendChild(zone);
      else host.prepend(zone);
    }).catch(function (e) { console.warn('[home] hot.json 加载失败：' + e.message); });
  }

  /** 渲染一个版式区块（返回 HTML 或空串） */
  function renderBlock(block, ctx) {
    if (block.type === 'BANNERS') {
      var banners = block.banners || [];
      if (!banners.length) return '';
      var ratio = block.ratio === '2:1' ? 'r21' : 'r41';
      if (banners.length === 1) {
        return '<div class="layout-block"><a class="banner-carousel ' + ratio + '" href="' + esc(banners[0].href) + '">' +
          '<div class="track"><span class="slide"><img src="' + esc(banners[0].img) + '" alt="Promo Ranch Market" fetchpriority="high" onerror="RM.img.onError(this)"></span></div>' +
          '</a></div>';
      }
      return '<div class="layout-block"><div class="banner-carousel ' + ratio + '">' +
        '<div class="track">' + banners.map(function (b) {
          return '<a class="slide" href="' + esc(b.href) + '"><img src="' + esc(b.img) + '" alt="Promo Ranch Market" loading="lazy" onerror="RM.img.onError(this)"></a>';
        }).join('') + '</div>' +
        '<div class="nav"><button data-dir="prev" aria-label="Sebelumnya">‹</button><button data-dir="next" aria-label="Berikutnya">›</button></div>' +
        '<div class="dots">' + banners.map(function (_, i) { return '<button aria-label="Slide ' + (i + 1) + '"' + (i === 0 ? ' class="on"' : '') + '></button>'; }).join('') + '</div>' +
        '</div></div>';
    }
    if (block.type === 'PRODUCT_SET' || block.type === 'CUSTOM_CATALOG') {
      var rows = ctx.byIds(block.ids || []);
      if (!rows.length) return '';
      return productSet(block, rows);
    }
    if (block.type === 'FEATURED_CATALOG') {
      // 源站的 FEATURED_CATALOG 区块 = 类目/货架展示；本站渲染成「官方类目瓷片 + 店铺 Katalog 磁片墙」两块
      return categoryTiles(ctx.cats) + catalogMosaic(ctx.catalogs);
    }
    return '';
  }

  /* ---------------------------------------------------------------------
     数据装配：store + home（并行取，失败各自兜底，绝不白屏）
     ------------------------------------------------------------------- */
  /* 店铺数据（券、自提点、店铺信息）拿不到时**静默降级**：首页已无店铺卡，券条为空即可，不需要错误提示 */
  RM.data.store().then(renderStore).catch(function (e) {
    console.warn('[home] store.json 加载失败：' + e.message);
  });

  Promise.all([RM.data.home(), RM.data.index(), RM.data.catalogs(), RM.data.categories()]).then(function (r) {
    var home = r[0] || { blocks: [] };
    var idx = r[1] || [];
    var catalogs = r[2] || [];
    var cats = r[3] || { roots: [] };
    // 索引 → id 映射（byIds 保持传入顺序）
    var map = Object.create(null);
    for (var i = 0; i < idx.length; i++) map[idx[i].id] = idx[i];
    var ctx = { catalogs: catalogs, cats: cats, byIds: function (ids) { var out = []; for (var j = 0; j < ids.length; j++) if (map[ids[j]]) out.push(map[ids[j]]); return out; } };

    var host = RM.$('#home-blocks');
    var html = (home.blocks || []).map(function (b) { return renderBlock(b, ctx); }).join('');
    host.innerHTML = html || '<div class="empty"><div class="ico">🛒</div>Belum ada konten untuk ditampilkan.</div>';
    // 轮播 + 横滑箭头装配（RM.ui 里的通用实现）
    RM.ui.mountBanner(host);
    RM.ui.mountRows(host);
    // 热销专区（插在第一组 banner 之后）
    renderHotZone(host);
  }).catch(function (e) {
    var host = RM.$('#home-blocks');
    if (host) host.innerHTML = '<div class="empty"><div class="ico">⚠️</div>Gagal memuat konten beranda: ' + esc(e.message) + '</div>';
  });
})();
