/* ==========================================================================
   文件：site/assets/login.js
   用途：登录页（/login，对应 site/login.html）的全部前端逻辑。
        只操作 login.html 里的 #auth-alert / #auth-body 两个容器，
        不写头部页脚（由 RM.mount() 装配）、不发 PageView（RM.mount 末端发）。

   依赖数据 / 接口：
     · RM.auth（site/assets/app.js 06b 段）—— accounts() / current() / loginLocal(email,pwd)
       / setUser(user) / logoutLocal()
     · 后端只读接口：
         POST /api/customer/login     老用户免密直接成功（邮箱在账号表里就不校验密码）
         GET  /api/customer/accounts  本机已注册账号（邮箱 + 姓名），登录页联想用
         POST /api/customer/logout    只清会话 cookie，账号保留

   关键行为（口径硬要求）：
     1. 老用户免密：邮箱在本机账号表里 → 不校验密码，直接提示登录成功。
        前端先 fetch POST /api/customer/login；fetch 失败 / 404 / 非 JSON（纯静态预览、
        Functions 未部署）→ 兜底 RM.auth.loginLocal(email,password)，两条路径行为一致
        （同一个免密口径、同一个成功提示、同一个跳转）。
     2. 成功 → 顶部 .alert.ok 显示「Berhasil masuk! Selamat datang, <姓名>」，
        1 秒后 location.href = '/account'（全站不使用 alert()）。
     3. 失败（字段缺失 / 邮箱格式错）→ 写在字段下方 .field .err（印尼语）；
        接口返回的业务错误写在 #auth-alert 的 .alert.err 里。
     4. 「Ingat saya」勾选 → 仅记录本次登录邮箱（rm_login_remember），不影响后端
        30 天会话 cookie 的口径。
     5. 密码框配显示/隐藏小按钮（type=password ↔ type=text）。
     6. 已登录状态打开本页 → 不渲染表单，直接显示「Kamu sudah masuk sebagai <邮箱>」
        + 「Ke akun saya」/「Keluar」两个按钮。
     7. 「Daftar akun terdaftar di perangkat ini」区块：GET /api/customer/accounts
        失败/404 时回落 RM.auth.accounts()，列成本机账号可点击项（点击自动填入邮箱）。

   契约相关：
     · PAGE-SPEC.md 第 0 节（中文标头注释 / 只用 base.css 已有类名 / 手机端不溢出）
     · PAGE-SPEC.md 第 1 节（页面骨架 + RM.mount() 第一行；不自写页脚、不自发 PageView）
     · 方案 §7 会员口径（老用户免密登录直接成功）
     · functions/api/customer/[[action]].js（login / accounts / logout 三个 action）
   ========================================================================== */

RM.mount();

