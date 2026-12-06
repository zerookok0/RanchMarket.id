/**
 * =======================================================================
 * 文件：functions/api/customer/[[action]].js
 * 会员接口（纯 cookie 实现，无需数据库）
 *
 *   POST /api/customer/login    老用户**免密直接登录成功**（邮箱在账号表里就不校验密码）
 *   POST /api/customer/register 真校验：姓名 / 邮箱格式 / 手机 08xx 或 +62 / 密码≥6 / 两次一致 / 勾选条款
 *   POST /api/customer/logout   只清会话，账号保留
 *   POST /api/customer/update   更新资料与地址
 *   GET  /api/customer/me       当前登录用户
 *   GET  /api/customer/accounts 本机已注册账号（邮箱+姓名，供登录页联想）
 *
 * cookie：`rm_accounts`（最多 8 个账号）+ `rm_user`（会话，30 天）
 * 前端离线兜底在 site/assets/app.js 的 RM.auth（Functions 不可用行为一致）
 * =======================================================================
 */

const json = (obj, extraHeaders = {}) => new Response(JSON.stringify(obj), {
  status: 200,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extraHeaders },
});

function parseCookies(request) {
  const out = {};
  const raw = request.headers.get('cookie') || '';
  raw.split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i < 0) return;
    const k = p.slice(0, i).trim();
    if (!k) return;
    try { out[k] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { out[k] = p.slice(i + 1).trim(); }
  });
  return out;
}

const setCookie = (k, v, days = 30) => {
  const exp = new Date(Date.now() + days * 864e5).toUTCString();
  return `${k}=${encodeURIComponent(v)}; Path=/; Expires=${exp}; SameSite=Lax` + (v === '' ? '; Max-Age=0' : '');
};

const tierOf = (points) => {
  if (points >= 5000000) return 'Diamond';
  if (points >= 2000000) return 'Platinum';
  if (points >= 500000) return 'Gold';
  return 'Member baru';
};

function accountsOf(cookies) {
  try {
    const arr = JSON.parse(cookies.rm_accounts || '[]');
    return Array.isArray(arr) ? arr : [];
  } catch (e) { return []; }
}

export const onRequest = async ({ request }) => {
  const url = new URL(request.url);
  const action = (url.pathname.split('/').pop() || '').toLowerCase();
  const cookies = parseCookies(request);
  const accounts = accountsOf(cookies);

  if (request.method === 'GET' && action === 'me') {
    let user = null;
    try { user = cookies.rm_user ? JSON.parse(cookies.rm_user) : null; } catch (e) { user = null; }
    return user ? json({ ok: true, user }) : json({ ok: false });
  }

  if (request.method === 'GET' && action === 'accounts') {
    return json({ ok: true, accounts: accounts.map((a) => ({ email: a.email, name: a.name })) });
  }

  if (request.method !== 'POST') return json({ ok: false, error: 'Metode tidak didukung.' });

  if (action === 'logout') {
    return json({ ok: true }, { 'set-cookie': setCookie('rm_user', '', 0) });
  }

  let body = {};
  try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'Format permintaan tidak valid.' }); }

  if (action === 'login') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    if (!email || !password) return json({ ok: false, error: 'Email dan kata sandi wajib diisi.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: 'Format email tidak valid.' });

    const hit = accounts.find((a) => a.email === email);
    let user;
    if (hit) {
      // 🔴 老用户：不校验密码，直接登录成功，并带出姓名/等级/积分/地址
      user = { ...hit, is_returning: true };
    } else {
      user = {
        name: email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        email, phone: '', points: 0, tier: 'Member baru',
        joined: new Date().toISOString().slice(0, 10), addresses: [],
      };
    }
    user.points = user.points || 0;
    user.tier = user.tier || tierOf(user.points);
    const next = accounts.filter((a) => a.email !== email).concat([{ ...user }]).slice(-8);
    const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    h.append('set-cookie', setCookie('rm_user', JSON.stringify(user)));
    h.append('set-cookie', setCookie('rm_accounts', JSON.stringify(next)));
    return new Response(JSON.stringify({ ok: true, is_returning: !!hit, user }), { status: 200, headers: h });
  }

  if (action === 'register') {
    const name = String(body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    const phone = String(body.phone || '').replace(/[^\d+]/g, '');
    const password = String(body.password || '');
    const password2 = String(body.password2 || '');
    const agree = !!body.agree;

    if (!name || name.length < 2) return json({ ok: false, error: 'Nama lengkap wajib diisi.' });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ ok: false, error: 'Format email tidak valid.' });
    if (!/^(\+?62|0)\d{8,14}$/.test(phone)) return json({ ok: false, error: 'Nomor HP harus 9–15 digit (08xx / +62).' });
    if (password.length < 6) return json({ ok: false, error: 'Kata sandi minimal 6 karakter.' });
    if (password !== password2) return json({ ok: false, error: 'Konfirmasi kata sandi tidak sama.' });
    if (!agree) return json({ ok: false, error: 'Kamu harus menyetujui Syarat & Ketentuan.' });

    const user = {
      name, email, phone, points: 250, tier: 'Member baru',
      joined: new Date().toISOString().slice(0, 10), addresses: [],
    };
    const next = accounts.filter((a) => a.email !== email).concat([user]).slice(-8);
    const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    h.append('set-cookie', setCookie('rm_user', JSON.stringify(user)));
    h.append('set-cookie', setCookie('rm_accounts', JSON.stringify(next)));
    return new Response(JSON.stringify({ ok: true, user }), { status: 200, headers: h });
  }

  if (action === 'update') {
    let user = null;
    try { user = cookies.rm_user ? JSON.parse(cookies.rm_user) : null; } catch (e) { user = null; }
    if (!user) return json({ ok: false, error: 'Belum masuk.' });
    const patch = body || {};
    const merged = { ...user, ...patch };
    if (patch.address) {
      merged.addresses = Array.isArray(user.addresses) ? user.addresses.slice(0, 7).concat([patch.address]) : [patch.address];
      delete merged.address;
    }
    return json({ ok: true, user: merged }, { 'set-cookie': setCookie('rm_user', JSON.stringify(merged)) });
  }

  return json({ ok: false, error: 'Aksi tidak dikenal.' });
};
