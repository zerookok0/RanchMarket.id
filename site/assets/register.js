/* ==========================================================================
   文件：site/assets/register.js
   用途：注册页（/register，对应 site/register.html）的全部前端逻辑。
        只操作 register.html 里的 #auth-alert / #auth-body，不写头部页脚
        （RM.mount() 装配）、不发 PageView（RM.mount 末端统一发）。

   依赖数据 / 接口：
     · RM.auth（site/assets/app.js 06b 段）—— setUser(user) / current() / logoutLocal()
     · RM.store（localStorage 读写，键名必须与 app.js 一致）
     · RM.data.store() —— 注册成功后可选的店铺信息（本页不强制使用）
     · 后端只读接口：POST /api/customer/register
         （后端真校验：姓名 / 邮箱格式 / 手机 08xx 或 +62 / 密码≥6 / 两次一致 / 勾选条款）

   关键行为：
     1. 前端真校验，逐条写 .field .err（印尼语）：
        姓名 ≥2 字；邮箱 /^[^@\s]+@[^@\s]+\.[^@\s]+$/；手机 /^(\+?62|0)\d{8,14}$/
        （输入时自动去掉非数字字符，只保留数字与开头的 +）；密码 ≥6；两次一致；条款必须勾选。
     2. 提交先 POST /api/customer/register；接口失败 / 404（纯静态预览）时兜底本地注册：
        把用户写进 localStorage —— RM.store.set('rm_accounts', ...) 与 RM.auth.setUser(user)。
        ⚠ RM.auth.loginLocal 只建「空壳」老用户，所以本地注册**自己写两个键**：
          rm_accounts（账号表，最多 8 个） + rm_user（当前会话）
        字段口径与后端 register 分支完全一致：points 250 / tier 'Member baru' / joined 今天
        / addresses []。
     3. 成功后自动登录并跳 /account（location.href，不用 alert）。
     4. 已登录状态打开本页 → 只显示已登录提示 + 「Ke akun saya」，不重复注册。

   契约相关：
     · PAGE-SPEC.md 第 0 节（中文标头注释 / 只用 base.css 已有类名 / 移动端不溢出）
     · PAGE-SPEC.md 第 1 节（页面骨架 + 页面 JS 第一行 RM.mount()）
     · 方案 §7 会员口径（注册真校验 + 250 分新会员）
     · functions/api/customer/[[action]].js register 分支（字段与错误文案对齐）
     · 条款链接：/policy?slug=terms 与 /policy?slug=privasi
   ========================================================================== */

RM.mount();

