/* ==========================================================================
   Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）
   文件：site/assets/app.js —— 全站核心前端（无框架、纯原生、零依赖）
   命名空间：window.RM

   ★★★ 想改 Facebook Pixel ID？ ==============================================
   ★ 全站**只有一个地方**可以改：往下找这一行的标记注释
   ★      /** ★★★ 像素 ID：就改这一行 ★★★（改完 npm run build） *\/
   ★ 它紧跟着的那一行就是配置项（在 01 config 段里）。
   ★ 本注释里**故意不再写出那行赋值**（早期版本在这里也写了一行同样的赋值，
   ★ 结果有人在 GitHub 上搜索 fbPixelId 时改到了注释里那一行，真正的配置没变 →
   ★ 像素一直不生效；这个坑已经填掉）。
   ★ 改完保存、重建（npm run build）即可，全站 5 个事件一起生效。
   ★ 若仍是占位（一串 0）或空 → 完全不注入 fbevents.js、不发任何请求、控制台会有提示但不报错。
   ★ 事件与触发点在下面「RM.pixel」段的注释里逐条说明：
   ★   PageView（每次进页面） / ViewContent（商品页） / AddToCart（加购、立即购买）
   ★   InitiateCheckout（打开结账页） / Purchase（点提交 → 验证屏弹起那一刻，见 site/assets/checkout.js）
   ★ ==========================================================================

   文件结构导航（按顺序）：
     01 config        站点配置（★像素 ID 在 01 段里，带标记注释）
     01b build        构建版本戳（build.mjs 注入 meta，用于确认浏览器跑的是哪一版）
     02 fmt           货币/日期/HTML 转义/简写数字（源站印尼语口径）
     03 util          hash / cookie / storage / uuid / 防抖 / toast
     04 data          数据加载（/data/*.json、*.json.gz、详情分桶）
     05 img           图片 URL 处理（medium→full 大图切换 + 兜底占位图）
     06 cart          购物车（localStorage + cart:change 事件 + 服务端镜像 cookie）
     07 pixel         Facebook 标准事件（含 Purchase 去重）
     08 search        本地全量索引检索（多词包含 / 筛选 / 排序 / 分页）
     09 ui            头部 / 巨型菜单 / 页脚 / 移动底栏 / 商品卡 / banner 轮播
     10 mount         页面装配入口 RM.mount()
     11 fatal         兜底错误提示（只记日志，绝不替换页面）
   ========================================================================== */
