/* ==========================================================================
   Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）
   文件：site/assets/voucher.js —— 店铺券页（/voucher）逻辑

   · 用在哪个页面：site/voucher.html

   · 依赖的数据 / 接口（全部来自 site/assets/app.js，本文件不改 app.js）：
       RM.mount()        装配头部 / 页脚 / 移动底栏 / 搜索联想 / PageView
       RM.data.store()   → data/store.json，取 `vouchers`（本店铺 25 张真实券）
                         每张：{id, title, subtitle, info, logoUrl, code, stamp}
       RM.img.onError    合作方 logo 加载失败 → 站内占位图
       RM.toast(msg)     复制结果轻提示
       RM.fmt.esc / num  文案转义 / 数量格式化
       navigator.clipboard.writeText + document.execCommand('copy')  真实复制券码

   · 关键行为：
       1. 卡片网格（桌面 3 列 / 手机 1 列；补丁写在 voucher.html 里，base.css 不动）：
          合作方 logo（.vlogo，onerror 兜底）/ 标题 .title / 门槛 .subtitle /
          券码 / Info 链接（指向 /policy?slug=voucher，源站「Info」即券细则）/
          Salin 按钮（.copy）；
       2. Salin 点击：先用 navigator.clipboard.writeText(code) 真复制 → 成功后按钮
          文案临时改「Tersalin」（1.8s 后还原）+ toast 显示已复制的券码；
          ① Clipboard API 不可用/被拒 → ② 临时 <textarea class="sr-only"> +
          document.execCommand('copy')；② 仍失败 → ③ toast 直接把券码显示出来让用户手抄；
       3. 🔴 点击处理**不调 preventDefault**（按钮本身无默认行为；契约 §8 也禁止
          在 document 捕获阶段拦截事件干扰面板），因此整页用冒泡委托、只读 data-copy；
       4. 券为空 → .empty 空态；接口失败 → 可读错误提示 + 空态，不白屏。

   · 契约相关：《建站结账页契约》v1.0 §8 禁止清单（无 Service Worker / 无 <base> /
     无全局 iframe 规则 / 无捕获阶段 preventDefault）；§7.1 的 Permissions-Policy
     已放行 `clipboard-write=(self)`，CSP `img-src https:` 允许热链 static-src.com 的券 logo。
     PAGE-SPEC §1 骨架 / §3 store.json / §4 券页职责 / §5 文案印尼语 + .empty 空态。
   ========================================================================== */
RM.mount();

