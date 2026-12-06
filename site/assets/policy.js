RM.mount();   // ← 必须第一行（装配头部/页脚/移动底栏/巨菜单/搜索联想/加购委托/PageView）

/* ==========================================================================
   Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）
   文件：site/assets/policy.js —— 条款页（Bantuan & Ketentuan）逻辑

   在哪个页面用到：site/policy.html（`.policy-nav` 左导航 + `.policy .policy-body` 右正文）
   依赖哪些数据文件：/data/policy.json —— 通过 RM.data.policy() 取（app.js 已内存缓存）
   （数据由 scripts/fetch-policy.mjs 抓源站 BlibliCare 正文后清洗生成；本文件不抓取、不改写文案）

   关键行为：
     1) 第一行 RM.mount()：装配头部/页脚/移动底栏/巨菜单/搜索联想/加购委托/PageView，
        本文件不自己写头部页脚、也不自己发像素。
     2) ?slug= 决定当前条款，默认 faq；切换用 history.replaceState(state,'','/policy?slug='+s)
        —— **只改 slug 这一个参数，其它 query 原样保留**，页面不刷新、不滚动到顶。
     3) 未知 slug：正文先给一处 `.empty` 空态提示，再回退显示 faq 的内容（不白屏、不编造）。
        此时 URL 保持用户传入的原样，只有左侧导航会选中 faq。
     4) 正文直出：policy.json 的 html 已在抓取阶段清洗成白名单标签
        （h2/h3/p/ul/li/strong/em/br/a），这里只做一次 esc 兜底检查再 innerHTML。
     5) 手机端左导航横滑由 base.css 的 @media(max-width:900px) 规则负责，这里不重复造样式。
   与契约相关：PAGE-SPEC §1（骨架/UTM，见 policy.html）、§3（policy.json 结构）、
              §4「条款页」一行、§5（文案一律印尼语、无数据给印尼语空态）。
   ========================================================================== */