(function () {
  'use strict';

  var RM = (window.RM = window.RM || {});

  /* =======================================================================
     01 config —— 站点配置
     ======================================================================= */
  RM.config = {
    brand: 'Ranch Market',              // 品牌名（头部/页脚/结账页/成功页都用它）
    storeCode: 'RAM-70107',             // blibli 店铺码（数据来自这个店铺）
    storeSlug: 'ranch-market-flagship-store',
    pickupPointCode: 'PP-3573654',      // 默认门店自提点（Ranch Market Kemayoran Menara Jakarta）
    currency: 'IDR',
    locale: 'id',
    dataBase: '/data',
    /** ★★★ 像素 ID：就改这一行 ★★★（改完 npm run build）
     *  全站唯一一处；本文件其它地方（含上方标头注释）都**不含**第二个 fbPixelId 赋值，
     *  所以搜索 "fbPixelId" 时请认准 this line 上的 ★ 标记。 */
    fbPixelId: '30420532497534429',      // ←★ FB PIXEL ID 修改处（唯一一处）★
    /** 全场免运费（源站店铺商品都带 FREE_SHIPPING / GRATIS ONGKIR 标签） */
    freeShipping: true,
    /** 客服/门店电话（店铺页 Chat 用） */
    supportLabel: 'Customer Care',
  };

  /* =======================================================================
     01b build —— 构建版本戳
     build.mjs 会往每个页面注入 <meta name="rm-build" content="<8位哈希>">，
     并把 /assets/*.js|css 的引用改写成带 ?v=<内容哈希> 的 URL（见 build.mjs 第 ⑥ 步）。
     作用：① 用户浏览器不会继续跑旧缓存 JS；② 远程排查时能确认「跑的是哪一版」。
     ======================================================================= */
  RM.build = (function () {
    var m = document.querySelector('meta[name="rm-build"]');
    return (m && m.content) || 'dev';
  })();

  /* =======================================================================
     02 fmt —— 格式化（口径与源站一致：Rp10.500 / 12,3 rb / 1,2 jt）
     ======================================================================= */
  var IDR = new Intl.NumberFormat('id-ID');
  RM.fmt = {
    /** 整数印尼盾 → "Rp10.500"（IDR 最小单位就是 1 盾，不存在分） */
    rp: function (n) { return 'Rp' + IDR.format(Math.round(Number(n) || 0)); },
    num: function (n) { return IDR.format(Number(n) || 0); },
    /** 源站简写：10.400 → 10,4 rb；1.250.000 → 1,2 jt */
    short: function (n) {
      n = Number(n) || 0;
      if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' jt';
      if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e4 ? 0 : 1).replace('.', ',') + ' rb';
      return String(n);
    },
    /** 固定 1 位小数的简写（源站「55,8 rb ulasan」这种评价数用这个，不四舍五入成 56 rb） */
    short1: function (n) {
      n = Number(n) || 0;
      if (n >= 1e6) return (n / 1e6).toFixed(1).replace('.', ',') + ' jt';
      if (n >= 1e3) return (n / 1e3).toFixed(1).replace('.', ',') + ' rb';
      return String(n);
    },
    /** 时间戳 → 印尼语日期（评论用） */
    date: function (ts) {
      try { return new Date(Number(ts)).toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }); }
      catch (e) { return ''; }
    },
    esc: function (s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    },
    /** "Rp5.500" → 5500（反向解析，购物车迁移用） */
    parseRp: function (s) { return Number(String(s || '').replace(/[^\d]/g, '')) || 0; },
  };
  var esc = RM.fmt.esc;

  /* =======================================================================
     03 util —— 通用工具
     ======================================================================= */
  RM.$ = function (sel, root) { return (root || document).querySelector(sel); };
  RM.$$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  /** 32 位字符串哈希（用于分桶与像素去重键） */
  RM.hash = function (str) {
    var h = 5381, i = str.length;
    while (i) h = (h * 33) ^ str.charCodeAt(--i);
    return h >>> 0;
  };

  RM.cookie = {
    get: function (name) {
      var m = document.cookie.match(new RegExp('(?:^|; )' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '=([^;]*)'));
      return m ? decodeURIComponent(m[1]) : '';
    },
    set: function (name, value, days) {
      try {
        var d = new Date();
        if (days) d.setTime(d.getTime() + days * 864e5);
        else d.setTime(d.getTime() + 864e5);
        document.cookie = name + '=' + encodeURIComponent(value) + '; expires=' + d.toUTCString() + '; path=/; SameSite=Lax';
      } catch (e) {}
    },
    del: function (name) { try { document.cookie = name + '=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/'; } catch (e) {} },
  };

  RM.store = {
    get: function (k, def) { try { var v = localStorage.getItem(k); return v == null ? def : JSON.parse(v); } catch (e) { return def; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} },
    del: function (k) { try { localStorage.removeItem(k); } catch (e) {} },
  };

  RM.uuid = function (prefix) {
    return (prefix || '') + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  };
  RM.debounce = function (fn, ms) {
    var t; return function () { var a = arguments, self = this; clearTimeout(t); t = setTimeout(function () { fn.apply(self, a); }, ms || 200); };
  };

  /** 轻提示（加购成功等） */
  RM.toast = function (msg, ms) {
    var el = RM.$('#rm-toast');
    if (!el) { el = document.createElement('div'); el.id = 'rm-toast'; el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, ms || 2200);
  };

  /* =======================================================================
     04 data —— 数据加载
     数据文件全部在 /data/ 下，构建时由 scripts/parse.mjs 生成：
       store.json        店铺元信息 + 20 家门店自提点 + 25 张券 + 4 项服务指标
       catalogs.json     36 个店铺 Katalog（名称/封面图/商品数）
       categories.json   类目树（23 个 L1 + 119 个 L2，带真实商品数）
       home.json         首页 14 个版式区块（banner / 商品集合 / Katalog 磁片墙）
       index.json.gz     全量商品索引（TSV+gzip，1 行 1 件商品，含类目/Katalog 归属）
       pd/<桶>.json.gz    商品详情（描述 + 规格 + 评分分布）桶 = hash % 128
       rv/<桶>.json.gz    评论列表桶（只有打开「Ulasan」标签时才懒加载）
       policy.json       条款正文（原站真实文本）
     ======================================================================= */
  /**
   * 取数据文件的**文本**（数据分片一律是 `<name>.json.gz`，但托管方是否替我们解压不确定）：
   *   · 若响应体是真正的 gzip 字节（前两字节 1f 8b）→ 用 DecompressionStream 解压
   *   · 若浏览器/边缘已按 Content-Encoding 自动解压（拿到的是明文）→ 直接当文本用
   * 这样无论 Cloudflare 怎么处理 `.gz`，前端都能读到数据（不会因“重复解压”炸掉）。
   * 注意：索引 index.json.gz 是 **TSV 文本**（不是 JSON），所以文本层与 JSON 层要分开。
   */
  function loadText(path) {
    var url = path;
    return fetch(url, { credentials: 'same-origin' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + url);
      return r.arrayBuffer();
    }).then(function (buf) {
      var u8 = new Uint8Array(buf);
      var isGzip = u8.length > 2 && u8[0] === 0x1f && u8[1] === 0x8b;
      if (isGzip) {
        if (typeof DecompressionStream !== 'function') return Promise.reject(new Error('browser cannot gunzip'));
        var blob = new Blob([buf]);
        return new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text();
      }
      return new TextDecoder('utf-8').decode(u8);
    });
  }
  /** 取 JSON 数据文件（store / catalogs / categories / home / policy / pd / rv） */
  function loadData(path) { return loadText(path).then(function (t) { return JSON.parse(t); }); }

  var cache = {};
  RM.data = {
    /** 简单内存缓存：同一会话内同一文件只拉一次 */
    cached: function (key, path) {
      if (cache[key]) return cache[key];
      cache[key] = loadData(path).catch(function (e) { delete cache[key]; throw e; });
      return cache[key];
    },
    store: function () { return RM.data.cached('store', RM.config.dataBase + '/store.json'); },
    catalogs: function () { return RM.data.cached('catalogs', RM.config.dataBase + '/catalogs.json'); },
    categories: function () { return RM.data.cached('categories', RM.config.dataBase + '/categories.json'); },
    home: function () { return RM.data.cached('home', RM.config.dataBase + '/home.json'); },
    /** 首页「热销专区」（运营指定 10 件 · 6 折，带真实评论引用） */
    hot: function () { return RM.data.cached('hot', RM.config.dataBase + '/hot.json'); },
    policy: function () { return RM.data.cached('policy', RM.config.dataBase + '/policy.json'); },

    /** 全量索引（gzip 分片，**TSV 文本**）：首行以 # 开头是列说明，其余 1 行 1 件商品 */
    index: function () {
      if (cache.__index) return cache.__index;
      cache.__index = loadText(RM.config.dataBase + '/index.json.gz').then(function (txt) {
        var lines = txt.split('\n'), rows = [], meta = null;
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i];
          if (!line) continue;
          if (line.charAt(0) === '#') { meta = line.slice(1); continue; }
          var f = line.split('\t');
          rows.push({
            id: f[0], name: f[1], slug: f[2],
            price: Number(f[3]) || 0, list: Number(f[4]) || 0,
            discount: Number(f[5]) || 0,
            rating: (Number(f[6]) || 0) / 10, rc: Number(f[7]) || 0,
            img: f[8] || '', brand: f[9] || '', sold: Number(f[10]) || 0,
            tags: f[11] ? f[11].split('|') : [],
            cats: f[12] ? f[12].split('|') : [],      // 店铺 Katalog 名（可为多个）
            tx: f[13] ? f[13].split('>') : [],        // 类目路径 [L1, L2]
            loc: f[14] || '',
            badges: f[15] ? f[15].split('|') : [],
          });
        }
        cache.__indexMeta = meta;
        return rows;
      });
      return cache.__index;
    },

    /** 商品详情桶（描述/规格/评分分布），桶号 = hash(sku) % 128 */
    pd: function (sku) {
      var b = RM.hash(String(sku)) % 128;
      return RM.data.cached('pd' + b, RM.config.dataBase + '/pd/' + b + '.json.gz').then(function (m) { return m[String(sku)] || null; });
    },
    /** 评论桶（懒加载，只在打开 Ulasan 标签时调用） */
    rv: function (sku) {
      var b = RM.hash(String(sku)) % 128;
      return RM.data.cached('rv' + b, RM.config.dataBase + '/rv/' + b + '.json.gz').then(function (m) { return m[String(sku)] || []; });
    },
    /** 按 id 取商品（先查索引；索引没有该 id 时返回 null） */
    byId: function (id) {
      return RM.data.index().then(function (rows) {
        for (var i = 0; i < rows.length; i++) if (rows[i].id === id) return rows[i];
        return null;
      });
    },
    /** 批量按 id 取商品（首页商品集合用；索引里顺序即原站顺序，这里按传入 id 顺序返回） */
    byIds: function (ids) {
      return RM.data.index().then(function (rows) {
        var map = Object.create(null);
        for (var i = 0; i < rows.length; i++) map[rows[i].id] = rows[i];
        var out = [];
        for (var j = 0; j < ids.length; j++) if (map[ids[j]]) out.push(map[ids[j]]);
        return out;
      });
    },
    /** 首页 banner 链接 → 站内路由（原站链接指向 blibli 各种页，这里一律映射成本站页面） */
    linkTarget: function (link) {
      if (!link) return '/katalog';
      var type = link.type || '';
      var value = String(link.value || '');
      if (type === 'CATALOG') {
        // 原站 banner 的 CATALOG 链接带 paramKey=sc 与 catalog 名 → 本站对应 Katalog 页
        return '/catalog?cat=' + encodeURIComponent(value);
      }
      if (type === 'PROMOTION' && value) {
        // 原站 PROMOTION 指向 blibli 的 merchant/promo tab → 本站映射成促销商品页或对应 Katalog
        var m = value.match(/merchant\/([^/?]+)\/([^?/]+)/);
        if (m && m[2] === RM.config.storeCode) return '/produk';
        if (m) return '/katalog';                       // 兄弟店（Farmers Market）→ 本站 Katalog 墙
      }
      return '/produk';
    },
  };

  /* =======================================================================
     05 img —— 图片（源站 CDN 热链，不落地二进制；medium 列表图 ↔ full 大图）
     ======================================================================= */
  RM.img = {
    /** 列表图（约 320px） */
    medium: function (u) { return String(u || '').replace(/\/catalog\/full\//, '/catalog/medium/'); },
    /** 大图（详情页图集用，路径换成 catalog/full/） */
    full: function (u) { return String(u || '').replace(/\/catalog\/medium\//, '/catalog/full/'); },
    /** 图集：同一张图给出 medium/full 两个版本（源站只有主图，图集按主图 + full 派生） */
    gallery: function (u) {
      var base = String(u || '');
      var out = [];
      var full = RM.img.full(base);
      out.push(full);
      // 源站图片文件名常见 _full01〜_full08；若主图带 _fullNN，尝试同目录不同序号（不存在时 onerror 兜底）
      var m = base.match(/^(.*?)(full\d{2})(.*)$/);
      if (m) {
        for (var i = 1; i <= 8; i++) {
          var n = 'full' + String(i).padStart(2, '0');
          if (n === m[2]) continue;
          out.push(RM.img.full(m[1] + n + m[3]));
        }
      }
      return out;
    },
    onError: function (el) {
      el.onerror = null;
      el.src = '/assets/placeholder.svg';
    },
  };

  /* =======================================================================
     06 cart —— 购物车
     存储：localStorage `rm_cart`（跨会话保留），结构 [{id,name,img,price,list,qty,brand,maxQty}]
     事件：任何变更后派发 window 'cart:change'
     服务端镜像：结账页把订单快照写进 cookie `rm_cart_srv` → Pages Function GET /api/cart 返回（契约 §5.2）
     ======================================================================= */
  var CART_KEY = 'rm_cart';
  RM.cart = {
    items: function () {
      var list = RM.store.get(CART_KEY, []);
      return Array.isArray(list) ? list.map(function (i) { i.qty = Math.max(1, Number(i.qty) || 1); return i; }) : [];
    },
    save: function (list) {
      RM.store.set(CART_KEY, list || []);
      window.dispatchEvent(new CustomEvent('cart:change'));
      return list;
    },
    add: function (p, qty) {
      qty = Math.max(1, Number(qty) || 1);
      var list = RM.cart.items();
      var hit = null;
      for (var i = 0; i < list.length; i++) if (list[i].id === p.id) hit = list[i];
      if (hit) hit.qty = Math.min(99, hit.qty + qty);
      else list.push({
        id: String(p.id), name: p.name,
        img: p.img || '', price: Number(p.price) || 0, list: Number(p.list || p.price) || 0,
        qty: qty, brand: p.brand || '', loc: p.loc || '',
      });
      RM.cart.save(list);
      RM.pixel.addToCart(p, qty);
      RM.toast('Ditambahkan ke Bag: ' + p.name.slice(0, 36));
      return list;
    },
    setQty: function (id, qty) {
      var list = RM.cart.items();
      qty = Number(qty) || 1;
      if (qty <= 0) return RM.cart.remove(id);
      for (var i = 0; i < list.length; i++) if (list[i].id === id) list[i].qty = Math.min(99, qty);
      return RM.cart.save(list);
    },
    remove: function (id) {
      var list = RM.cart.items().filter(function (i) { return i.id !== id; });
      return RM.cart.save(list);
    },
    clear: function () { return RM.cart.save([]); },
    count: function () { return RM.cart.items().reduce(function (n, i) { return n + i.qty; }, 0); },
    subtotal: function () { return RM.cart.items().reduce(function (n, i) { return n + i.price * i.qty; }, 0); },
    savings: function () {
      return RM.cart.items().reduce(function (n, i) { return n + Math.max(0, (i.list || i.price) - i.price) * i.qty; }, 0);
    },
    /** 结账页/成功页用：当前订单快照 */
    snapshot: function () {
      var items = RM.cart.items();
      var sub = RM.cart.subtotal();
      var ship = RM.config.freeShipping ? 0 : 0;
      return {
        items: items, subtotal: sub, shipping: ship, total: sub + ship,
        currency: RM.config.currency, created_at: Date.now(),
      };
    },
  };

  /* =======================================================================
     06b auth —— 会员（纯 cookie / localStorage，无需数据库）
     口径（按需求）：
       · 老用户登录：邮箱在账号表里 → **不校验密码，直接提示登录成功**，带出姓名/等级/积分/地址
       · 新邮箱首次登录：自动建号并登录
       · 注册：真校验（姓名 / 邮箱格式 / 手机 08xx 或 +62 / 密码 ≥6 / 两次一致 / 勾选条款）
     接口：Pages Functions `POST /api/customer/login|register|logout|update`、`GET /api/customer/me`
     离线兜底：Functions 不可用（纯静态预览）时自动落回本地存储，行为一致
     ======================================================================= */
  var ACC_KEY = 'rm_accounts', USER_KEY = 'rm_user', ORDER_KEY = 'rm_orders';
  function tierOf(points) {
    if (points >= 5000000) return 'Diamond';
    if (points >= 2000000) return 'Platinum';
    if (points >= 500000) return 'Gold';
    return 'Member baru';
  }
  RM.auth = {
    accounts: function () { return RM.store.get(ACC_KEY, []); },
    current: function () { var u = RM.store.get(USER_KEY, null); return (u && u.email) ? u : null; },
    /** 本地登录（与 /api/customer/login 同口径）：老用户免密成功，新邮箱自动建号 */
    loginLocal: function (email, password) {
      email = String(email || '').trim().toLowerCase();
      var list = RM.auth.accounts();
      var hit = null;
      for (var i = 0; i < list.length; i++) if (list[i].email === email) hit = list[i];
      var user;
      if (hit) { user = Object.assign({}, hit, { is_returning: true }); }
      else {
        user = {
          name: email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, function (c) { return c.toUpperCase(); }),
          email: email, phone: '', points: 0, tier: 'Member baru',
          joined: new Date().toISOString().slice(0, 10), addresses: [],
        };
      }
      user.points = user.points || 0;
      user.tier = user.tier || tierOf(user.points);
      list = list.filter(function (a) { return a.email !== email; }).concat([user]).slice(-8);
      RM.store.set(ACC_KEY, list);
      RM.store.set(USER_KEY, user);
      return { ok: true, is_returning: !!hit, user: user };
    },
    setUser: function (user) { RM.store.set(USER_KEY, user); return user; },
    logoutLocal: function () { RM.store.del(USER_KEY); return { ok: true }; },
    updateLocal: function (patch) {
      var user = RM.auth.current();
      if (!user) return { ok: false, error: 'Belum masuk.' };
      var merged = Object.assign({}, user, patch || {});
      if (patch && patch.address) {
        merged.addresses = (Array.isArray(user.addresses) ? user.addresses.slice(0, 7) : []).concat([patch.address]);
        delete merged.address;
      }
      RM.store.set(USER_KEY, merged);
      return { ok: true, user: merged };
    },
    /** 我的订单（结账成功后由 checkout.js 写入） */
    orders: function () { return RM.store.get(ORDER_KEY, []); },
    addOrder: function (o) {
      var list = RM.auth.orders();
      for (var i = 0; i < list.length; i++) if (list[i].order_number === o.order_number) return list;
      list.unshift(o);
      RM.store.set(ORDER_KEY, list.slice(0, 20));
      return list;
    },
  };
  RM.auth.ORDER_KEY = ORDER_KEY;

  /* =======================================================================
     07 pixel —— Facebook 标准事件
     触发点一览（与 README 第 5 节同表）：
       PageView          每次进入任意页面          RM.mount() 末尾
       ViewContent       打开商品详情页             site/assets/product.js
       AddToCart         加购 / 立即购买            RM.cart.add()
       InitiateCheckout  打开结账页                 site/assets/checkout.js → paint()
       Purchase          点提交订单 → 卡校验通过 → 验证屏弹起那一刻
                         监听 connector 派发的 'bp:modal-open' 事件（site/assets/checkout.js）
       Purchase 去重     hash(设备指纹|单号) 双写 localStorage + cookie，24h 内同单只打一次
     ======================================================================= */
  RM.pixel = (function () {
    var loaded = false;

    /** 占位 000…0 / 空 → 视为未配置：不注入脚本、不发请求、不报错 */
    function active() {
      var id = String(RM.config.fbPixelId || '');
      return /^[1-9]\d{5,}$/.test(id) && !/^0+$/.test(id);
    }
    function init() {
      if (loaded || !active()) return;
      loaded = true;
      /* eslint-disable */
      !(function (f, b, e, v, n, t, s) {
        if (f.fbq) return; n = f.fbq = function () { n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments); };
        if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0'; n.queue = [];
        t = b.createElement(e); t.async = !0; t.src = v; s = b.getElementsByTagName(e)[0]; s.parentNode.insertBefore(t, s);
      })(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      /* eslint-enable */
      window.fbq('init', RM.config.fbPixelId);
    }
    function track(name, params, opts) {
      init();
      if (!active() || typeof window.fbq !== 'function') return;
      if (opts && opts.eventID) window.fbq('track', name, params, { eventID: opts.eventID });
      else window.fbq('track', name, params);
    }

    /** 设备指纹（Purchase 去重用，不含任何个人身份信息） */
    function fingerprint() {
      var parts = [
        navigator.userAgent, navigator.language, screen.width + 'x' + screen.height,
        window.devicePixelRatio, navigator.hardwareConcurrency || 0, new Date().getTimezoneOffset(),
      ];
      try {
        var c = document.createElement('canvas'); c.width = 120; c.height = 30;
        var g = c.getContext('2d'); g.textBaseline = 'top'; g.font = '12px Arial'; g.fillStyle = '#f60'; g.fillText('ranch', 2, 2);
        parts.push(c.toDataURL().slice(-64));
      } catch (e) {}
      return String(RM.hash(parts.join('|')));
    }
    function seenKey(orderNo) { return 'rm_px_' + fingerprint() + '_' + (orderNo || 'nop'); }
    function firedAlready(orderNo) {
      var k = seenKey(orderNo);
      try { if (localStorage.getItem(k)) return true; } catch (e) {}
      return !!RM.cookie.get(k);
    }
    function markFired(orderNo) {
      var k = seenKey(orderNo);
      try { localStorage.setItem(k, '1'); } catch (e) {}
      RM.cookie.set(k, '1', 1);
    }

    return {
      state: function () { return { active: active(), pixelId: RM.config.fbPixelId }; },
      pageView: function () { track('PageView', {}); },
      viewContent: function (p) {
        track('ViewContent', {
          content_ids: [String(p.id)], content_name: p.name, content_type: 'product',
          value: p.price, currency: RM.config.currency,
        });
      },
      addToCart: function (p, qty) {
        track('AddToCart', {
          content_ids: [String(p.id)], content_name: p.name, content_type: 'product',
          contents: [{ id: String(p.id), quantity: qty || 1, item_price: p.price }],
          value: p.price * (qty || 1), currency: RM.config.currency,
        });
      },
      initiateCheckout: function (items, total) {
        track('InitiateCheckout', {
          content_ids: (items || []).map(function (i) { return String(i.id); }),
          contents: (items || []).map(function (i) { return { id: String(i.id), quantity: i.qty, item_price: i.price }; }),
          content_type: 'product',
          num_items: (items || []).reduce(function (n, i) { return n + i.qty; }, 0),
          value: total, currency: RM.config.currency,
        });
      },
      /** 标准 Purchase：在「提交订单 → 验证屏弹起」那一刻打；同单号只打一次 */
      purchase: function (order) {
        order = order || {};
        if (!order.order_number) return false;
        if (firedAlready(order.order_number)) return false;
        var items = order.items || [];
        var eventID = 'purchase_' + order.order_number;
        track('Purchase', {
          value: order.total, currency: order.currency || RM.config.currency,
          content_type: 'product',
          content_ids: items.map(function (i) { return String(i.id || i.name); }),
          contents: items.map(function (i) { return { id: String(i.id || i.name), quantity: i.qty, item_price: i.price }; }),
          num_items: items.reduce(function (n, i) { return n + (i.qty || 1); }, 0),
          order_id: order.order_number,
        }, { eventID: eventID });
        markFired(order.order_number);
        return true;
      },
    };
  })();

  /* =======================================================================
     08 search —— 本地全量检索（17,220 件全部在浏览器里，多词包含匹配）
     ======================================================================= */
  RM.search = {
    /** 归一化：小写 + 去标点/多余空格（印尼语商品名里常见 "&"、"()"、".-"） */
    norm: function (s) {
      return String(s || '').toLowerCase()
        .replace(/[^a-z0-9\u00a0-\u00ff ]+/g, ' ')
        .replace(/\s+/g, ' ').trim();
    },
    /** 打分：命中词数越多越前；命中「商品名」权重高于命中品牌/类目/Katalog 名；
     *  权重高的原因：源站店铺里很多活动词（USDA / Histeria / Promo Christmas）只出现在
     *  Katalog 名或类目名里，不在商品名里 —— 只匹配名字的话搜 "usda" 会空手而归（实测踩过）。 */
    score: function (row, terms) {
      if (!row.__hay) {
        row.__hay = RM.search.norm([row.name, row.brand, (row.cats || []).join(' '), (row.tx || []).join(' '), (row.tags || []).join(' '), row.badges || ''].join(' '));
        row.__name = RM.search.norm(row.name);
      }
      var hits = 0, nameHits = 0;
      for (var i = 0; i < terms.length; i++) {
        if (row.__name.indexOf(terms[i]) >= 0) { nameHits++; hits++; }
        else if (row.__hay.indexOf(terms[i]) >= 0) hits++;
      }
      if (!hits) return 0;
      var bonus = row.__name.indexOf(terms[0]) >= 0 ? 8 : (row.__hay.indexOf(terms[0]) >= 0 ? 3 : 0);
      return hits * 10 + nameHits * 6 + bonus + Math.min(6, Math.log10(1 + (row.sold || 0)));
    },
    /** 检索入口：rows / 查询串 / 结构化筛选 → 结果数组 */
    run: function (rows, q, opt) {
      opt = opt || {};
      var terms = RM.search.norm(q).split(' ').filter(Boolean);
      var out = rows;
      if (terms.length) {
        var scored = [];
        for (var i = 0; i < out.length; i++) {
          var s = RM.search.score(out[i], terms);
          if (s > 0) { out[i]._s = s; scored.push(out[i]); }
        }
        out = scored;
        if (!opt.sort || opt.sort === 'relevance') {
          out.sort(function (a, b) { return (b._s || 0) - (a._s || 0); });
          return out;
        }
      }
      return out;
    },
    /** 排序（源站 5 种：Terlaris / Termurah / Termahal / Terpopuler / Rating） */
    sort: function (rows, key) {
      var k = key || 'best';
      var by = {
        best: function (a, b) { return (b.sold || 0) - (a.sold || 0); },
        cheap: function (a, b) { return a.price - b.price; },
        exp: function (a, b) { return b.price - a.price; },
        popular: function (a, b) { return (b.rc || 0) - (a.rc || 0); },
        rating: function (a, b) { return (b.rating || 0) - (a.rating || 0) || (b.rc || 0) - (a.rc || 0); },
      }[k] || function (a, b) { return (b.sold || 0) - (a.sold || 0); };
      return rows.slice().sort(by);
    },
  };

  /* =======================================================================
     09 ui —— 头部 / 巨型菜单 / 页脚 / 移动底栏 / 商品卡 / banner 轮播
     ======================================================================= */

  /** 站内商品链接：与源站一致的语义 /p/<slug>/ps--<id> */
  RM.url = {
    product: function (p) { return '/p/' + (p.slug || String(p.id)) + '/ps--' + p.id; },
    catalog: function (name) { return '/catalog?cat=' + encodeURIComponent(name); },
    category: function (v) { return '/c?c=' + encodeURIComponent(v); },
    search: function (q) { return '/search?q=' + encodeURIComponent(q || ''); },
    store: function () { return '/store'; },
  };

  /** 商品卡（与源站一致：方图 + 折扣角标 + 名称 2 行 + 价格/划线/折扣 + 标签 + 评分·已售 + 位置 + 加购 +） */
  RM.ui = {
    /** SVG 图标集（内联，避免额外请求；也避免 CSP 里出现外部域） */
    icon: {
      search: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.6-3.6"/></svg>',
      cart: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 4h2l2.4 12.2A2 2 0 0 0 9.4 18h8.3a2 2 0 0 0 2-1.6L21 8H6"/><circle cx="10" cy="21" r="1.4"/><circle cx="18" cy="21" r="1.4"/></svg>',
      bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 15v-4a6 6 0 1 0-12 0v4l-2 3h16z"/><path d="M10 21h4"/></svg>',
      pin: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/></svg>',
      chat: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 1 1-3.2-6.4L21 4v8z"/></svg>',
      store: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 7h16v13H4z"/><path d="M2 7l2-4h16l2 4"/><path d="M9 20v-6h6v6"/></svg>',
      user: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.6-4 4.6-6 8-6s6.4 2 8 6"/></svg>',
      grid: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h16M4 12h16M4 18h16"/></svg>',
      share: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="2.5"/><circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="19" r="2.5"/><path d="M8.2 10.8l7.6-4.4M8.2 13.2l7.6 4.4"/></svg>',
      home: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/></svg>',
      back: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M15 5l-7 7 7 7"/></svg>',
      check: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3"><path d="M5 13l4 4L19 7"/></svg>',
      star: '<svg width="13" height="13" viewBox="0 0 24 24" fill="#f5a623"><path d="M12 2l3 6.3 7 1-5 4.9 1.2 7L12 18l-6.2 3.2L7 14.2 2 9.3l7-1z"/></svg>',
    },

    /** 价格块（现价 + 划线原价）。
     *  折扣**不在价格行内重复显示** —— 源站卡片把折扣做成图片左上角的红色角标（.pdisc），
     *  价格行只有「现价 + 划线原价」；塞进 -N% 文字会在 6 列网格里被 nowrap 截断（实测踩过）。 */
    priceHtml: function (p) {
      var h = '<span>' + RM.fmt.rp(p.price) + '</span>';
      if (p.list && p.list > p.price) h += '<s>' + RM.fmt.rp(p.list) + '</s>';
      return h;
    },

    /** 热销专区商品卡（首页 Hot Deal 用）：折扣角标 + 大图 + 名称 + 现价/划线 + 星级·已售 +
     *  **真实评论引用**（没有文字评论就不显示，不编造）+ 直接加购。
     *  样式复用 base.css 的 .hot-card 一套（卡片、角标、价格、引用块都在），仅品牌色在 15.x 段覆盖。 */
    hotCard: function (it) {
      var href = '/p/' + (it.slug || it.id) + '/ps--' + it.id;
      var stars = '';
      var full = Math.round(Number(it.rating) || 0);
      for (var s = 0; s < 5; s++) stars += s < full ? '★' : '☆';
      var med = RM.img.medium(it.img), big = RM.img.full(it.img);
      var quote = it.quote
        ? '<div class="quote"><span class="q-st">' + esc(stars) + '</span>' +
            '<span class="q-t">' + esc(it.quote.t) + '</span>' +
            '<span class="q-u">' + esc(it.quote.u) + (it.quote.d ? ' · ' + esc(RM.fmt.date(it.quote.d)) : '') + '</span></div>'
        : '<div class="quote empty-q">Belum ada ulasan tertulis</div>';
      return '<div class="hot-card" data-card="' + esc(it.id) + '">' +
        '<a class="thumb" href="' + href + '">' +
          '<span class="hot-badge">-' + (it.discount || 40) + '%</span>' +
          '<img src="' + esc(med) + '" srcset="' + esc(med) + ' 1x, ' + esc(big) + ' 2x" alt="' + esc(it.name) + '" loading="lazy" decoding="async" onerror="RM.img.onError(this)">' +
        '</a>' +
        '<a class="nm" href="' + href + '">' + esc(it.name) + '</a>' +
        '<div class="pr"><b>' + RM.fmt.rp(it.price) + '</b><s>' + RM.fmt.rp(it.list) + '</s></div>' +
        '<div class="rate"><span class="st">' + stars + '</span><b>' + (Number(it.rating) || 0).toFixed(1) + '</b>' +
          (it.sold ? '<span class="mo">· Terjual ' + RM.fmt.short(it.sold) + '</span>' : '') + '</div>' +
        quote +
        '<button class="btn hot-add" type="button" data-add="' + esc(it.id) + '" data-price="' + Number(it.price) + '" data-list="' + Number(it.list) + '">Tambah ke Bag</button>' +
        '</div>';
    },

    /** 商品卡（首页/列表/搜索共用；卡片内所有可点区域都真跳转） */
    pcard: function (p, opts) {
      opts = opts || {};
      var href = RM.url.product(p);
      var badge = '';
      if (p.discount) badge = '<div class="pdisc">-' + p.discount + '%</div>';
      var labels = '';
      var tags = p.tags || [];
      var lbl = [];
      if (tags.indexOf('FREE_SHIPPING') >= 0) lbl.push('<span class="lbl green">Gratis ongkir</span>');
      if (p.badges && p.badges.length) lbl.push('<span class="lbl orange">' + esc(p.badges[0]) + '</span>');
      if (lbl.length) labels = '<div class="labels">' + lbl.join('') + '</div>';
      var rate = p.rating ? ('<span class="rate">' + RM.ui.icon.star + ' <b>' + p.rating.toFixed(1) + '</b></span>') : '';
      var sold = p.sold ? ('<span class="dot"></span><span class="sold">Terjual ' + RM.fmt.short(p.sold) + '</span>') : '';
      var meta = (rate || sold) ? '<div class="meta">' + rate + sold + '</div>' : '';
      var loc = p.loc ? '<div class="loc">' + esc(p.loc) + '</div>' : '';
      var quick = opts.noAdd ? '' : '<button class="pquick" type="button" data-add="' + esc(p.id) + '" aria-label="Tambah ke Bag">+</button>';
      /* 图片清晰度：源站只有两档图 —— catalog/medium（380×380）与 catalog/full（1280×1280）。
         卡片格子在桌面约 190px、手机约 170px，所以：
           · src     = medium（1x / 普通屏刚好 2 倍像素，够清晰）
           · srcset  = full 2x（高分屏/Retina 由浏览器自动挑 1280 的大图，不再糊）
         这样普通屏不浪费流量，高分屏一定拿到大图。 */
      var med = RM.img.medium(p.img), big = RM.img.full(p.img);
      return '<a class="pcard" href="' + href + '" data-card="' + esc(p.id) + '">' +
        '<div class="thumb">' + badge +
        '<img src="' + esc(med) + '" srcset="' + esc(med) + ' 1x, ' + esc(big) + ' 2x" alt="' + esc(p.name) + '" loading="lazy" decoding="async" onerror="RM.img.onError(this)">' +
        quick + '</div>' +
        '<div class="name">' + esc(p.name) + '</div>' +
        '<div class="price">' + RM.ui.priceHtml(p) + '</div>' +
        labels + meta + loc +
        '</a>';
    },

    /** 头部（**官网版**：左上角品牌官方 logo；去掉了源站 blibli 的头部框架）
     *  版式度量仍与源站一致（主条 72px / 搜索 40px / 圆钮 40px），只换品牌与文案。
     *  顶部条 = Ranch Market 自己的入口（Tentang kami / Customer Care / Promo & Event / Produk / RANCH Member）
     *  —— 这些都是品牌官网（ranchmarket.co.id）上真实存在的栏目，不再出现 blibli 的栏目。 */
    header: function (opts) {
      opts = opts || {};
      var user = RM.auth && RM.auth.current ? RM.auth.current() : null;
      var cartN = RM.cart.count();
      var uname = user ? esc(user.name || user.email || 'Akun') : '';
      var actions = '';
      actions += '<button class="icon-btn bell" type="button" aria-label="Notifikasi">' + RM.ui.icon.bell + '<span class="dot"></span></button>';
      actions += '<a class="icon-btn cart" href="/cart" aria-label="Keranjang">' + RM.ui.icon.cart +
        (cartN ? '<span class="cart-count" id="cart-count">' + cartN + '</span>' : '<span class="cart-count" id="cart-count" style="display:none">0</span>') + '</a>';
      if (user) {
        actions += '<a class="header-user" href="/account"><span class="av">' + esc((uname || 'R').slice(0, 1).toUpperCase()) + '</span><span>' + uname + '</span></a>';
      } else {
        actions += '<a class="btn-auth" href="/login">Masuk</a><a class="btn-auth solid" href="/register">Daftar</a>';
        actions += '<a class="m-login" href="/login">' + RM.ui.icon.user + '<span>Masuk</span></a>';
      }
      return '' +
        '<div class="topbar"><div class="wrap">' +
          '<a href="/store">' + RM.ui.icon.store + ' Tentang kami</a>' +
          '<span class="sep"></span><a href="/policy?slug=faq">' + RM.config.supportLabel + '</a>' +
          '<span class="sep"></span><a href="/voucher">Promo &amp; Event</a>' +
          '<span class="sep"></span><a href="/account">RANCH Member</a>' +
          '<span class="sep"></span><a href="/account">Pesanan saya</a>' +
        '</div></div>' +
        '<div class="header-main wrap">' +
          '<a class="logo" href="/" aria-label="Ranch Market">' +
            '<img class="logo-img" src="/assets/logo-ranch.png" alt="Ranch Market — it\'s a balanced life">' +
            '<img class="logo-mark" src="/assets/logo-ranch-round.png" alt="Ranch Market">' +
          '</a>' +
          '<button class="m-scan" type="button" aria-label="Kategori">' + RM.ui.icon.grid + '</button>' +
          '<div class="search">' +
            '<form id="search-form" action="/search" method="get" role="search">' +
              '<input id="q" name="q" type="search" autocomplete="off" placeholder="Cari produk, brand, atau kategori di Ranch Market" value="' + esc(opts.q || '') + '">' +
              '<button class="go" type="submit" aria-label="Cari">' + RM.ui.icon.search + '</button>' +
            '</form>' +
            '<div class="search-sug" id="sug" hidden></div>' +
          '</div>' +
          '<div class="header-actions">' + actions + '</div>' +
        '</div>' +
        '<div class="m-address wrap"><a href="/store">' + RM.ui.icon.pin + ' Ambil di toko <b id="hdr-pickup">Ranch Market Kemayoran Menara Jakarta</b></a></div>' +
        '<nav class="header-nav wrap">' +
          '<button class="nav-cat" id="nav-cat" type="button">' + RM.ui.icon.grid + ' Kategori</button>' +
          '<div class="links">' +
            '<a href="/produk">Produk</a>' +
            '<a href="/katalog">Katalog</a>' +
            '<a href="/voucher">Promo &amp; Event</a>' +
            '<a href="/store">Lokasi toko</a>' +
            '<a href="/policy?slug=faq">Bantuan</a>' +
          '</div>' +
          '<div class="right"><span id="hdr-rating">Rating 4.8 · 55,8 rb ulasan</span></div>' +
          '<div class="mega" id="mega" hidden><div class="wrap mega-inner" id="mega-inner"></div></div>' +
        '</nav>';
    },

    /** 巨型菜单内容：左栏 = 23 个官方一级类目（带官方类目图），右栏 = 其 L2 子类目（同样带图）
     *  源站店铺页的「Kategori」菜单就长这样，本站只是把类目图换成官方 200×200 的清晰图。 */
    mega: function (cats, catalogs) {
      var roots = (cats && cats.roots) || [];
      var html = '<div class="mega-roots">';
      for (var i = 0; i < roots.length; i++) {
        var r = roots[i];
        html += '<a href="' + RM.url.category(r.value) + '" data-root="' + i + '" class="' + (i === 0 ? 'on' : '') + '">' +
          (r.image ? '<img src="' + esc(r.image) + '" alt="" width="22" height="22" loading="lazy" onerror="RM.img.onError(this)">' : '') +
          esc(r.label) +
          '<span class="num" style="margin-left:auto;color:var(--muted-2);font-size:11px">' + RM.fmt.num(r.count) + '</span></a>';
      }
      html += '</div><div class="mega-panels">';
      for (var j = 0; j < roots.length; j++) {
        var rr = roots[j];
        html += '<div class="mega-panel ' + (j === 0 ? 'on' : '') + '" data-panel="' + j + '">' +
          '<h4>' + esc(rr.label) + '</h4>' +
          '<div class="cat-tiles-official" style="grid-template-columns:repeat(6,minmax(0,1fr));gap:8px">';
        for (var k = 0; k < (rr.children || []).length; k++) {
          var c = rr.children[k];
          html += '<a href="' + RM.url.category(c.value) + '" style="padding:8px 6px">' +
            '<span class="ci" style="width:56px;height:56px">' +
            (c.image ? '<img src="' + esc(c.image) + '" alt="" loading="lazy" onerror="RM.img.onError(this)">'
                     : '<span class="ph">' + esc((c.label || '?').slice(0, 1).toUpperCase()) + '</span>') +
            '</span><span class="cl">' + esc(c.label) + '</span>' +
            '<span class="cn">' + RM.fmt.num(c.count) + ' produk</span></a>';
        }
        html += '</div></div>';
      }
      html += '</div>';
      return html;
    },

    /** 移动端底栏（源站手机版 5 项 57px） */
    mtab: function () {
      var n = RM.cart.count();
      return '<nav class="mtab">' +
        '<a href="/" class="' + (location.pathname === '/' ? 'on' : '') + '">' + RM.ui.icon.home + '<span>Beranda</span></a>' +
        '<a href="/katalog">' + RM.ui.icon.grid + '<span>Katalog</span></a>' +
        '<a href="/cart"><span class="b">' + RM.ui.icon.cart + (n ? '<span class="cnt">' + n + '</span>' : '') + '</span><span>Bag</span></a>' +
        '<a href="/account">' + RM.ui.icon.store + '<span>Pesanan</span></a>' +
        '<a href="/account">' + RM.ui.icon.user + '<span>Akun</span></a>' +
        '</nav>';
    },

    /** 页脚（**官网版**：栏目照品牌官网 ranchmarket.co.id 的真实结构，
     *  不再出现 blibli 的栏目；五列 + 支付/配送手风琴 + 版权行） */
    footer: function (store) {
      var s = store || {};
      return '<div class="wrap">' +
        '<div class="footer-brand"><img src="/assets/logo-ranch.png" alt="Ranch Market" style="height:34px">' +
          '<div style="margin-left:10px">' +
            '<b>' + esc(s.name || 'Ranch Market') + '</b><br>' + esc(s.province || 'DKI Jakarta') + ' · Jam buka ' + esc(s.openHour || '09.00') + '–' + esc(s.closeHour || '22.00') + ' WIB' +
          '</div></div>' +
        '<div class="footer-cols">' +
          '<div><h5>Bantuan</h5><a href="/policy?slug=faq">FAQ</a><a href="/policy?slug=pengiriman">Pengiriman</a><a href="/policy?slug=pembayaran">Pembayaran</a><a href="/policy?slug=retur">Pengembalian</a><a href="/policy?slug=garansi">Garansi</a></div>' +
          '<div><h5>Tentang Ranch Market</h5><a href="/store">Story &amp; Quality</a><a href="/store">Store Location</a><a href="/policy?slug=tentang">Company Information</a><a href="/policy?slug=terms">Syarat &amp; Ketentuan</a><a href="/policy?slug=privasi">Kebijakan Privasi</a></div>' +
          '<div><h5>Produk</h5><a href="/c?c=L1-1">Fresh Products</a><a href="/c?c=L1-2">Daging &amp; Seafood</a><a href="/c?c=L1-7">Dairy &amp; Frozen</a><a href="/katalog">Private Label &amp; Katalog</a><a href="/voucher">Promo &amp; Event</a></div>' +
          '<div><h5>Belanja</h5><a href="/produk">Semua produk</a><a href="/katalog">Katalog</a><a href="/voucher">Voucher</a><a href="/cart">Keranjang</a><a href="/account">Pesanan saya</a></div>' +
          '<div><h5>RANCH Member &amp; Ikuti kami</h5><a href="/login">Masuk / RANCH Member</a><a href="/register">Daftar anggota</a><a href="/store">Instagram</a><a href="/store">Facebook</a><a href="/store">Tips &amp; Recipe</a></div>' +
        '</div>' +
        '<div class="footer-acc">' +
          '<details><summary>Metode pembayaran</summary><div class="in">Kartu Kredit / Debit (Visa · Mastercard · JCB · Amex) · Virtual Account · Paylater · E-wallet. <b>COD tidak tersedia.</b></div></details>' +
          '<details><summary>Pengiriman &amp; Ambil di toko</summary><div class="in">Gratis ongkir untuk seluruh produk Ranch Market. Bisa juga ambil sendiri di 20 gerai Ranch Market (Click &amp; Collect) — gratis, siap diambil hari ini.</div></details>' +
          '<details><summary>Pengembalian</summary><div class="in">Barang segar &amp; dingin: klaim maksimal 24 jam setelah diterima. Barang non-segar: 7 hari sesuai S&amp;K.</div></details>' +
          '<details><summary>Voucher &amp; promo</summary><div class="in">Voucher Ranch Market berlaku di gerai dan di situs ini. Satu pesanan satu voucher. Syarat minimum transaksi lihat detail voucher.</div></details>' +
        '</div>' +
        '<div class="footer-bottom">© ' + new Date().getFullYear() + ' Ranch Market — it&rsquo;s a balanced life · ' +
          esc(s.name || 'Ranch Market') + ' · Harga mengikuti harga resmi di gerai · <span title="versi build">v' + esc(RM.build) + '</span></div>' +
      '</div>';
    },

    /** banner 轮播装配（自动播放 5s、箭头、圆点、触摸滑动；单张时静置不轮播） */
    mountBanner: function (root) {
      RM.$$('.banner-carousel', root).forEach(function (box) {
        var track = RM.$('.track', box);
        if (!track) return;
        var slides = RM.$$('.slide', track);
        if (slides.length < 2) { var nav = RM.$('.nav', box), dots = RM.$('.dots', box); if (nav) nav.remove(); if (dots) dots.remove(); return; }
        var idx = 0, timer;
        function go(i) {
          idx = (i + slides.length) % slides.length;
          track.style.transform = 'translateX(' + (-idx * 100) + '%)';
          RM.$$('.dots button', box).forEach(function (b, k) { b.classList.toggle('on', k === idx); });
        }
        RM.$$('.nav button', box).forEach(function (b) { b.addEventListener('click', function (e) { e.preventDefault(); go(idx + (b.dataset.dir === 'prev' ? -1 : 1)); restart(); }); });
        RM.$$('.dots button', box).forEach(function (b, k) { b.addEventListener('click', function (e) { e.preventDefault(); go(k); restart(); }); });
        // 触摸滑动
        var x0 = null;
        box.addEventListener('touchstart', function (e) { x0 = e.touches[0].clientX; }, { passive: true });
        box.addEventListener('touchend', function (e) {
          if (x0 == null) return;
          var dx = e.changedTouches[0].clientX - x0;
          if (Math.abs(dx) > 40) { go(idx + (dx < 0 ? 1 : -1)); restart(); }
          x0 = null;
        }, { passive: true });
        function restart() { clearInterval(timer); timer = setInterval(function () { go(idx + 1); }, 5000); }
        go(0); restart();
      });
    },

    /** 横滑行左右箭头（源站商品集合区块的 < > ） */
    mountRows: function (root) {
      RM.$$('.pset', root).forEach(function (sec) {
        var row = RM.$('.row', sec);
        var btns = RM.$$('.row-arrow', sec);
        btns.forEach(function (b) {
          b.addEventListener('click', function () {
            var d = b.dataset.dir === 'prev' ? -1 : 1;
            row.scrollBy({ left: d * Math.round(row.clientWidth * 0.8), behavior: 'smooth' });
          });
        });
      });
    },
  };

  /* =======================================================================
     10 mount —— 页面装配入口
     每个页面 JS 第一行调用 RM.mount()，得到：头部、页脚、移动底栏、购物车角标、
     巨菜单（懒加载类目数据）、搜索联想、加购事件委托、PageView
     ======================================================================= */
  RM.mount = function (opts) {
    opts = opts || {};
    var head = document.getElementById('site-header');
    if (head) head.innerHTML = RM.ui.header({ q: (new URLSearchParams(location.search)).get('q') || '' });
    var foot = document.getElementById('site-footer');
    if (foot) {
      // 页脚需要店铺信息（异步，拿不到也用默认文案，不影响契约）
      RM.data.store().then(function (s) { foot.className = 'footer'; foot.innerHTML = RM.ui.footer(s); })
        .catch(function () { foot.className = 'footer'; foot.innerHTML = RM.ui.footer(null); });
    }
    if (!document.querySelector('.mtab')) {
      var t = document.createElement('div');
      t.innerHTML = RM.ui.mtab();
      document.body.appendChild(t.firstChild);
    }
    RM.mount.paintCart();

    /* 巨菜单：点击 Kategori 打开，懒加载类目树 */
    var navCat = RM.$('#nav-cat'), mega = RM.$('#mega');
    if (navCat && mega) {
      var loaded = false;
      navCat.addEventListener('click', function (e) {
        e.preventDefault();
        var open = !mega.hidden;
        mega.hidden = open;
        if (open || loaded) return;
        loaded = true;
        Promise.all([RM.data.categories(), RM.data.catalogs()]).then(function (r) {
          RM.$('#mega-inner').innerHTML = RM.ui.mega(r[0], r[1]);
          RM.$$('.mega-roots a').forEach(function (a) {
            a.addEventListener('mouseenter', function () {
              RM.$$('.mega-roots a').forEach(function (x) { x.classList.remove('on'); });
              a.classList.add('on');
              var i = a.dataset.root;
              RM.$$('.mega-panel').forEach(function (p) { p.classList.toggle('on', p.dataset.panel === i); });
            });
          });
        }).catch(function () {});
      });
      document.addEventListener('click', function (e) { if (!mega.contains(e.target) && e.target !== navCat && !navCat.contains(e.target)) mega.hidden = true; });
    }

    /* 搜索联想：本地索引里取前 8 条（防抖 200ms，符合「不做 >300ms 防抖」的契约要求） */
    var qi = RM.$('#q'), sug = RM.$('#sug');
    if (qi && sug) {
      var run = RM.debounce(function () {
        var v = qi.value.trim();
        if (v.length < 2) { sug.hidden = true; sug.innerHTML = ''; return; }
        RM.data.index().then(function (rows) {
          var hits = RM.search.run(rows, v).slice(0, 8);
          if (!hits.length) { sug.hidden = true; sug.innerHTML = ''; return; }
          sug.innerHTML = '<div class="h">Produk di Ranch Market</div>' + hits.map(function (p) {
            return '<a href="' + RM.url.product(p) + '"><img src="' + esc(RM.img.medium(p.img)) + '" alt="" onerror="RM.img.onError(this)">' +
              '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(p.name) + '</span>' +
              '<span class="p">' + RM.fmt.rp(p.price) + '</span></a>';
          }).join('');
          sug.hidden = false;
        }).catch(function () {});
      }, 200);
      qi.addEventListener('input', run);
      qi.addEventListener('focus', run);
      document.addEventListener('click', function (e) { if (!sug.contains(e.target) && e.target !== qi) sug.hidden = true; });
    }
    // 回车直接走 /search（表单原生提交，不带 SP）
    var sf = RM.$('#search-form');
    if (sf) sf.addEventListener('submit', function (e) { /* 原生提交到 /search，不拦截 */ });

    /* 加购：事件委托（列表页/首页/搜索页共用；卡片内的 + 不跳转）
       注意：用**冒泡阶段**监听（第三个参数省略 = capture:false）。
       契约 §4.2 明确禁止「document 捕获阶段 click preventDefault」，
       冒泡阶段 preventDefault 同样能取消 <a> 的默认跳转，且不干扰面板验证层。 */
    document.addEventListener('click', function (e) {
      var btn = e.target.closest && e.target.closest('[data-add]');
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      var id = btn.getAttribute('data-add');
      /* 活动价：热销专区的按钮自带 data-price / data-list（活动价与划线价）。
         索引里的价格本来也已经按活动价写过（parse.mjs 同一处计算），这里再兜一层，
         保证「专区里看到的价 = 加购后的价」，不会出现两个价。 */
      var pPrice = Number(btn.getAttribute('data-price'));
      var pList = Number(btn.getAttribute('data-list'));
      RM.data.byId(id).then(function (p) {
        if (!p) return;
        var item = p;
        if (pPrice > 0) {
          item = {};
          for (var k in p) item[k] = p[k];
          item.price = pPrice;
          if (pList > 0) item.list = pList;
        }
        RM.cart.add(item, 1);
        RM.mount.paintCart();
      }).catch(function () {});
    });

    /* 自提点名称（头部地址行） */
    RM.data.store().then(function (s) {
      var el = RM.$('#hdr-pickup');
      if (el && s && s.pickup && s.pickup.selected) el.textContent = s.pickup.selected.name;
      var rt = RM.$('#hdr-rating');
      // 官网口径：头部右侧不再显示「店铺评分/卖家指标」，改成品牌自己的服务承诺
      if (rt) rt.textContent = (s && s.pickup && s.pickup.count ? RM.fmt.num(s.pickup.count) + ' gerai Ranch Market' : '20 gerai Ranch Market') + ' · Gratis ongkir';
      if (opts.onStore) opts.onStore(s);
    }).catch(function () {});

    window.addEventListener('cart:change', RM.mount.paintCart);
    RM.pixel.pageView();
    // 版本戳 + 像素状态打到 console：远程排查时一眼看出「哪一版、像素有没有配」
    try {
      var ps = RM.pixel.state();
      console.log('[rm] build ' + RM.build + ' · pixel ' + (ps.active ? ('aktif ' + ps.pixelId) : 'belum dikonfigurasi (placeholder)') + ' · ' + location.pathname);
    } catch (e) {}
  };

  RM.mount.paintCart = function () {
    var n = RM.cart.count();
    var el = RM.$('#cart-count');
    if (el) { el.textContent = n; el.style.display = n ? '' : 'none'; }
    RM.$$('.mtab .cnt').forEach(function (c) { c.textContent = n; });
  };

  /* =======================================================================
     11 fatal —— 兜底错误提示
     ★ 实测踩过的坑（用户反馈：选门店时整页变成错误页）：
       浏览器装了 MetaMask / 钱包类扩展时，扩展注入的脚本会在页面里抛
       `Failed to connect to MetaMask` 之类的 **unhandledrejection**；
       早期版本把它当成「数据加载失败」，直接调用 RM.showFatal 把整页内容替换成
       「Terjadi kesalahan saat memuat data: Failed to connect to MetaMask」——
       任何交互（例如选门店）都可能撞上。
     ★ 现在的口径：
       · 全局 handler **只记日志、绝不替换页面**；
       · 明确来自第三方（钱包/扩展）的报错直接忽略；
       · 页面级的「数据加载失败」由各页面模块自己的 catch 处理（空态 / 局部提示），
         需要整块提示时再显式调用 RM.showFatal(msg)。
     ======================================================================= */
  /** 第三方注入脚本（钱包扩展等）的报错特征：命中就完全不理它 */
  var FOREIGN_ERR = /metamask|ethereum|chrome-extension:\/\/|moz-extension:\/\/|safari-extension|webkit-masked-url|inpage|tronlink|coinbase|phantom|solana|walletconnect|keplr|okxwallet/i;
  function isForeignError(e) {
    try {
      var reason = e && e.reason;
      var msg = String((e && e.message) || (reason && reason.message) || reason || e || '');
      var stack = String((e && e.filename) || (reason && reason.stack) || '');
      return FOREIGN_ERR.test(msg) || FOREIGN_ERR.test(stack);
    } catch (x) { return true; }
  }

  RM.showFatal = function (msg) {
    var host = document.getElementById('pdp-root') || document.getElementById('cart-root') ||
      document.getElementById('order-root') || document.querySelector('main');
    if (!host || host.getAttribute('data-fatal') === '1') return;
    host.setAttribute('data-fatal', '1');
    host.innerHTML = '<div class="alert err" style="margin:24px 0">Terjadi kesalahan saat memuat data: ' + esc(msg) +
      '<br><small>Coba muat ulang halaman. Kalau tetap gagal, periksa koneksi ke /data/.</small></div>';
  };

  window.addEventListener('error', function (e) {
    if (isForeignError(e)) { console.warn('[rm] diabaikan（第三方脚本报错）：' + ((e && e.message) || '')); return; }
    console.warn('[rm] 页面脚本报错：' + ((e && e.message) || 'unknown'));   // 只记日志，不替换页面
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    if (isForeignError(e)) { console.warn('[rm] diabaikan（第三方脚本未处理拒绝）：' + ((r && r.message) || r || '')); return; }
    console.warn('[rm] 未处理的 Promise 拒绝：' + ((r && r.message) || r || 'unknown'));   // 只记日志
  });
})();
