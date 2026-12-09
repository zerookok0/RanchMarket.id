/* ==========================================================================
   Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）
   文件：site/assets/product.js —— 商品详情页（PDP）逻辑

   文件用途：/p/<slug>/ps--<id>（兼容 /p/<id>、/is--<id>）商品详情页的全部渲染与交互。
   在哪个页面用到：site/product.html（该页只有 #pdp-crumb / #pdp-root / #sticky-buy 三个容器）。

   依赖数据与接口（全部来自 site/assets/app.js；本文件不修改 app.js / base.css）：
     RM.mount()                装配头部/页脚/移动底栏/加购事件委托/PageView（本文件第一行调用）
     RM.data.byId(id)          索引行（价格/划线价/折扣/评分/评价数/已售/图片/品牌/类目/Katalog/
                               tags/badges/loc）；返回 null = 商品不在索引里 → 空态
     RM.data.pd(id)            → {d 描述纯文本, s 规格 [[name,value]], r 评分分布 {count,avg,counts}}
                               （可能为 null，全部字段逐项兜底）
     RM.data.rv(id)            真实评论数组（懒加载：只在打开「Ulasan」标签时才取）
     RM.data.store()           店铺元信息（名称/评分/评价数/粉丝/Gold 徽章）+ pickup.all（20 家门店）
     RM.data.categories()      23 个 L1 + 119 个 L2（面包屑反查 label → value，拼 /c?c=<value>）
     RM.data.index()           全量索引（Rekomendasi 需要按同 L2 / 同 Katalog 挑件）
     RM.img.gallery/medium/full/onError、RM.fmt.rp/num/short/date/esc、
     RM.url.*、RM.ui.pcard/icon、RM.cart.add、RM.store（localStorage）、RM.toast、RM.pixel.viewContent

   关键行为（与《页面/模块开发规范》第 4 节 PDP 行逐条对应）：
     · 面包屑 Beranda › L1 › L2 › 商品名：L1/L2 用 row.tx 到 categories 里反查类目值，
       反查得到才做成 /c?c=<值> 链接，查不到就只链 Beranda（其余级只显示文本）。
     · 图集：RM.img.gallery(row.img) 给候选数组；主图 .gallery .main + 缩略图 .thumbs button.on 切换；
       手机端 1/N 计数 .m-count + 返回圆钮 .m-back；派生图后台预检，任何一张 404 用
       RM.img.onError 兜底并从候选图集里剔除（绝不把占位图当缩略图继续展示）。
     · 价格块：现价 RM.fmt.rp(price) / 划线 <s>RM.fmt.rp(list)</s> / 折扣 -N% / Hemat Rp<差额>
       / 评分 pill .pdp-ratingpill（星 + rating.toFixed(1) + (<rc> ulasan)）/ 已售 Terjual <short(sold)>。
     · 卖点 chip（.chip / .chip.hot）由 row.tags + row.badges 生成（Gratis ongkir / Ambil di toko /
       Best selling …），最多 6 个。
     · Highlight 区块、变体区（.opt-block + .opt）：本索引行没有多变体 SKU 数据 → 只展示真实字段
       （1 satuan / Terjual / FREE_SHIPPING / 品牌 / 发货地 / 归类）并注明
       「Produk ini dijual dalam 1 varian / satuan」；**绝不编造任何 SKU 价格**。
     · 数量步进 .qty（1–99）+ Tambah ke Keranjang（RM.cart.add(row,qty)）+ Beli Sekarang（加购后
       location.href='/cart'）。
     · Ambil di toko（.pickup）：store.pickup.all 的 20 家门店，先列 8 家 + 「Lihat semua 20 toko」展开；
       用原生 radio 做单选，选中行加 .on，写 localStorage rm_pickup，并把所选门店名同步到头部。
     · 卖家卡（.seller-card）：/assets/logo-ranch-round.png 头像 + Ranch Market +
       store.badge.imageUrl（Gold）+ store.rating + <short(reviewCount)> ulasan + Chat（只给 toast）。
     · 保障条：手机端 .m-trust（base.css 自带），桌面一行 .chip-row。
     · 4 个 tab：Detail / Spesifikasi / Ulasan / Rekomendasi（Ulasan、Rekomendasi 首次点击才加载）。
       Detail 用 pd.d 按 \n\n 分段；取不到时用索引 name/brand/cats 生成简短说明并注明来源。
       Spesifikasi 渲染 pd.s 成 .spec-table；没有则「Belum ada data spesifikasi」。
       Ulasan 先渲染 .rating-sum（pd.r 的真实 counts 才画 .bars，没有就不编造分布），再懒加载
       RM.data.rv(row.id) 的真实评论（头像/姓名/星级/RM.fmt.date/正文/评论图/ver/有用数），
       本地分页每页 5 条 + 「Tampilkan lebih banyak」；没有评论显示
       「Belum ada ulasan tertulis untuk produk ini」。
       Rekomendasi 用 RM.ui.pcard 渲染同 L2 / 同 Katalog 的真实商品卡 6–12 件。
     · 吸底购买条：桌面 .sticky-buy（滚过购买按钮才显示）、手机 .m-bar（聊天圆钮 + Beli sekarang +
       Tambah ke Bag 常驻）。.m-bar 内所有按钮都是 type="button"（本身没有默认行为），
       因此**一个 preventDefault 都不需要调**。
     · 打开页面必须打 ViewContent（RM.pixel.viewContent(row)）。

   契约相关（《建站结账页契约》v1.0 §4.2 / §7.4）：本文件不注册 Service Worker、不写全局
   iframe{display:none} 之类的全局规则、不在 document 捕获阶段对 click/pointerdown 调
   preventDefault、不给任何 iframe 加 sandbox —— 面板的验证屏是同页 srcdoc iframe，不能被干扰。
   规范相关（PAGE-SPEC 第 0 节）：只读 base.css 已有类名，缺的 7 条样式补丁写在 site/product.html
   的 <style> 里（每条都有注释说明）。
   ========================================================================== */