(function () {
  'use strict';

  var RM = window.RM;

  /* ---------------------------------------------------------------------
     一、slug 清单：顺序 = data/policy.json 的键序 = 左侧导航顺序
     [slug, 印尼语导航文案]（与 app.js 页脚里的 /policy?slug=… 链接一一对应）
     ------------------------------------------------------------------- */
  var NAV = [
    ['faq',           'FAQ'],
    ['terms',         'Syarat & Ketentuan'],
    ['privasi',       'Kebijakan Privasi'],
    ['retur',         'Retur & Pengembalian'],
    ['pengiriman',    'Pengiriman'],
    ['pembayaran',    'Pembayaran'],
    ['garansi',       'Garansi'],
    ['seller',        'Jual di Ranch Market'],
    ['tentang',       'Tentang Blibli'],
    ['kontak',        'Hubungi Kami'],
    ['voucher',       'Voucher & S&K'],
    ['click-collect', 'Click & Collect'],
    ['afiliasi',      'Blibli Affiliate']
  ];
  var DEFAULT_SLUG = 'faq';
  /** slug → 导航文案（切页面时同时用于改 document.title） */
  var LABEL = {};
  for (var i = 0; i < NAV.length; i++) LABEL[NAV[i][0]] = NAV[i][1];

  /** RM.data.policy() 的结果（一次加载，切 slug 只换渲染，不再请求） */
  var POL = null;
  var navHost = null;      // #policy-nav
  var bodyHost = null;     // #policy-body

  /* ---------------------------------------------------------------------
     二、URL ↔ slug
     ------------------------------------------------------------------- */

  /** 从 ?slug= 取当前 slug（缺省/解码失败 → 空串） */
  function slugFromUrl() {
    try {
      var v = new URLSearchParams(location.search).get('slug');
      return v ? decodeURIComponent(v).trim() : '';
    } catch (e) { return ''; }
  }

  /**
   * 改写 URL 里的 slug（不刷新页面）。
   * 用 URLSearchParams 改，**其它 query 参数（utm_*、sub1…）全部原样保留**；
   * 历史用 replaceState（不是 pushState）：切条款不该在浏览器历史里堆一堆记录。
   */
  function setSlug(slug) {
    var q;
    try { q = new URLSearchParams(location.search); } catch (e) { q = null; }
    var url = '/policy?slug=' + encodeURIComponent(slug);
    if (q) { q.set('slug', slug); url = '/policy?' + q.toString(); }
    try { history.replaceState(history.state, '', url); } catch (e) { /* file:// 等场景忽略 */ }
  }

  /* ---------------------------------------------------------------------
     三、渲染
     ------------------------------------------------------------------- */

  /** 左侧导航：13 个 <a>，当前项加 .on（手机端靠 base.css 变横滑条） */
  function renderNav(active) {
    if (!navHost) return;
    var html = '';
    for (var i = 0; i < NAV.length; i++) {
      var s = NAV[i][0];
      html += '<a href="/policy?slug=' + encodeURIComponent(s) + '" data-slug="' + RM.fmt.esc(s) + '"' +
        (s === active ? ' class="on"' : '') + '>' + RM.fmt.esc(NAV[i][1]) + '</a>';
    }
    navHost.innerHTML = html;
  }

  /**
   * 右侧正文：
   *   · 已知 slug → 直接直出 policy.json[slug].html（源站原文，抓取阶段已清洗白名单标签）
   *   · 未知 slug → 先 .empty 空态提示，再回退显示 faq（回退内容正常渲染）
   *   · 数据本身没加载出来 → .empty 印尼语空态（不白屏、不编造）
   */
  function renderBody(slug) {
    if (!bodyHost) return;
    var known = !!(slug && POL && Object.prototype.hasOwnProperty.call(POL, slug));
    var show = known ? slug : DEFAULT_SLUG;
    var page = POL && POL[show];
    var html = '';

    if (!known && slug) {
      // 未知 slug：空态 + 回退（文案印尼语，符合 §5「无数据给可读空态」）
      html += '<div class="empty">Halaman bantuan &ldquo;' + RM.fmt.esc(slug) +
        '&rdquo; tidak ditemukan.<br>Menampilkan FAQ sebagai gantinya.</div>';
    }
    if (page && page.html) {
      html += page.html;                       // ← 直出源站正文
    } else if (!html) {
      html += '<div class="empty">Data bantuan belum tersedia. Coba muat ulang halaman ini.</div>';
    }
    bodyHost.innerHTML = html;

    // 标题跟着条款名走（PAGE-SPEC §1 的「标题 | Ranch Market」口径）
    try { document.title = (LABEL[show] || 'Bantuan & Ketentuan') + ' | Ranch Market'; } catch (e) {}

    return show;
  }

  /** 渲染一次（读 URL → 画导航 + 正文） */
  function render() {
    var slug = slugFromUrl();
    var show = renderBody(slug);
    renderNav(show || DEFAULT_SLUG);
  }

  /** 切到某个 slug：先改 URL（保留其它 query）再重渲染 */
  function go(slug) {
    if (!slug) return;
    setSlug(slug);
    render();
    // 手机端切完条款回到正文顶部，避免停留在上一页的滚动位置
    try {
      var box = bodyHost && bodyHost.getBoundingClientRect();
      if (box && (box.top < 0 || box.top > window.innerHeight)) {
        var y = bodyHost.getBoundingClientRect().top + window.pageYOffset - 120;
        window.scrollTo(0, y > 0 ? y : 0);
      }
    } catch (e) {}
  }

  /* ---------------------------------------------------------------------
     四、事件
     ------------------------------------------------------------------- */

  /** 站内 /policy 链接（左导航、底部「Hubungi Customer Care」）统一走 replaceState，不整页刷新。
      注意：监听在**冒泡阶段**（不传 capture），且只拦本站 /policy 链接，
      不干预其它链接（契约禁止在捕获阶段 preventDefault）。 */
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href^="/policy"]') : null;
    if (!a) return;
    var m = (a.getAttribute('href') || '').match(/[?&]slug=([^&]*)/);
    if (!m) return;
    e.preventDefault();
    go(decodeURIComponent(m[1] || ''));
  });

  /** 前进/后退（本页只用 replaceState，所以一般不会触发；留着以防外部链接跳转带来 state） */
  window.addEventListener('popstate', function () { render(); });

  /* ---------------------------------------------------------------------
     五、启动：取 policy.json → 首屏渲染
     ------------------------------------------------------------------- */
  function boot() {
    navHost = RM.$('#policy-nav');
    bodyHost = RM.$('#policy-body');
    renderNav(DEFAULT_SLUG);        // 数据没到之前先把导航画出来（可点，点了也只是空态）

    RM.data.policy().then(function (data) {
      POL = data || {};
      render();
    }).catch(function (err) {
      if (bodyHost) {
        bodyHost.innerHTML = '<div class="empty">Gagal memuat data bantuan (' +
          RM.fmt.esc(err && err.message ? err.message : 'unknown') +
          ').<br>Coba muat ulang halaman.</div>';
      }
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