(function () {
  'use strict';

  /* ---------------------------------------------------------------------
     0. 常量 / 小工具
     --------------------------------------------------------------------- */
  var EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
  var PHONE_RE = /^(\+?62|0)\d{8,14}$/;     // 08xxxxxxxxxx 或 +628xxxxxxxxx
  var ACC_KEY = 'rm_accounts';              // ⚠ 必须与 app.js 的 ACC_KEY 一致
  var USER_KEY = 'rm_user';                 // ⚠ 必须与 app.js 的 USER_KEY 一致

  /* 容器：用 base.css 已有类名定位（不用 id，避免和 app.js 渲染的全站节点撞名） */
  var elAlert = RM.$('.auth-alert-box');
  var elBody = RM.$('.auth-body-box');
  var elTitle = RM.$('.auth-title');
  var elSub = RM.$('.auth-sub');

  function esc(s) { return RM.fmt.esc(s); }

  function say(kind, msg) {
    if (!elAlert) return;
    elAlert.innerHTML = msg ? '<div class="alert ' + kind + '">' + esc(msg) + '</div>' : '';
  }

  var setErr = function (key, msg) {
    var box = RM.$('#e-' + key);
    if (box) box.textContent = msg || '';
  };
  function clearErrs() {
    ['name', 'email', 'phone', 'pwd', 'pwd2', 'agree'].forEach(function (k) { setErr(k, ''); });
  }

  /** 手机号归一：只保留数字与 +（与后端 String(phone).replace(/[^\d+]/g,'') 同口径） */
  function normPhone(v) { return String(v == null ? '' : v).replace(/[^\d+]/g, ''); }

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

  function current() {
    try { return RM.auth && RM.auth.current ? RM.auth.current() : null; } catch (e) { return null; }
  }

  /* ---------------------------------------------------------------------
     1. 注册表单模板（只用 base.css 已有类名；条款链接指向条款页）
     --------------------------------------------------------------------- */
  function registerHtml() {
    return '' +
      '<form id="reg-form" novalidate>' +
        '<div class="field" id="f-name">' +
          '<label for="rg-name">Nama lengkap</label>' +
          '<input id="rg-name" name="name" type="text" autocomplete="name" placeholder="Nama sesuai KTP">' +
          '<div class="err" id="e-name"></div>' +
        '</div>' +
        '<div class="field" id="f-email">' +
          '<label for="rg-email">Email</label>' +
          '<input id="rg-email" name="email" type="email" autocomplete="email" inputmode="email" placeholder="nama@email.com">' +
          '<div class="err" id="e-email"></div>' +
        '</div>' +
        '<div class="field" id="f-phone">' +
          '<label for="rg-phone">Nomor HP</label>' +
          '<input id="rg-phone" name="phone" type="tel" autocomplete="tel" inputmode="tel" placeholder="08xxxxxxxxxx">' +
          '<div class="err" id="e-phone"></div>' +
        '</div>' +
        '<div class="field-row">' +
          '<div class="field" id="f-pwd">' +
            '<label for="rg-pwd">Kata sandi</label>' +
            '<input id="rg-pwd" name="password" type="password" autocomplete="new-password" placeholder="Minimal 6 karakter">' +
            '<div class="err" id="e-pwd"></div>' +
          '</div>' +
          '<div class="field" id="f-pwd2">' +
            '<label for="rg-pwd2">Konfirmasi kata sandi</label>' +
            '<input id="rg-pwd2" name="password2" type="password" autocomplete="new-password" placeholder="Ulangi kata sandi">' +
            '<div class="err" id="e-pwd2"></div>' +
          '</div>' +
        '</div>' +
        '<div class="field" id="f-agree">' +
          '<label class="check-line" for="rg-agree" style="display:grid;grid-template-columns:auto 1fr;gap:8px">' +
            '<input id="rg-agree" name="agree" type="checkbox">' +
            '<span>Saya menyetujui <a href="/policy?slug=terms">Syarat &amp; Ketentuan</a> dan ' +
            '<a href="/policy?slug=privasi">Kebijakan Privasi</a></span>' +
          '</label>' +
          '<div class="err" id="e-agree"></div>' +
        '</div>' +
        '<button class="btn block" type="submit" id="rg-submit">Daftar</button>' +
      '</form>' +
      '<div class="auth-alt">Sudah punya akun? <a href="/login">Masuk</a></div>' +
      '<p class="sub" style="margin:12px 0 0;text-align:center">Poin selamat datang 250 akan langsung masuk ke akunmu.</p>';
  }

  /* ---------------------------------------------------------------------
     2. 已登录视图：不重复注册
     --------------------------------------------------------------------- */
  function renderSignedIn(user) {
    if (elTitle) elTitle.textContent = 'Kamu sudah masuk';
    if (elSub) elSub.textContent = 'Satu perangkat satu akun aktif. Kelola akunmu di halaman akun.';
    // 已登录提示统一走顶部提示位（.alert.ok）
    say('ok', 'Kamu sudah masuk sebagai ' + (user.email || '') + '. Kalau mau memakai akun lain, keluar dulu.');
    if (!elBody) return;
    elBody.innerHTML = '' +
      '<div class="auth-acts">' +
        '<a class="btn" href="/account">Ke akun saya</a>' +
        '<button class="btn ghost" type="button" id="rg-logout">Keluar</button>' +
      '</div>';
    var btn = RM.$('#rg-logout');
    if (btn) {
      btn.addEventListener('click', function () {
        btn.setAttribute('aria-busy', 'true'); btn.disabled = true;
        postJson('/api/customer/logout', {}).then(function (r) {
          if (!r.server) { try { RM.auth.logoutLocal(); } catch (e) {} }
          else { try { RM.store.del(USER_KEY); } catch (e) {} }
          try { location.href = '/login'; } catch (e) {}
        });
      });
    }
  }

  /* ---------------------------------------------------------------------
     3. 未登录视图：表单 + 事件绑定
     --------------------------------------------------------------------- */
  function renderSignedOut() {
    if (elTitle) elTitle.textContent = 'Buat akun baru';
    if (elSub) elSub.textContent = 'Daftar gratis dan dapatkan 250 poin selamat datang.';
    if (!elBody) return;
    elBody.innerHTML = registerHtml();

    /* 3.1 手机号输入时自动去掉非数字（只留数字与 +），光标位置不特殊处理：
           值变化只发生在用户输入非法字符时，体验上等同过滤。 */
    var phone = RM.$('#rg-phone');
    if (phone) {
      phone.addEventListener('input', function () {
        var cleaned = normPhone(phone.value);
        if (cleaned !== phone.value) phone.value = cleaned;
        setErr('phone', '');
      });
    }
    /* 3.2 其它字段输入即清错误 */
    ['name', 'email', 'pwd', 'pwd2'].forEach(function (k) {
      var input = RM.$('#rg-' + k);
      if (input) input.addEventListener('input', function () { setErr(k, ''); });
    });
    var agree = RM.$('#rg-agree');
    if (agree) agree.addEventListener('change', function () { setErr('agree', ''); });

    var form = RM.$('#reg-form');
    if (form) form.addEventListener('submit', onSubmit);
  }

  /* ---------------------------------------------------------------------
     4. 前端真校验：逐条返回布尔 + 写好 .field .err（与后端错误文案对齐）
     --------------------------------------------------------------------- */
  function validate(d) {
    var ok = true;
    if (d.name.length < 2) { setErr('name', 'Nama lengkap wajib diisi (minimal 2 karakter).'); ok = false; }
    if (!EMAIL_RE.test(d.email)) { setErr('email', 'Format email tidak valid.'); ok = false; }
    if (!PHONE_RE.test(d.phone)) { setErr('phone', 'Nomor HP harus 9–15 digit (08xx / +62).'); ok = false; }
    if (d.password.length < 6) { setErr('pwd', 'Kata sandi minimal 6 karakter.'); ok = false; }
    if (d.password !== d.password2) { setErr('pwd2', 'Konfirmasi kata sandi tidak sama.'); ok = false; }
    if (!d.agree) { setErr('agree', 'Kamu harus menyetujui Syarat & Ketentuan.'); ok = false; }
    return ok;
  }

  /* ---------------------------------------------------------------------
     5. 本地兜底注册：写 rm_accounts + rm_user（口径与后端 register 分支一致）
        ⚠ 只用 RM.store.set / RM.auth.setUser，不调 RM.auth.loginLocal
          （loginLocal 是老用户免密登录口径，不会带 250 分与手机号）。
     --------------------------------------------------------------------- */
  function registerLocal(user) {
    var list = [];
    try { list = RM.auth.accounts() || []; } catch (e) { list = []; }
    if (!Array.isArray(list)) list = [];
    var next = list.filter(function (a) { return a && a.email !== user.email; }).concat([user]).slice(-8);
    RM.store.set(ACC_KEY, next);          // 账号表（保留最近 8 个，与后端一致）
    RM.auth.setUser(user);                // rm_user = 当前会话
    return { ok: true, user: user };
  }

  /* ---------------------------------------------------------------------
     6. 提交处理
     --------------------------------------------------------------------- */
  function onSubmit(ev) {
    if (ev && ev.preventDefault) ev.preventDefault();
    clearErrs();
    say('', '');

    var nameEl = RM.$('#rg-name'), emailEl = RM.$('#rg-email'), phoneEl = RM.$('#rg-phone');
    var pwdEl = RM.$('#rg-pwd'), pwd2El = RM.$('#rg-pwd2'), agreeEl = RM.$('#rg-agree');

    var d = {
      name: String((nameEl && nameEl.value) || '').trim(),
      email: String((emailEl && emailEl.value) || '').trim().toLowerCase(),
      phone: normPhone(phoneEl && phoneEl.value),
      password: String((pwdEl && pwdEl.value) || ''),
      password2: String((pwd2El && pwd2El.value) || ''),
      agree: !!(agreeEl && agreeEl.checked),
    };
    if (phoneEl && phoneEl.value !== d.phone) phoneEl.value = d.phone;   // 回写过滤后的手机号

    if (!validate(d)) {
      // 校验不通过：把视口拉到第一个出错的字段，手机端也能立刻看到
      var firstErr = RM.$('#auth-body .err');
      if (firstErr && firstErr.textContent) {
        try { firstErr.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) {}
      }
      return;
    }

    var btn = RM.$('#rg-submit');
    if (btn) { btn.setAttribute('aria-busy', 'true'); btn.disabled = true; }
    say('info', 'Membuat akun…');

    postJson('/api/customer/register', d).then(function (r) {
      if (btn) { btn.setAttribute('aria-busy', 'false'); btn.disabled = false; }

      var user = null;

      if (r.server && r.data && r.data.ok && r.data.user) {
        // 后端可用：用户由后端 cookie 会话维护，本机也落一份供头部/账号页读取
        user = r.data.user;
        try { RM.auth.setUser(user); } catch (e) {}
      } else if (r.server && r.data && r.data.ok === false && r.data.error) {
        // 后端明确业务拒绝 → 直接展示后端文案，不再本地兜底
        say('err', r.data.error);
        return;
      } else {
        // 纯静态预览 / Functions 未部署 / 网络异常 → 本地注册兜底
        var today = new Date().toISOString().slice(0, 10);
        user = {
          name: d.name,
          email: d.email,
          phone: d.phone,
          points: 250,
          tier: 'Member baru',
          joined: today,
          addresses: [],
        };
        try {
          registerLocal(user);
        } catch (e) {
          say('err', 'Gagal membuat akun. Coba lagi.');
          return;
        }
      }

      // 成功：自动登录 + 顶部提示 + 800ms 后跳 /account
      if (elTitle) elTitle.textContent = 'Akun berhasil dibuat';
      say('ok', 'Akun berhasil dibuat! Selamat datang, ' + (user.name || user.email) +
        '. Poin 250 sudah ditambahkan.');
      if (elBody) elBody.innerHTML = '';
      setTimeout(function () { try { location.href = '/account'; } catch (e) {} }, 800);
    });
  }

  /* ---------------------------------------------------------------------
     7. 入口
     --------------------------------------------------------------------- */
  var me = current();
  if (me && me.email) renderSignedIn(me);
  else renderSignedOut();
})();