(function () {
  'use strict';

  /* 契约 §1：页面 JS 第一行调用 RM.mount()（自动装配头部/页脚/移动底栏/加购委托/PageView） */
  RM.mount();

  /* ---------------------------------------------------------------- 0. 常量 */
  var esc = RM.fmt.esc;
  var PH = '/assets/placeholder.svg';           // 图片兜底占位图（base.css 5 节口径）
  var PICKUP_KEY = 'rm_pickup';                 // 所选自提门店（localStorage，JSON）
  var QTY_MIN = 1, QTY_MAX = 99;                // 数量口径：源站 1–99
  var REV_PAGE = 5;                             // 评论本地分页：每页 5 条

  var elRoot = document.getElementById('pdp-root');
  var elCrumb = document.getElementById('pdp-crumb');
  var elSticky = document.getElementById('sticky-buy');

  /* 运行态。row=索引行，pd=详情桶，store=店铺元信息，catMap=类目 label→value 反查表 */
  var state = {
    row: null, pd: null, store: null, catMap: null, model: null,
    qty: 1,
    gallery: [], gi: 0,        // 候选图集（full URL）与当前下标（404 的会被剔除）
    thumbsReady: false,        // 缩略图是否已经准备好（等后台预检完派生图再渲染）
    reviews: [], reviewsLoaded: false, revShown: REV_PAGE,
    recoDone: false,
  };

  /* ------------------------------------------------------------- 1. 小工具 */
  function arr(v) { return Array.isArray(v) ? v : []; }
  function txt(v, dflt) { var s = v == null ? '' : String(v).trim(); return s || (dflt == null ? '' : dflt); }
  function clamp(n, a, b) { n = Number(n); if (!isFinite(n)) n = a; return Math.max(a, Math.min(b, n)); }
  function num(v, dflt) { var n = Number(v); return isFinite(n) ? n : (dflt || 0); }

  /* 评分星：满星 5 个（RM.ui.icon.star 是金色实心星），超出实得分数的按 30% 透明显示 */
  function starsHtml(r) {
    var full = Math.round(clamp(r, 0, 5)), out = '';
    for (var i = 1; i <= 5; i++) out += '<span' + (i > full ? ' style="opacity:.3"' : '') + '>' + RM.ui.icon.star + '</span>';
    return out;
  }

  /* 本文件自带的三个小图标（base.css 与 RM.ui.icon 里没有的）；其余一律用 RM.ui.icon */
  var SVG = {
    truck: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 7h11v9H3z"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="7" cy="18" r="1.6"/><circle cx="17" cy="18" r="1.6"/></svg>',
    shield: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3l7 3v6c0 4.2-2.9 7.6-7 9-4.1-1.4-7-4.8-7-9V6z"/></svg>',
    link: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1"/><path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1"/></svg>',
  };

  /* 源站标签 → 印尼语文案。没有映射的标签按「GRATIS_ONGKIR → Gratis ongkir」规则降级展示 */
  var TAG_LABEL = {
    FREE_SHIPPING: 'Gratis ongkir',
    GRATIS_ONGKIR: 'Gratis ongkir',
    BEST_SELLING: 'Best selling',
    CNC_AVAILABLE: 'Ambil di toko',
    CLICK_N_COLLECT: 'Ambil di toko',
    PROMO: 'Promo',
  };
  function tagLabel(t) {
    var k = String(t || '').toUpperCase();
    if (TAG_LABEL[k]) return TAG_LABEL[k];
    var s = k.toLowerCase().replace(/[_-]+/g, ' ').trim();
    return s ? s.charAt(0).toUpperCase() + s.slice(1) : '';
  }
  function hasTag(row, tag) {
    var list = arr(row && row.tags).map(function (t) { return String(t).toUpperCase(); });
    return list.indexOf(tag) >= 0;
  }

  /* ------------------------------------------------ 2. 路由：从 URL 取商品 id */
  /* 兼容规格书要求的三形态：/p/<slug>/ps--<id>、/p/<id>、/is--<id>（另兼容 ?id= 便于联调） */
  function resolveId() {
    var q = '';
    try { q = txt(new URLSearchParams(location.search).get('id'), ''); } catch (e) { q = ''; }
    if (q) return q;
    var path = '';
    try { path = decodeURIComponent(location.pathname || ''); } catch (e) { path = location.pathname || ''; }
    var segs = path.split('/').filter(Boolean);
    var last = segs.length ? segs[segs.length - 1] : '';
    // ① 源站形态：最后一段里的 ps-- / is-- 后面就是 id（例：ps--RAM-70107-25450）
    var m = last.match(/(?:ps|is)--([^/?#]+)$/i);
    if (m && m[1]) return m[1];
    // ② /p/<id>（也兼容 /product/<id>）
    if (segs.length >= 2 && (segs[0] === 'p' || segs[0] === 'product') && !/\.html?$/i.test(segs[1])) return segs[1];
    // ③ 兜底：最后一段（过滤掉 /product/index.html 这种页面文件名）
    if (last && !/\.html?$/i.test(last) && last !== 'p' && last !== 'product') return last;
    return '';
  }

  /* --------------------------------- 3. 类目反查表（面包屑 L1/L2 → /c?c=<值>） */
  function buildCatMap(cats) {
    var map = Object.create(null);
    function put(label, value) {
      var l = txt(label, '');
      if (!l || !value) return;
      map[l] = String(value);
      map[l.toLowerCase()] = String(value);   // 大小写不一致时也能查到
    }
    arr(cats && cats.roots).forEach(function (r) {
      if (!r) return;
      put(r.label, r.value);
      arr(r.children).forEach(function (c) { if (c) put(c.label, c.value); });
    });
    return map;
  }
  function catValue(label) {
    if (!state.catMap || !label) return '';
    var l = txt(label, '');
    return state.catMap[l] || state.catMap[l.toLowerCase()] || '';
  }

  /* ------------------------------------------------------- 4. 数据归一化 */
  /* 图集候选：RM.img.gallery 给的是 [full 主图, 同目录序号派生…]；派生图可能 404，运行时剔除 */
  function normCandidates(row) {
    var list = arr(RM.img.gallery(row && row.img)).filter(function (u) { return typeof u === 'string' && u.trim(); });
    return list.slice(0, 9);
  }

  /* 规格：只认 [name, value] 形式（pd.s 的口径），缺值填 — */
  function normSpecs(pd) {
    return arr(pd && pd.s).map(function (s) {
      if (!s || arr(s).length < 2) return null;
      var k = txt(s[0], ''), v = txt(s[1], '');
      if (!k) return null;
      return { k: k, v: v || '—' };
    }).filter(Boolean);
  }

  /* 评分分布：**只用真实 counts**（pd.r.counts）；拿不到就返回 null，由页面显示「暂无分布」，
     绝不按平均分估算假分布（规范第 5 节：不要编造数据） */
  function distOf(pd) {
    var r = pd && pd.r, counts = r && r.counts;
    if (!counts) return null;
    var total = 0, out = [];
    for (var s = 5; s >= 1; s--) {
      var c = Math.max(0, Math.round(num(counts[String(s)], 0)));
      total += c;
      out.push({ star: s, count: c });
    }
    if (!total) return null;
    return out.map(function (x) { x.pct = Math.round((x.count / total) * 100); return x; });
  }

  function buildModel(row, pd, store) {
    var price = Math.max(0, num(row.price, 0));
    var list = Math.max(0, num(row.list, 0));
    if (list <= price) list = 0;                                  // 没折扣时不给划线价
    var disc = Math.round(num(row.discount, 0));
    if (!disc && list > price) disc = Math.round((1 - price / list) * 100);  // 由真实价格算，不算加价
    var pdR = (pd && pd.r) || null;
    var rating = clamp(num(row.rating, 0), 0, 5);
    var avg = clamp(num(pdR && pdR.avg, 0) || rating, 0, 5);      // 大评分优先用详情桶的真实均值
    var rc = Math.max(0, Math.round(num(row.rc, 0))) || Math.max(0, Math.round(num(pdR && pdR.count, 0)));
    return {
      id: row.id, row: row, name: txt(row.name, 'Produk Ranch Market'),
      brand: txt(row.brand, ''), storeName: txt(store && store.name, 'Ranch Market'),
      price: price, list: list, disc: disc,
      rating: rating, avg: avg, rc: rc,
      sold: Math.max(0, Math.round(num(row.sold, 0))),
      dist: distOf(pd),
    };
  }

  /* --------------------------------------------------------- 5. HTML 片段 */
  /* 面包屑：Beranda › L1 › L2 › 商品名。L1/L2 能反查到类目值才做成链接，否则只显示文本 */
  function crumbHtml(m) {
    var h = '<a href="/">Beranda</a>';
    var tx = arr(m.row.tx).map(function (t) { return txt(t, ''); }).filter(Boolean);
    var levels = [];
    if (tx[0]) levels.push(tx[0]);
    if (tx[1]) levels.push(tx[1]);            // 索引口径就是 [L1, L2]，更多层级忽略
    levels.forEach(function (label) {
      var v = catValue(label);
      h += '<span class="sep">›</span>' +
        (v ? '<a href="' + RM.url.category(v) + '">' + esc(label) + '</a>' : '<span>' + esc(label) + '</span>');
    });
    var nm = m.name.length > 64 ? m.name.slice(0, 64) + '…' : m.name;
    h += '<span class="sep">›</span><span>' + esc(nm) + '</span>';
    return h;
  }

  function copyBtnHtml() {
    return '<button type="button" id="pdp-copy" aria-label="Salin tautan produk" ' +
      'style="width:26px;height:26px;border:0;border-radius:50%;background:var(--bg-soft);display:grid;place-items:center">' +
      SVG.link + '</button>';
  }

  /* 图集：主图 + 缩略图（.thumbs button.on）+ 手机 1/N 计数（.m-count）+ 返回圆钮（.m-back）。
     thumbsReady=false 时先只出主图，等后台预检剔除 404 的派生图后再由 repaintGallery 补缩略图 */
  function galleryHtml(m) {
    var g = state.gallery.length ? state.gallery : [PH];
    var i = clamp(state.gi, 0, g.length - 1);
    var main = g[i] || PH;
    var thumbs = '';
    if (state.thumbsReady && g.length > 1) {
      thumbs = '<div class="thumbs" id="pdp-thumbs">' + g.map(function (u, k) {
        return '<button type="button" class="' + (k === i ? 'on' : '') + '" data-i="' + k + '" aria-label="Gambar ' + (k + 1) + '">' +
          '<img src="' + esc(RM.img.medium(u)) + '" alt="' + esc(m.name) + ' gambar ' + (k + 1) + '" loading="lazy" decoding="async" onerror="RM.img.onError(this)">' +
          '</button>';
      }).join('') + '</div>';
    }
    return '<div class="gallery">' +
      '<button class="m-back" type="button" id="pdp-back" aria-label="Kembali">' + RM.ui.icon.back + '</button>' +
      '<div class="main">' +
        '<img id="pdp-main-img" src="' + esc(main) + '" alt="' + esc(m.name) + '" onerror="RM.img.onError(this)">' +
        '<span class="m-count" id="pdp-count">' + (i + 1) + '/' + g.length + '</span>' +
      '</div>' +
      thumbs +
      '<div class="share"><span>Bagikan</span>' + copyBtnHtml() + '</div>' +
      '</div>';
  }

  /* 价格块：现价 / 划线 <s> / -N% / Hemat Rp<差额>（金额一律 RM.fmt.rp，整数盾） */
  function priceBlockHtml(m) {
    var rp = RM.fmt.rp(m.price);                       // 'Rp10.500'
    var h = '<div class="pdp-price"><span class="cur">Rp</span>' + esc(rp.slice(2)) + '</div>';
    if (m.list > m.price) {
      h += '<div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:6px">' +
        '<s style="color:var(--muted-2);font-size:13px">' + RM.fmt.rp(m.list) + '</s>' +
        (m.disc ? '<i style="font-style:normal;background:var(--red);color:#fff;font-weight:800;font-size:11px;padding:2px 7px;border-radius:3px">-' + m.disc + '%</i>' : '') +
        '<span style="font-size:11.5px;color:var(--green);font-weight:700">Hemat ' + RM.fmt.rp(m.list - m.price) + '</span>' +
        '</div>';
    }
    return h;
  }

  /* 卖点 chip：row.tags + row.badges（促销类标签与角标走 .chip.hot），最多 6 个。
     ★ 去重口径（用户反馈「免费送货提到了 3 次」）：配送/自提类的点**只在各自的功能区出现一次**——
       · Gratis ongkir → 上方 .pdp-ship 配送行
       · Ambil di toko → 右侧「Ambil di toko」门店选择块标题
       所以这里把这两类标签过滤掉，避免同一卖点重复出现。 */
  var DELIVERY_DUP = /gratis ongkir|free shipping|gratis kirim|ambil di toko|click\s*&\s*collect/i;
  function chipsHtml(m) {
    var out = [], seen = {};
    function push(label, cls) {
      label = txt(label, '');
      if (!label || seen[label] || out.length >= 6) return;
      if (DELIVERY_DUP.test(label)) return;            // 已在配送行 / 自提块出现过，不再重复
      seen[label] = 1;
      out.push('<span class="' + (cls || 'chip') + '">' + RM.ui.icon.check + ' ' + esc(label) + '</span>');
    }
    arr(m.row.tags).forEach(function (t) {
      var k = String(t || '').toUpperCase();
      push(tagLabel(t), /BEST|PROMO|DISCOUNT|FLASH|HOT|LUCKY/.test(k) ? 'chip hot' : 'chip');
    });
    arr(m.row.badges).forEach(function (b) { push(b, 'chip hot'); });
    return out.length ? '<div class="chip-row">' + out.join('') + '</div>' : '';
  }

  /* 保障条（静态三条，**不含** Gratis ongkir / Ambil di toko —— 那两个各自由配送行与自提块承担）：
     手机端 .m-trust（base.css 只在 ≤720 显示）/ 桌面一行 .chip-row，内容完全一致，避免同一卖点两处出现 */
  var TRUST_ITEMS = [
    { icon: null, text: 'Pasti original' },
    { icon: 'check', text: 'Disediakan Ranch Market' },
    { icon: null, text: 'Klaim barang segar 24 jam' },
  ];
  function trustMobileHtml() {
    return '<div class="m-trust">' +
      '<span>' + SVG.shield + 'Pasti original</span><i>·</i>' +
      '<span>' + RM.ui.icon.check + 'Disediakan Ranch Market</span><i>·</i>' +
      '<span>↩️ Klaim barang segar 24 jam</span>' +
      '</div>';
  }
  function trustDesktopHtml() {
    return '<div class="chip-row" id="pdp-trust-desk">' +
      '<span class="chip">' + SVG.shield + ' Pasti original</span>' +
      '<span class="chip">' + RM.ui.icon.check + ' Disediakan Ranch Market</span>' +
      '<span class="chip">↩️ Klaim barang segar 24 jam</span>' +
      '</div>';
  }

  /* Highlight：全部条目都来自索引行的真实字段，最多 5 条（★ 同样不重复配送/自提卖点） */
  function highlightHtml(m) {
    var out = [], seen = {};
    function push(t) {
      var s = txt(t, '');
      if (!s || seen[s] || out.length >= 5) return;
      seen[s] = 1;
      out.push('<li>' + RM.ui.icon.check + '<span>' + esc(s) + '</span></li>');
    }
    if (m.disc && m.list > m.price) push('Hemat ' + RM.fmt.rp(m.list - m.price) + ' dari harga normal');
    if (m.sold) push('Terjual ' + RM.fmt.short(m.sold) + ' di Ranch Market');
    if (m.rating) push('Rating ' + m.rating.toFixed(1) + (m.rc ? ' dari ' + RM.fmt.short(m.rc) + ' ulasan' : ''));
    if (m.brand) push('Brand: ' + m.brand);
    if (m.row.loc) push('Dikirim dari ' + m.row.loc);
    arr(m.row.cats).slice(0, 2).forEach(function (c) { push('Masuk katalog ' + c); });
    arr(m.row.badges).slice(0, 2).forEach(function (b) { push('Promo: ' + b); });
    if (!out.length) push('Produk Ranch Market · RAM-70107');
    return '<div class="highlight"><h5>Highlight</h5><ul>' + out.join('') + '</ul></div>';
  }

  /* 变体区：**已删除**。
     实测核实（_recon/probe-variant.mjs）：这个店铺 17,220 件商品里多变体 = 0
     （itemCount>1: 0、hasVariants=true: 0、expandedProducts: 0），即全部是单规格 ——
     源站 PDP 根本不会出现变体选择器。所以本站不再显示「Varian」区块
     （之前那版是不可点的自造展示项，属多余）。若将来索引里出现真实多变体数据，
     在此处按数据渲染真正的可点选变体即可。 */
  function variantHtml() { return ''; }

  function qtyHtml() {
    return '<div class="opt-block"><h5>Jumlah</h5>' +
      '<div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap">' +
      '<div class="qty" id="pdp-qty-box">' +
      '<button type="button" data-step="-1" aria-label="Kurangi jumlah">−</button>' +
      '<input id="pdp-qty" type="text" inputmode="numeric" value="1" aria-label="Jumlah pembelian">' +
      '<button type="button" data-step="1" aria-label="Tambah jumlah">+</button>' +
      '</div>' +
      '<span style="font-size:11.5px;color:var(--muted)">Maks. ' + QTY_MAX + ' per pesanan</span>' +
      '</div></div>';
  }

  function midHtml(m) {
    var h = '<div id="pdp-mid">';
    h += '<h1 class="pdp-title">' + esc(m.name) + '</h1>';
    h += trustMobileHtml();
    // 评分 pill：星 + rating.toFixed(1) + (<rc> ulasan)；点击直接跳到 Ulasan 标签
    h += '<div class="pdp-ratingpill" role="button" tabindex="0" id="pdp-ratingpill">' +
      '<span class="rp-star">' + RM.ui.icon.star + '</span><b>' + m.rating.toFixed(1) + '</b>' +
      '<span class="rp-count">(' + RM.fmt.short(m.rc) + ' ulasan)</span></div>';
    // 配送行（源站 PDP 的「Pilih lokasi untuk cek pengiriman」）：
    // ★ 只讲「配送」这一件事；「Ambil di toko」由右侧门店选择块承担，避免同一卖点出现两次
    h += '<button type="button" class="pdp-ship" id="pdp-ship">' + SVG.truck +
      '<span>Gratis ongkir ke seluruh Indonesia · estimasi tiba besok</span><i>›</i></button>';
    h += priceBlockHtml(m);
    var sub = [];
    if (m.sold) sub.push('<span>Terjual ' + RM.fmt.short(m.sold) + '</span>');
    if (m.brand) sub.push('<span>· ' + esc(m.brand) + '</span>');
    if (m.row.loc) sub.push('<span>· Dikirim dari ' + esc(m.row.loc) + '</span>');
    h += '<div class="pdp-sub">' + sub.join('') + '</div>';
    h += chipsHtml(m);
    h += trustDesktopHtml();
    h += highlightHtml(m);
    h += variantHtml(m);
    h += qtyHtml();
    h += '<div class="pdp-actions" id="pdp-actions">' +
      '<button type="button" class="btn" id="btn-add">' + RM.ui.icon.cart + ' Tambah ke Keranjang</button>' +
      '<button type="button" class="btn ghost" id="btn-buy">Beli Sekarang</button>' +
      '</div>';
    return h + '</div>';
  }

  /* 卖家卡：头像用本地品牌图，Gold 徽章用 store.badge.imageUrl，Chat 只给 toast（不跳外站） */
  function sellerHtml(m) {
    var st = state.store || {};
    var name = txt(st.name, 'Ranch Market');
    var badge = st.badge && st.badge.imageUrl;
    var rating = num(st.rating, m.rating);
    var revCount = Math.max(0, Math.round(num(st.reviewCount, 0))) || m.rc;
    return '<div class="seller-card">' +
      '<div class="top">' +
      '<img class="av" src="/assets/logo-ranch-round.png" alt="' + esc(name) + '" style="object-fit:contain" onerror="RM.img.onError(this)">' +
      '<div style="min-width:0">' +
      '<div class="nm">' + esc(name) + '</div>' +
      /* ★ 「Toko Resmi」只出现一次（原来 RAM-70107 那行与下面那行各写了一次） */
      '<div class="sh" style="display:flex;align-items:center;gap:6px">' + esc(txt(st.code, 'RAM-70107')) +
      (badge ? '<img src="' + esc(badge) + '" alt="" style="height:16px;width:auto" onerror="RM.img.onError(this)">' : '') +
      '</div>' +
      '<div class="sh">' + esc(txt(st.badge && st.badge.name, 'Toko Resmi')) + '</div>' +
      '</div>' +
      '</div>' +
      '<div class="stats">' +
      '<div><b>' + (rating ? rating.toFixed(1) : '—') + '</b>Rating</div>' +
      '<div><b>' + RM.fmt.short(revCount) + '</b>Ulasan</div>' +
      '<div><b>' + (num(st.followers, 0) ? RM.fmt.short(num(st.followers, 0)) : '—') + '</b>Pengikut</div>' +
      '</div>' +
      '<button class="btn ghost sm block" type="button" id="pdp-chat" style="margin-top:12px">' + RM.ui.icon.chat + ' Chat</button>' +
      '</div>';
  }

  /* Ambil di toko：**下拉选择器**（点一下展开、选一家即生效），不再铺一列每行都能点。
     选中项写入 localStorage（rm_pickup），并同步站点头部的「Ambil di toko」行。 */
  function currentPickup() {
    var st = state.store || {};
    var all = arr(st.pickup && st.pickup.all);
    var sel = RM.store.get(PICKUP_KEY, null);
    var code = (sel && sel.code) || (st.pickup && st.pickup.selected && st.pickup.selected.code) || '';
    for (var i = 0; i < all.length; i++) if (all[i] && String(all[i].code) === String(code)) return all[i];
    return all[0] || null;
  }
  /** 选中门店的详情行（地址 / 营业时间 / 「Dipilih」标记） */
  function pickupDetailHtml(p) {
    if (!p) return '';
    var nm = txt(p.name, ''), city = txt(p.city, ''), addr = txt(p.address, '');
    var line2 = (city && nm.toLowerCase().indexOf(city.toLowerCase()) < 0) ? (city + ' · ' + addr) : addr;
    return '<div class="addr">' + esc(line2) + '</div>' +
      '<div class="dist">Buka ' + esc(txt(p.open, '09.00')) + '–' + esc(txt(p.close, '22.00')) + ' · Gratis, siap diambil hari ini</div>' +
      '<div class="pt-on">' + RM.ui.icon.check + ' Dipilih: <b>' + esc(nm) + '</b></div>';
  }
  function pickupHtml() {
    var st = state.store || {};
    var all = arr(st.pickup && st.pickup.all);
    var h = '<div class="pickup" id="pdp-pickup"><h5>' + RM.ui.icon.store + ' Ambil di toko (Click &amp; Collect)</h5>';
    if (!all.length) {
      return h + '<div style="font-size:11.5px;color:var(--muted);margin-top:6px">Daftar toko belum tersedia.</div></div>';
    }
    var cur = currentPickup();
    var opts = all.map(function (p) {
      var nm = txt(p.name, 'Ranch Market');
      var city = txt(p.city, '');
      // 选项文案只保留「店名 — 城市」（营业时间在下方详情行里显示，避免选项过长被截断）
      var label = nm + ((city && nm.toLowerCase().indexOf(city.toLowerCase()) < 0) ? ' — ' + city : '');
      return '<option value="' + esc(p.code) + '"' + (cur && String(p.code) === String(cur.code) ? ' selected' : '') + '>' +
        esc(label) + '</option>';
    }).join('');
    h += '<div class="field" style="margin:8px 0 0">' +
      '<label for="pdp-pickup-select">Pilih toko</label>' +
      '<select id="pdp-pickup-select" aria-label="Pilih toko Ranch Market untuk Ambil di toko">' + opts + '</select>' +
      '</div>';
    h += '<div class="pt-detail" id="pdp-pickup-detail">' + pickupDetailHtml(cur) + '</div>';
    return h + '</div>';
  }

  function sideHtml() {
    return '<div class="side">' + sellerHtml(state.model) + pickupHtml() + '</div>';
  }

  /* --------------------------------------------------------- 6. 四个 tab */
  function descParas(m) {
    var raw = txt(state.pd && state.pd.d, '');
    var parts = raw ? raw.split(/\r?\n\s*\r?\n/).map(function (s) { return s.trim(); }).filter(Boolean) : [];
    if (parts.length) return { paras: parts.slice(0, 12), note: '' };
    // 拿不到官方描述：用索引里的 name/brand/cats/tx/loc 生成简短说明，并在页面注明来源
    var cats = arr(m.row.cats), tx = arr(m.row.tx);
    var line = m.name + ' — produk ' + (m.brand ? m.brand + ' ' : '') + 'yang dijual di ' + m.storeName + '. ' +
      'Masuk katalog ' + (cats.length ? cats.join(', ') : 'Ranch Market') +
      (tx.length ? ' · kategori ' + tx.join(' › ') : '') + '. ' +
      'Dikirim dari ' + txt(m.row.loc, 'Jakarta') + ' dengan gratis ongkir, atau ambil sendiri di 20 gerai (Click & Collect).';
    return {
      paras: [line],
      note: '<div class="variant-note" style="margin-bottom:12px">Catatan: deskripsi resmi dari halaman sumber belum tersedia untuk produk ini. ' +
        'Teks di atas disusun dari data indeks toko (nama, brand, katalog/kategori, kota pengiriman) — bukan salinan deskripsi sumber.</div>',
    };
  }
  function detailHtml(m) {
    var d = descParas(m);
    return '<h3 style="font-size:15px;margin:0 0 10px">Deskripsi produk</h3>' + d.note +
      '<div style="font-size:13.5px;line-height:1.8;color:var(--ink-2)">' +
      d.paras.map(function (p) { return '<p style="margin:0 0 10px">' + esc(p) + '</p>'; }).join('') +
      '</div>';
  }
  function specHtml() {
    var rows = normSpecs(state.pd);
    if (!rows.length) return '<div class="empty" style="padding:34px 12px"><div class="ico">📋</div>Belum ada data spesifikasi</div>';
    return '<table class="spec-table"><tbody>' + rows.map(function (r) {
      return '<tr><td>' + esc(r.k) + '</td><td>' + esc(r.v) + '</td></tr>';
    }).join('') + '</tbody></table>';
  }
  function ulasanHtml(m) {
    var bars = m.dist
      ? m.dist.map(function (d) {
        return '<div class="row"><span>' + d.star + ' ★</span><span class="bar"><i style="width:' + d.pct + '%"></i></span><span>' + RM.fmt.num(d.count) + '</span></div>';
      }).join('')
      : '<div style="font-size:11.5px;color:var(--muted)">Distribusi rating belum tersedia untuk produk ini.</div>';
    return '<div class="rating-sum">' +
      '<div>' +
      '<div class="big">' + m.avg.toFixed(1) + '<span style="font-size:14px;color:var(--muted);font-weight:400">/5</span></div>' +
      '<div class="stars" style="margin-top:6px;display:flex;gap:2px">' + starsHtml(m.avg) + '</div>' +
      '<div style="font-size:11.5px;color:var(--muted);margin-top:6px">' + RM.fmt.short(m.rc) + ' ulasan</div>' +
      '</div>' +
      '<div class="bars">' + bars + '</div>' +
      '</div>' +
      '<div id="pdp-reviews"><div class="sk" style="height:14px;width:40%;margin-top:16px"></div><div class="sk" style="height:64px;width:100%;margin-top:12px"></div></div>';
  }
  function tabsHtml(m) {
    return '<div class="tabs" id="pdp-tabs" role="tablist">' +
      '<button type="button" class="on" data-tab="detail" role="tab" aria-selected="true">Detail</button>' +
      '<button type="button" data-tab="spesifikasi" role="tab" aria-selected="false">Spesifikasi</button>' +
      '<button type="button" data-tab="ulasan" role="tab" aria-selected="false">Ulasan</button>' +
      '<button type="button" data-tab="rekomendasi" role="tab" aria-selected="false">Rekomendasi</button>' +
      '</div>' +
      '<section class="tab-pane" data-pane="detail" role="tabpanel">' + detailHtml(m) + '</section>' +
      '<section class="tab-pane" data-pane="spesifikasi" role="tabpanel" hidden>' + specHtml() + '</section>' +
      '<section class="tab-pane" data-pane="ulasan" role="tabpanel" hidden>' + ulasanHtml(m) + '</section>' +
      '<section class="tab-pane" data-pane="rekomendasi" role="tabpanel" hidden>' +
      '<div class="grid-products g5" id="pdp-reco"><div class="empty" style="grid-column:1/-1"><div class="ico">🛍️</div>Buka tab ini untuk memuat rekomendasi dari produk sekatalog…</div></div>' +
      '</section>';
  }

  /* 手机端常驻三键：聊天圆钮 / Beli sekarang / Tambah ke Bag。
     三个都是 type="button"（本身没有默认行为），所以这里**不需要也不会**调用 preventDefault。 */
  function mobileBarHtml() {
    return '<div class="m-bar" id="pdp-mbar">' +
      '<button class="m-chat" type="button" data-m-act="chat" aria-label="Chat penjual">' + RM.ui.icon.chat + '</button>' +
      '<button class="m-buy" type="button" data-m-act="buy">Beli sekarang</button>' +
      '<button class="m-cart" type="button" data-m-act="add">Tambah ke Bag</button>' +
      '</div>';
  }

  /* ------------------------------------------------------------- 7. 绑定 */
  /* 图集内某张图 404：RM.img.onError 已先兜底成占位图，这里把它从候选图集剔除并重建图集 */
  function dropIndex(i) {
    var g = state.gallery;
    if (!g.length || g.length === 1) return;      // 只剩一张时保留占位兜底，不再剔除
    g.splice(i, 1);
    if (state.gi >= g.length) state.gi = 0;
    repaintGallery();
  }
  function repaintGallery() {
    var old = RM.$('#pdp-root .gallery');
    if (!old || !state.model) return;
    var tmp = document.createElement('div');
    tmp.innerHTML = galleryHtml(state.model);
    var fresh = tmp.firstChild;
    if (fresh) old.parentNode.replaceChild(fresh, old);
    bindGallery();
    var sb = RM.$('#sb-img');
    if (sb) sb.src = RM.img.medium(state.gallery[state.gi] || PH) || PH;
    paintSticky();
  }
  function setMainImage(i) {
    var g = state.gallery;
    if (i < 0 || i >= g.length) return;
    state.gi = i;
    var main = RM.$('#pdp-main-img');
    if (main) main.src = g[i];
    RM.$$('#pdp-thumbs button[data-i]').forEach(function (x) {
      x.classList.toggle('on', Number(x.getAttribute('data-i')) === i);
    });
    var cnt = RM.$('#pdp-count');
    if (cnt) cnt.textContent = (i + 1) + '/' + g.length;
    var sb = RM.$('#sb-img');
    if (sb) sb.src = RM.img.medium(g[i]) || PH;
  }
  function bindGallery() {
    var main = RM.$('#pdp-main-img');
    // 主图 404：内联 onerror 已经兜底成占位图，这里再把它从图集里剔除（两者都会执行）
    if (main) main.addEventListener('error', function () { dropIndex(state.gi); });
    var thumbs = RM.$('#pdp-thumbs');
    if (thumbs) {
      thumbs.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('button[data-i]');
        if (!b) return;
        setMainImage(Number(b.getAttribute('data-i')));
      });
      // 缩略图自身 404 也一样剔除，避免占位图混在缩略图里
      RM.$$('#pdp-thumbs img').forEach(function (im) {
        im.addEventListener('error', function () {
          var b = im.parentNode;
          var i = b && b.getAttribute ? Number(b.getAttribute('data-i')) : NaN;
          if (i === i) dropIndex(i);
        });
      });
    }
    var back = RM.$('#pdp-back');
    if (back) back.addEventListener('click', function () {
      if (history.length > 1) history.back(); else location.href = '/';
    });
    var copy = RM.$('#pdp-copy');
    if (copy) copy.addEventListener('click', function () {
      var url = location.href;
      function done() { RM.toast('Tautan produk disalin'); }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(url).then(done).catch(done);
      else {
        var ta = document.createElement('textarea');
        ta.value = url; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy'); } catch (err) {}
        ta.remove(); done();
      }
    });
  }

  /* 派生图后台预检：只保留真正能加载出来的图，然后重建图集（主图交给自身的 onerror 兜底） */
  function startGalleryProbe() {
    var g = state.gallery;
    if (g.length <= 1) { state.thumbsReady = true; return; }
    var keep = [g[0]], pending = g.length - 1, done = false;
    function finish() {
      if (done || pending > 0) return;
      done = true;
      var finalList = keep.filter(function (u) { return !!u; });
      // 无论有没有剔除，都要重建一次图集：thumbsReady 由 false 翻成 true 后才会渲染出缩略图
      if (finalList.length !== g.length) { state.gallery = finalList; state.gi = 0; }
      state.thumbsReady = true;
      repaintGallery();
    }
    for (var i = 1; i < g.length; i++) {
      (function (u, idx) {
        var probe = new Image();
        probe.onload = function () { if (probe.naturalWidth > 0) keep[idx] = u; pending--; finish(); };
        probe.onerror = function () { pending--; finish(); };                   // 404 → 不进图集
        probe.src = u;
      })(g[i], i);
    }
    if (!pending) finish();
  }

  /* 数量步进 1–99（输入框在自定义 .qty 里、不在 form 内，回车也不需要 preventDefault） */
  function setQty(n) {
    state.qty = clamp(Math.round(Number(n) || QTY_MIN), QTY_MIN, QTY_MAX);
    var input = RM.$('#pdp-qty');
    if (input) input.value = String(state.qty);
    paintSticky();
  }
  function bindQty() {
    var box = RM.$('#pdp-qty-box'), input = RM.$('#pdp-qty');
    if (!box || !input) return;
    box.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button[data-step]');
      if (!b) return;
      setQty((Number(input.value) || QTY_MIN) + Number(b.getAttribute('data-step')));
    });
    input.addEventListener('change', function () { setQty(input.value); });
    input.addEventListener('blur', function () { setQty(input.value); });
    input.addEventListener('keydown', function (e) { if (e.key === 'Enter') setQty(input.value); });
  }

  /* 加购：RM.cart.add 内部会写 localStorage + 打 AddToCart 像素 + toast；这里再刷新头部角标 */
  function addToBag(qty, goCart) {
    if (!state.row) return false;
    RM.cart.add(state.row, qty || state.qty);
    RM.mount.paintCart();
    if (goCart) {
      RM.toast('Lanjut ke keranjang…');
      setTimeout(function () { location.href = '/cart'; }, 180);
    }
    return true;
  }
  function bindActions() {
    var add = RM.$('#btn-add'), buy = RM.$('#btn-buy'), sbAdd = RM.$('#sb-add');
    if (add) add.addEventListener('click', function () { addToBag(state.qty, false); });
    if (sbAdd) sbAdd.addEventListener('click', function () { addToBag(state.qty, false); });
    if (buy) buy.addEventListener('click', function () { addToBag(state.qty, true); });
    // 配送行只做提示（源站是打开「配送地点」弹层，本站不编造运价，只给已确认的免运费口径）
    var ship = RM.$('#pdp-ship');
    if (ship) ship.addEventListener('click', function () {
      RM.toast('Gratis ongkir ke seluruh Indonesia · atau ambil sendiri di 20 gerai Ranch Market');
    });
    // 卖家卡 Chat：只给 toast，不真跳外站
    var chat = RM.$('#pdp-chat');
    if (chat) chat.addEventListener('click', function () {
      RM.toast('Chat Ranch Market (demo) — fitur chat belum terhubung.');
    });
  }

  function activateTab(k) {
    RM.$$('#pdp-tabs button[data-tab]').forEach(function (b) {
      var on = b.getAttribute('data-tab') === k;
      b.classList.toggle('on', on);
      b.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    RM.$$('#pdp-root .tab-pane').forEach(function (p) { p.hidden = p.getAttribute('data-pane') !== k; });
    if (k === 'ulasan') loadReviews();
    if (k === 'rekomendasi') renderReco();
  }
  function bindTabs() {
    var tabs = RM.$('#pdp-tabs');
    if (!tabs) return;
    tabs.addEventListener('click', function (e) {
      var b = e.target.closest && e.target.closest('button[data-tab]');
      if (!b) return;
      activateTab(b.getAttribute('data-tab'));
    });
    var pill = RM.$('#pdp-ratingpill');
    if (pill) {
      function jump() { activateTab('ulasan'); var t = RM.$('#pdp-tabs'); if (t && t.scrollIntoView) t.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      pill.addEventListener('click', jump);
      pill.addEventListener('keydown', function (e) { if (e.key === 'Enter' || e.key === ' ') jump(); });
    }
  }

  /* 自提门店单选：label + 原生 radio（change 事件），写 localStorage rm_pickup 并同步头部 */
  function selectPickup(code) {
    var st = state.store || {};
    var all = arr(st.pickup && st.pickup.all), hit = null;
    for (var i = 0; i < all.length; i++) if (all[i] && String(all[i].code) === String(code)) hit = all[i];
    if (!hit) return;
    RM.store.set(PICKUP_KEY, {
      code: hit.code, name: hit.name, city: hit.city, address: hit.address,
      open: hit.open, close: hit.close,
    });
    var detail = RM.$('#pdp-pickup-detail');
    if (detail) detail.innerHTML = pickupDetailHtml(hit);
    var hdr = RM.$('#hdr-pickup');          // 站点头部的「Ambil di toko」行（RM.mount 装配）
    if (hdr) hdr.textContent = hit.name;
    RM.toast('Ambil di toko: ' + hit.name);
  }
  function bindPickup() {
    var sel = RM.$('#pdp-pickup-select');
    if (sel) sel.addEventListener('change', function () { selectPickup(sel.value); });
  }
  /* 头部「Ambil di toko」行：同步所选门店。
     RM.mount() 与本文件都对同一个 RM.data.store() 缓存 Promise 注册 then，
     本文件的 then 注册更晚 → 一定在 mount 之后执行，所以这里的写入不会被 mount 覆盖。 */
  function applyPickupToHeader() {
    var hit = currentPickup();
    var hdr = RM.$('#hdr-pickup');
    if (hdr && hit) hdr.textContent = txt(hit.name, '');
  }

  /* 手机三键：聊天给 toast；Tambah ke Bag 加购；Beli sekarang 加购后跳 /cart。不调 preventDefault */
  function bindMobileBar() {
    RM.$$('#pdp-mbar [data-m-act]').forEach(function (b) {
      b.addEventListener('click', function () {
        var act = b.getAttribute('data-m-act');
        if (act === 'chat') { RM.toast('Chat Ranch Market (demo) — fitur chat belum terhubung.'); return; }
        if (act === 'add') { addToBag(state.qty, false); return; }
        addToBag(state.qty, true);
      });
    });
  }

  /* 桌面吸底条：滚过购买按钮（#pdp-actions）之后才显示；≤720 端被 base.css 的 !important 关掉 */
  function paintSticky() {
    var el = RM.$('#sb-total');
    if (!el || !state.model) return;
    el.textContent = RM.fmt.rp(state.model.price * state.qty);
  }
  function setupSticky(m) {
    if (!elSticky) return;
    function show(on) {
      elSticky.hidden = !on;
      elSticky.style.display = on ? 'block' : 'none';
    }
    show(false);
    var img = RM.$('#sb-img');
    if (img) {
      img.src = RM.img.medium(state.gallery[state.gi] || m.row.img) || PH;
      img.onerror = function () { RM.img.onError(img); };
    }
    var nm = RM.$('#sb-name');
    if (nm) nm.textContent = m.name;
    paintSticky();
    var anchor = RM.$('#pdp-actions');
    if (!anchor) return;
    if ('IntersectionObserver' in window) {
      var io = new IntersectionObserver(function (entries) {
        for (var i = 0; i < entries.length; i++) {
          var en = entries[i];
          show(!en.isIntersecting && en.boundingClientRect.top < 0);
        }
      }, { threshold: 0 });
      io.observe(anchor);
    } else {
      window.addEventListener('scroll', function () {
        var r = anchor.getBoundingClientRect();
        show(r.bottom < 0);
      }, { passive: true });
    }
  }

  /* --------------------------------------------------- 8. 评论（懒加载） */
  function reviewHtml(r) {
    var user = txt(r.u || r.user || r.name, 'Pembeli Ranch Market');
    var rating = clamp(Math.round(num(r.r != null ? r.r : r.rating, 0)), 0, 5);
    var imgs = arr(r.imgs || r.images).filter(function (u) { return typeof u === 'string' && u.trim(); }).slice(0, 4);
    var body = txt(r.t || r.text, '');
    var av = txt(r.av || r.avatar, '');
    var who = av
      ? '<img class="av" src="' + esc(av) + '" alt="" loading="lazy" onerror="RM.img.onError(this)">'
      : '<span class="av">' + esc((user.charAt(0) || 'R').toUpperCase()) + '</span>';
    return '<div class="review">' +
      '<div class="who">' + who + '<span>' + esc(user) + '</span>' +
      (r.d ? '<span class="when">' + esc(RM.fmt.date(r.d)) + '</span>' : '') +
      '</div>' +
      '<div style="display:flex;gap:2px;margin-top:6px">' + starsHtml(rating) + '</div>' +
      (body ? '<div class="txt">' + esc(body) + '</div>' : '') +
      (imgs.length ? '<div class="imgs">' + imgs.map(function (u) {
        return '<img src="' + esc(RM.img.medium(u)) + '" alt="Foto ulasan" loading="lazy" data-full="' + esc(RM.img.full(u)) + '" onerror="RM.img.onError(this)">';
      }).join('') + '</div>' : '') +
      '<div class="meta">' +
      (r.ver ? '<span>' + RM.ui.icon.check + ' Pembeli terverifikasi</span>' : '<span>Pembeli</span>') +
      '<span>' + (num(r.h, 0) ? '👍 ' + RM.fmt.num(num(r.h, 0)) + ' orang merasa membantu' : '') + '</span>' +
      '</div>' +
      '</div>';
  }
  function paintReviews(failed) {
    var host = RM.$('#pdp-reviews');
    if (!host) return;
    var list = state.reviews || [];
    if (!list.length) {
      host.innerHTML = '<div class="empty" style="padding:30px 12px"><div class="ico">💬</div>' +
        (failed ? 'Gagal memuat ulasan. Coba muat ulang halaman.' : 'Belum ada ulasan tertulis untuk produk ini') +
        '</div>';
      return;
    }
    var h = list.slice(0, state.revShown).map(reviewHtml).join('');
    if (list.length > state.revShown) {
      h += '<div style="text-align:center;margin-top:14px"><button class="btn ghost" type="button" id="pdp-rev-more">Tampilkan lebih banyak</button></div>';
    }
    host.innerHTML = h;
    var more = RM.$('#pdp-rev-more');
    if (more) more.addEventListener('click', function () { state.revShown += REV_PAGE; paintReviews(false); });
  }
  function loadReviews() {
    if (state.reviewsLoaded || !state.row) return;
    state.reviewsLoaded = true;
    var host = RM.$('#pdp-reviews');
    if (host) host.innerHTML = '<div class="sk" style="height:14px;width:40%;margin-top:16px"></div><div class="sk" style="height:64px;width:100%;margin-top:12px"></div>';
    RM.data.rv(state.row.id).then(function (list) {
      state.reviews = arr(list).filter(Boolean);
      paintReviews(false);
    }).catch(function () {
      state.reviews = [];
      paintReviews(true);
    });
  }
  /* 评论图点击 → 放大到主图区（并把视口带回图集），不打开外站 */
  function bindReviews() {
    var host = RM.$('#pdp-reviews');
    if (!host) return;
    host.addEventListener('click', function (e) {
      var im = e.target.closest && e.target.closest('.imgs img');
      if (!im) return;
      var main = RM.$('#pdp-main-img');
      var src = im.getAttribute('data-full') || im.src;
      if (!main) return;
      main.src = src;
      var g = RM.$('#pdp-root .gallery');
      if (g && g.scrollIntoView) g.scrollIntoView({ behavior: 'smooth', block: 'start' });
      RM.toast('Foto ulasan ditampilkan di galeri utama');
    });
  }

  /* --------------------------------------------------- 9. Rekomendasi（懒） */
  /* 口径：同 L2 或同 Katalog 的真实商品卡 6–12 件；不足 6 件时按「同 L1 → 同品牌」用真实
     商品补足（都取自同一个索引，不编造条目），最多 12 件 */
  function renderReco() {
    if (state.recoDone || !state.row) return;
    state.recoDone = true;
    var el = RM.$('#pdp-reco');
    if (!el) return;
    var row = state.row, l1 = arr(row.tx)[0] || '', l2 = arr(row.tx)[1] || '', kats = arr(row.cats);
    el.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="ico">🛍️</div>Memuat rekomendasi…</div>';
    RM.data.index().then(function (rows) {
      var seen = Object.create(null); seen[row.id] = 1;
      function take(list, out) {
        for (var i = 0; i < list.length && out.length < 12; i++) {
          var p = list[i];
          if (!p || seen[p.id]) continue;
          seen[p.id] = 1; out.push(p);
        }
        return out;
      }
      var same = rows.filter(function (p) {
        if (!p || p.id === row.id) return false;
        if (l2 && arr(p.tx)[1] === l2) return true;
        for (var i = 0; i < kats.length; i++) if (arr(p.cats).indexOf(kats[i]) >= 0) return true;
        return false;
      }).sort(function (a, b) { return (b.sold || 0) - (a.sold || 0) || (b.rc || 0) - (a.rc || 0); });
      var out = take(same, []);
      if (out.length < 6 && l1) {
        out = take(rows.filter(function (p) { return p && p.id !== row.id && arr(p.tx)[0] === l1; })
          .sort(function (a, b) { return (b.sold || 0) - (a.sold || 0); }), out);
      }
      if (out.length < 6 && txt(row.brand, '')) {
        var brand = String(row.brand).toLowerCase();
        out = take(rows.filter(function (p) { return p && p.id !== row.id && String(p.brand || '').toLowerCase() === brand; })
          .sort(function (a, b) { return (b.sold || 0) - (a.sold || 0); }), out);
      }
      if (!out.length) {
        el.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="ico">🛍️</div>Belum ada rekomendasi untuk produk ini</div>';
        return;
      }
      el.innerHTML = out.map(function (p) { return RM.ui.pcard(p); }).join('');
    }).catch(function () {
      el.innerHTML = '<div class="empty" style="grid-column:1/-1"><div class="ico">🛍️</div>Rekomendasi tidak tersedia saat ini</div>';
    });
  }
  /* ------------------------------------------------------------ 10. 渲染 */
  function render(m) {
    state.model = m;
    document.title = m.name + ' | Ranch Market';
    if (elCrumb) elCrumb.innerHTML = crumbHtml(m);
    if (!elRoot) return;
    elRoot.setAttribute('aria-busy', 'false');
    elRoot.innerHTML = '<div class="pdp">' + galleryHtml(m) + midHtml(m) + sideHtml() + '</div>' +
      tabsHtml(m) + mobileBarHtml();
    bindGallery();
    bindTabs();
    bindQty();
    bindActions();
    bindPickup();
    bindMobileBar();
    bindReviews();
    setupSticky(m);
  }

  function renderEmpty(title, sub) {    if (elCrumb) elCrumb.innerHTML = '<a href="/">Beranda</a><span class="sep">›</span><span>' + esc(title) + '</span>';
    if (elSticky) { elSticky.hidden = true; elSticky.style.display = 'none'; }
    if (!elRoot) return;
    elRoot.setAttribute('aria-busy', 'false');
    elRoot.innerHTML = '<div class="empty">' +
      '<div class="ico">🔍</div>' +
      '<div style="font-size:15px;font-weight:700;color:var(--ink);margin-bottom:6px">' + esc(title) + '</div>' +
      (sub ? '<div style="font-size:12.5px">' + esc(sub) + '</div>' : '') +
      '<div style="margin-top:18px"><a class="btn" href="/">Kembali ke beranda</a></div>' +
      '</div>';
  }

  /* ------------------------------------------------------------ 11. 启动 */
  /** 数据慢时的**非破坏性**提示：只在骨架屏里加一行「还在加载 + 重试」，
   *  ★ 绝不替换已有内容（旧版是 15s 后整块 renderEmpty，网络慢的用户会看到「页面崩了」——实测踩过） */
  function slowNotice(show) {
    var box = elRoot && elRoot.querySelector('#pdp-slow');
    if (!show) { if (box) box.remove(); return; }
    if (box || state.model) return;
    var d = document.createElement('div');
    d.id = 'pdp-slow';
    d.className = 'alert info';
    d.style.margin = '12px 0';
    d.innerHTML = 'Masih memuat data produk… koneksi kamu mungkin lambat. ' +
      '<button type="button" class="btn ghost sm" id="pdp-retry" style="margin-left:8px">Coba lagi</button>';
    elRoot.insertBefore(d, elRoot.firstChild);
    var b = d.querySelector('#pdp-retry');
    if (b) b.addEventListener('click', function () { location.reload(); });
  }

  function boot() {
    state.booted = true;                       // 便于远程诊断（RM.pdpDebug()）
    var ID = resolveId();
    state.id = ID;
    if (!ID || ID.length < 3) {
      renderEmpty('Produk tidak ditemukan', 'URL tidak memuat ID produk yang valid.');
      return;
    }
    // 看门狗：**只提示、不清屏**（30 秒仍未到 → 骨架屏顶端加一行可读提示 + 重试按钮）
    var watchdog = setTimeout(function () {
      state.watchdogFired = true;
      if (!state.model) slowNotice(true);
    }, 30000);

    Promise.all([
      RM.data.byId(ID),                                        // 索引行；不在索引里 → null
      RM.data.store().catch(function () { return null; }),
      RM.data.categories().catch(function () { return null; }),
      RM.data.pd(ID).catch(function () { return null; }),      // 详情桶（描述/规格/评分分布）
    ]).then(function (r) {
      clearTimeout(watchdog);
      slowNotice(false);
      var row = r[0], store = r[1], cats = r[2], pd = r[3];
      if (!row) {
        renderEmpty('Produk tidak ditemukan', 'Produk dengan ID ' + ID + ' tidak ada di katalog Ranch Market.');
        return;
      }
      state.row = row;
      state.pd = pd || null;
      state.store = store || null;
      state.catMap = buildCatMap(cats);
      state.gallery = normCandidates(row);
      if (!state.gallery.length) state.gallery = [PH];
      state.thumbsReady = state.gallery.length <= 1;
      state.gi = 0;
      var m = buildModel(row, pd, store);
      render(m);
      applyPickupToHeader();
      startGalleryProbe();                                     // 后台预检派生图 → 剔除 404
      try { RM.pixel.viewContent(row); } catch (e) {}           // ★ 打开商品页必须打 ViewContent
    }).catch(function (e) {
      clearTimeout(watchdog);
      slowNotice(false);
      // 只有「确实拿不到商品行」时才显示失败空态；且把原因一并写出来，便于远程排查
      state.lastError = String((e && e.message) || e || 'unknown');
      console.warn('[pdp] 数据加载失败：' + state.lastError);
      renderEmpty('Gagal memuat data produk', state.lastError + ' — periksa koneksi lalu muat ulang halaman ini.');
    });
  }

  /* 远程诊断（控制台执行 `RM.pdpDebug()` 即可看到本页加载状态；用户反馈问题时贴这一行就够） */
  RM.pdpDebug = function () {
    return {
      build: RM.build, id: state.id || null, booted: !!state.booted,
      watchdogFired: !!state.watchdogFired, model: !!state.model,
      gallery: (state.gallery || []).length, store: !!state.store, pd: !!state.pd,
      pickupOptions: document.querySelectorAll('#pdp-pickup-select option').length,
      fatal: !!document.querySelector('[data-fatal="1"]'), lastError: state.lastError || null,
    };
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