(function () {
  'use strict';

  /* ---------------------------------------------------------------------
     0. 常量与小工具
     --------------------------------------------------------------------- */
  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;   // 与后端 /api/customer/login 完全一致
  var REMEMBER_KEY = 'rm_login_remember';        // 「Ingat saya」只存邮箱，不存密码
  var REDIRECT_MS = 1000;                        // 成功后 1 秒跳 /account

  /* 容器：用 base.css 已有类名定位（页面骨架里 .auth-card / .sub 是 base.css 已有的），
     不用 id —— Ranch Market 头部在已登录时也会渲染自己的节点，用 id 会撞名。 */
  var elAlert = RM.$('.auth-alert-box');
  var elBody = RM.$('.auth-body-box');
  var elTitle = RM.$('.auth-title');
  var elSub = RM.$('.auth-sub');

  function esc(s) { return RM.fmt.esc(s); }

  /** 统一提示位：kind = 'ok' | 'err' | 'info'；传 '' 清空。不用 alert()。 */
  function say(kind, msg) {
    if (!elAlert) return;
    elAlert.innerHTML = msg ? '<div class="alert ' + kind + '">' + esc(msg) + '</div>' : '';
  }

  /**
   * POST JSON 小包装：任何异常（网络失败、404、非 JSON、超时）都归为 { server:false }，
   * 交给调用方走本地兜底。绝不抛出，避免未捕获 Promise 触发 RM.showFatal 白屏。
   */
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
    }).catch(function (e) {
      return { server: false, error: (e && e.message) || 'network' };
    });
  }

  /** GET JSON 小包装，同样永不抛错；失败返回 null。 */
  function getJson(path) {
    return fetch(path, { credentials: 'same-origin', headers: { accept: 'application/json' } })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  /** 当前登录用户（本机 localStorage 口径；后端 cookie 由接口自己维护） */
  function current() {
    try { return RM.auth && RM.auth.current ? RM.auth.current() : null; } catch (e) { return null; }
  }

  /* ---------------------------------------------------------------------
     1. 登录表单模板（只用 base.css 已有类名：.field / .field-row / .check-line
        / .alert / .btn / .auth-alt；密码按钮的 .pw-wrap 是本页 <style> 小补丁）
     --------------------------------------------------------------------- */
  function loginHtml() {
    var remembered = '';
    try { remembered = String(RM.store.get(REMEMBER_KEY, '') || ''); } catch (e) { remembered = ''; }
    return '' +
      '<form id="login-form" novalidate>' +
        '<div class="field" id="f-email">' +
          '<label for="lg-email">Email</label>' +
          '<input id="lg-email" name="email" type="email" autocomplete="email" inputmode="email"' +
          ' placeholder="nama@email.com" value="' + esc(remembered) + '">' +
          '<div class="err" id="e-email"></div>' +
        '</div>' +
        '<div class="field" id="f-pwd">' +
          '<label for="lg-pwd">Kata sandi</label>' +
          '<div class="pw-wrap">' +
            '<input id="lg-pwd" name="password" type="password" autocomplete="current-password" placeholder="Kata sandi">' +
            '<button class="pw-toggle" type="button" id="pw-toggle" aria-label="Tampilkan kata sandi">Lihat</button>' +
          '</div>' +
          '<div class="err" id="e-pwd"></div>' +
        '</div>' +
        '<div class="field" style="margin-bottom:16px">' +
          '<label class="check-line" for="lg-remember" style="display:grid;grid-template-columns:auto 1fr;gap:8px;margin:0">' +
            '<input id="lg-remember" type="checkbox"' + (remembered ? ' checked' : '') + '>' +
            '<span>Ingat saya</span>' +
          '</label>' +
        '</div>' +
        '<button class="btn block" type="submit" id="lg-submit">Masuk</button>' +
      '</form>' +
      '<div class="auth-alt">Belum punya akun? <a href="/register">Daftar</a></div>' +
      '<p class="sub" style="margin:12px 0 0;text-align:center">Daftar dengan cepat: isi nama, email, dan nomor HP — 30 detik selesai.</p>' +
      '<p class="sub" style="margin:8px 0 0;text-align:center">Akun lama: cukup masukkan email terdaftar, kata sandi apa pun akan berhasil.</p>' +
      '<div class="section" style="padding:18px 0 0">' +
        '<div class="section-head" style="margin-bottom:8px"><h2 style="font-size:14px">Daftar akun terdaftar di perangkat ini</h2></div>' +
        '<div id="acct-device"><p class="sub" id="acct-device-hint" style="margin:0">Memuat daftar akun…</p></div>' +
      '</div>';
  }

  /** 字段级错误（印尼语，写在 .field .err 里） */
  function setErr(id, msg) {
    var box = RM.$('#e-' + id);
    if (box) box.textContent = msg || '';
  }
  function clearErrs() {
    ['email', 'pwd'].forEach(function (k) { setErr(k, ''); });
  }

  /* ---------------------------------------------------------------------
     2. 已登录状态视图：显示「Kamu sudah masuk sebagai <邮箱>」+ 去账号页 / 退出
     --------------------------------------------------------------------- */
  function renderSignedIn(user) {
    if (elTitle) elTitle.textContent = 'Kamu sudah masuk';
    if (elSub) elSub.textContent = 'Kelola pesanan, alamat, dan toko pilihanmu di halaman akun.';
    // 已登录提示统一走顶部提示位（.alert.ok），和登录成功后的形态一致
    say('ok', 'Kamu sudah masuk sebagai ' + (user.email || '') +
      (user.name ? ' (' + user.name + ')' : '') + '.');
    if (!elBody) return;
    elBody.innerHTML = '' +
      '<div class="auth-acts">' +
        '<a class="btn" href="/account">Ke akun saya</a>' +
        '<button class="btn ghost" type="button" id="lg-logout">Keluar</button>' +
      '</div>';
    var btn = RM.$('#lg-logout');
    if (btn) btn.addEventListener('click', function () { logout(btn); });
  }

  /* ---------------------------------------------------------------------
     3. 未登录状态视图：表单 + 本机账号联想 + 表单内事件
     --------------------------------------------------------------------- */
  function renderSignedOut() {
    if (elTitle) elTitle.textContent = 'Masuk';
    if (elSub) elSub.textContent = 'Masuk untuk melihat pesanan, alamat, dan poin keanggotaanmu.';
    if (!elBody) return;
    elBody.innerHTML = loginHtml();

    /* 3.1 密码显示 / 隐藏小按钮 */
    var tgl = RM.$('#pw-toggle');
    var pwd = RM.$('#lg-pwd');
    if (tgl && pwd) {
      tgl.addEventListener('click', function () {
        var show = pwd.type === 'password';
        pwd.type = show ? 'text' : 'password';
        tgl.textContent = show ? 'Tutup' : 'Lihat';
        tgl.setAttribute('aria-label', show ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi');
        try { pwd.focus(); } catch (e) {}
      });
    }

    /* 3.2 输入即清掉该字段的错误（避免旧错误一直挂着） */
    ['email', 'pwd'].forEach(function (k) {
      var input = RM.$('#lg-' + k);
      if (input) input.addEventListener('input', function () { setErr(k, ''); });
    });

    /* 3.3 提交 */
    var form = RM.$('#login-form');
    if (form) form.addEventListener('submit', onSubmit);

    /* 3.4 本机账号列表（异步，失败也给出可读文案，不白屏） */
    renderDeviceAccounts();
  }

  /* ---------------------------------------------------------------------
     4. 提交处理：先校验 → 先调接口 → 失败兜底本地 → 成功提示 + 1 秒跳转
     --------------------------------------------------------------------- */
  function onSubmit(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    clearErrs();
    say('', '');

    var emailEl = RM.$('#lg-email');
    var pwdEl = RM.$('#lg-pwd');
    var email = String((emailEl && emailEl.value) || '').trim().toLowerCase();
    var password = String((pwdEl && pwdEl.value) || '');

    // ── 前端校验：缺字段 / 邮箱格式（文案与后端 login action 一致）
    var bad = false;
    if (!email) { setErr('email', 'Email wajib diisi.'); bad = true; }
    else if (!EMAIL_RE.test(email)) { setErr('email', 'Format email tidak valid.'); bad = true; }
    if (!password) { setErr('pwd', 'Kata sandi wajib diisi.'); bad = true; }
    if (bad) return;

    // 「Ingat saya」：勾了就记住邮箱，没勾就清掉（只记邮箱，绝不记密码）
    var rememberEl = RM.$('#lg-remember');
    try {
      if (rememberEl && rememberEl.checked) RM.store.set(REMEMBER_KEY, email);
      else RM.store.del(REMEMBER_KEY);
    } catch (e) {}

    var btn = RM.$('#lg-submit');
    if (btn) { btn.setAttribute('aria-busy', 'true'); btn.disabled = true; }
    say('info', 'Memproses…');

    postJson('/api/customer/login', { email: email, password: password }).then(function (r) {
      if (btn) { btn.setAttribute('aria-busy', 'false'); btn.disabled = false; }

      var result = null;
      if (r.server && r.data && r.data.ok && r.data.user) {
        // 后端可用：老用户免密口径由 functions/api/customer/[[action]].js login 分支保证。
        // 同步把用户落到本机，保证头部（RM.auth.current）与账号页读到同一份数据。
        try { RM.auth.setUser(r.data.user); } catch (e) {}
        result = { ok: true, user: r.data.user, is_returning: !!r.data.is_returning, source: 'api' };
      } else if (r.server && r.data && r.data.ok === false && r.data.error) {
        // 后端明确业务拒绝（例如格式不合规）→ 直接提示，不再兜底
        say('err', r.data.error);
        return;
      } else {
        // 纯静态预览 / Functions 未部署 / 网络异常 → 本地兜底，行为与后端一致
        try {
          result = RM.auth.loginLocal(email, password);
        } catch (e) {
          result = { ok: false, error: 'Gagal masuk. Coba lagi.' };
        }
      }

      if (!result || !result.ok || !result.user) {
        say('err', (result && result.error) || 'Gagal masuk. Coba lagi.');
        return;
      }

      // ── 成功：顶部 .alert.ok + 1 秒后跳 /account（不用 alert）
      var name = result.user.name || result.user.email || 'Member';
      say('ok', 'Berhasil masuk! Selamat datang, ' + name);
      if (elBody) elBody.innerHTML = '';   // 成功后收起表单，视觉上就是「登录已完成」
      setTimeout(function () {
        try { location.href = '/account'; } catch (e) {}
      }, REDIRECT_MS);
    });
  }

  /* ---------------------------------------------------------------------
     5. 「Daftar akun terdaftar di perangkat ini」
        先 GET /api/customer/accounts（后端 cookie 里的账号表），
        失败/404/空 → 回落 RM.auth.accounts()（本机 localStorage rm_accounts）。
        每项可点 → 自动填入邮箱。空表也给印尼语可读提示。
     --------------------------------------------------------------------- */
  function renderDeviceAccounts() {
    var host = RM.$('#acct-device');
    if (!host) return;

    var local = [];
    try { local = RM.auth.accounts() || []; } catch (e) { local = []; }

    function paint(list) {
      list = (list || []).filter(function (a) { return a && a.email; });
      if (!list.length) {
        host.innerHTML = '<p class="sub" style="margin:0">Belum ada akun di perangkat ini. ' +
          'Daftar dulu supaya emailmu tersimpan di sini.</p>';
        return;
      }
      host.innerHTML = '<div class="acct-list">' + list.map(function (a) {
        return '<button type="button" data-email="' + esc(a.email) + '">' +
          '<b>' + esc(a.name || a.email) + '</b><span>' + esc(a.email) + '</span></button>';
      }).join('') + '</div>';
      RM.$$('#acct-device [data-email]').forEach(function (b) {
        b.addEventListener('click', function () {
          var emailEl = RM.$('#lg-email');
          if (!emailEl) return;
          emailEl.value = b.getAttribute('data-email') || '';
          setErr('email', '');
          var pwdEl = RM.$('#lg-pwd');
          if (pwdEl) { try { pwdEl.focus(); } catch (e) {} }
        });
      });
    }

    getJson('/api/customer/accounts').then(function (d) {
      var list = (d && d.ok && Array.isArray(d.accounts) && d.accounts.length) ? d.accounts
        : local.map(function (a) { return { email: a.email, name: a.name }; });
      paint(list);
    }).catch(function () {
      paint(local.map(function (a) { return { email: a.email, name: a.name }; }));
    });
  }

  /* ---------------------------------------------------------------------
     6. 退出登录：POST /api/customer/logout（失败兜底 RM.auth.logoutLocal）
        清 rm_user、保留 rm_accounts，然后跳 /login
     --------------------------------------------------------------------- */
  function logout(btn) {
    if (btn) { btn.setAttribute('aria-busy', 'true'); btn.disabled = true; }
    postJson('/api/customer/logout', {}).then(function (r) {
      if (!r.server) {
        try { RM.auth.logoutLocal(); } catch (e) {}
      } else {
        // 后端清了 cookie，本机也要清（保留 rm_accounts）
        try { RM.store.del('rm_user'); } catch (e) {}
      }
      try { location.href = '/login'; } catch (e) {}
    });
  }

  /* ---------------------------------------------------------------------
     7. 入口：已登录 → 已登录视图；未登录 → 表单视图
     --------------------------------------------------------------------- */
  var me = current();
  if (me && me.email) renderSignedIn(me);
  else renderSignedOut();
})();