(function () {
  'use strict';

  /** 券网格宿主 & 数量角标 */
  var ROOT_ID = 'voucher-root';
  var COUNT_ID = 'voucher-count';
  /** 「Info」指向站内券规则页（policy.json 的 slug=voucher） */
  var INFO_HREF = '/policy?slug=voucher';
  /** logo 缺失时的站内兜底图（base.css 无图，用项目自带的 placeholder.svg） */
  var PLACEHOLDER = '/assets/placeholder.svg';

  function esc(s) { return RM.fmt.esc(s); }
  function root() { return document.getElementById(ROOT_ID); }

  /** 单张券卡片：全部用 base.css 15.5 的 .vcard 结构（logo / 文案 / Salin） */
  function cardHtml(v) {
    var title = String(v.title || 'Voucher Ranch Market');
    var code = String(v.code || '');
    var logo = v.logoUrl ? esc(v.logoUrl) : PLACEHOLDER;
    return '<article class="vcard">' +
      '<img class="vlogo" src="' + logo + '" alt="' + esc(title) + '" loading="lazy" decoding="async" onerror="RM.img.onError(this)">' +
      '<div class="vtxt">' +
        '<b>' + esc(title) + '</b>' +
        (v.subtitle ? '<small>' + esc(v.subtitle) + '</small>' : '') +
        (code ? '<small>Kode: <b>' + esc(code) + '</b></small>' : '') +
        '<small><a class="info" href="' + INFO_HREF + '">' + esc(v.info || 'Info') + '</a></small>' +
      '</div>' +
      (code ? '<button class="copy" type="button" data-copy="' + esc(code) +
        '" aria-label="Salin kode voucher ' + esc(code) + '">Salin</button>' : '') +
      '</article>';
  }

  /** 空态（券为 0 张时） */
  function emptyHtml() {
    return '<div class="empty">' +
      '<div class="ico">🎟️</div>' +
      '<p>Belum ada voucher tersedia untuk toko ini.</p>' +
      '<p>Coba cek lagi nanti ya.</p>' +
      '<a class="btn" href="/produk">Mulai belanja</a>' +
      '</div>';
  }

  function render(list) {
    var host = root();
    var cnt = document.getElementById(COUNT_ID);
    list = Array.isArray(list) ? list : [];
    if (cnt) cnt.textContent = RM.fmt.num(list.length) + ' voucher';
    if (!host) return;
    if (!list.length) { host.innerHTML = emptyHtml(); return; }
    host.innerHTML = '<div class="voucher-grid">' + list.map(cardHtml).join('') + '</div>';
  }

  /* ------------------------------------------------------------------ 复制 */

  /** ② 兜底复制：临时 textarea 选中 + execCommand('copy')（隐藏复用 base.css 的 .sr-only） */
  function legacyCopy(text) {
    var ok = false;
    var ta = null;
    try {
      ta = document.createElement('textarea');
      ta.className = 'sr-only';
      ta.value = text;
      ta.setAttribute('readonly', 'readonly');
      document.body.appendChild(ta);
      ta.select();
      try { ta.setSelectionRange(0, String(text).length); } catch (e) {}
      try { ta.focus({ preventScroll: true }); } catch (e) {}
      ok = document.execCommand('copy');
    } catch (e) { ok = false; }
    try { if (ta && ta.parentNode) ta.parentNode.removeChild(ta); } catch (e) {}
    return !!ok;
  }

  /** 复制券码：① Clipboard API → ② execCommand → 返回 Promise<boolean> */
  function copyCode(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      try {
        var p = navigator.clipboard.writeText(String(text));
        if (p && typeof p.then === 'function') {
          return p.then(function () { return true; }, function () { return legacyCopy(text); });
        }
        return Promise.resolve(true);
      } catch (e) { /* 非安全上下文等 → 走兜底 */ }
    }
    return Promise.resolve(legacyCopy(text));
  }

  /** 复制成功后的按钮反馈：文案临时改「Tersalin」，1.8s 后还原 */
  function flash(btn) {
    btn.textContent = 'Tersalin';
    clearTimeout(btn._t);
    btn._t = setTimeout(function () { btn.textContent = 'Salin'; }, 1800);
  }

  /* ------------------------------------------------------------------ 启动 */

  render([]);   // 先给个空态（避免数据到达前的空白），随后被真实 25 张券替换

  // 复制按钮：冒泡阶段事件委托；**不调 preventDefault**（按钮无默认行为，也不阻断其它默认行为）
  var host0 = root();
  if (host0) {
    host0.addEventListener('click', function (e) {
      var btn = e.target && e.target.closest ? e.target.closest('[data-copy]') : null;
      if (!btn || !host0.contains(btn)) return;
      var code = btn.getAttribute('data-copy') || '';
      if (!code) return;
      copyCode(code).then(function (ok) {
        if (ok) { flash(btn); RM.toast('Kode voucher disalin: ' + code); }
        else { RM.toast('Salin manual, kode kamu: ' + code); }   // ③ 兜底：直接把券码显示出来
      });
    });
  }

  // 25 张券来自 store.json（构建期由 scripts 生成，页面只读）
  RM.data.store().then(function (s) {
    render((s && s.vouchers) || []);
  }).catch(function (err) {
    var h = root();
    var msg = (err && err.message) || 'unknown';
    if (!h) return;
    h.innerHTML = '<div class="alert err">Gagal memuat voucher: ' + esc(msg) +
      '<br><small>Coba muat ulang halaman ini.</small></div>' + emptyHtml();
    var cnt = document.getElementById(COUNT_ID);
    if (cnt) cnt.textContent = '0 voucher';
  });
})();
