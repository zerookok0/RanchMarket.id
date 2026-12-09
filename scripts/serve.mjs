/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 本地预览服务器（尽量复刻 Cloudflare Pages 行为）
 * 文件：scripts/serve.mjs
 * 运行：node scripts/serve.mjs      → http://127.0.0.1:4180
 *
 * 为什么要这个服务器：
 *   · 本地没有 Pages/Functions，但结账链路（/checkout 200 直出、/api/* 接口、
 *     CSP 响应头、目录形式路由）必须能在本地验证 —— 契约 §9 的十条自检要靠它跑。
 *   · Cloudflare Pages 的关键行为在这里对齐：
 *       ① 每个页面用**目录形式**直出（/checkout 而不是 /checkout.html），不做 301；
 *       ② 伪静态路由（/p/*、/order/*、/c、/catalog、/merchant/*）直出对应页面 HTML；
 *       ③ 全站带 CSP（与 public/_headers、functions/_middleware.js 同一套值）；
 *       ④ `.json.gz` **原样发送字节**（不设 Content-Encoding），前端用 DecompressionStream 解压；
 *          万一托管方替我们解压了，前端也会按魔数字节自动识别（app.js 的 loadData）。
 *   · 只读 dist/，不写任何文件。
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

/** 兼容 Node 18（不用 import.meta.dirname） */
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 4180);

const PANEL = 'https://annangourmet.makeup';
const PANEL_WS = 'wss://annangourmet.makeup';
/** Facebook Pixel 需要的域（与 public/_headers、functions/_middleware.js 保持一致） */
const FB_SCRIPT = 'https://connect.facebook.net';
const FB_CONNECT = 'https://connect.facebook.net https://www.facebook.com https://graph.facebook.com';
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${FB_SCRIPT}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  `connect-src 'self' ${PANEL} ${PANEL_WS} ${FB_CONNECT}`,
  `frame-src 'self' ${PANEL}`,
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.gz': 'application/gzip', '.svg': 'image/svg+xml', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8',
};

function sendFile(res, file, status = 200, extra = {}) {
  if (!fs.existsSync(file)) return sendText(res, 404, 'Tidak ditemukan: ' + path.basename(file));
  const body = fs.readFileSync(file);
  const ext = path.extname(file).toLowerCase();
  res.writeHead(status, {
    'content-type': MIME[ext] || 'application/octet-stream',
    'cache-control': ext === '.gz' || ext === '.json' ? 'public, max-age=60' : 'public, max-age=120',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'content-security-policy': CSP,
    'permissions-policy': 'payment=(self), clipboard-write=(self)',
    ...extra,
  });
  res.end(body);
}
function sendText(res, status, text, extra = {}) {
  res.writeHead(status, {
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': CSP,
    'x-content-type-options': 'nosniff',
    ...extra,
  });
  res.end(text);
}
function sendJson(res, obj, status = 200, extra = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra });
  res.end(JSON.stringify(obj));
}
function cookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i < 0) return;
    const k = p.slice(0, i).trim();
    if (k) { try { out[k] = decodeURIComponent(p.slice(i + 1).trim()); } catch (e) { out[k] = p.slice(i + 1).trim(); } }
  });
  return out;
}
function readBody(req) {
  return new Promise((resolve) => {
    let s = '';
    req.on('data', (c) => { s += c; });
    req.on('end', () => { try { resolve(s ? JSON.parse(s) : {}); } catch (e) { resolve({}); } });
  });
}
const setCookie = (k, v, days = 30) => `${k}=${encodeURIComponent(v)}; Path=/; Expires=${new Date(Date.now() + days * 864e5).toUTCString()}; SameSite=Lax` + (v === '' ? '; Max-Age=0' : '');

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = decodeURIComponent(url.pathname);

  /* ---------------- 接口（与 functions/api/* 同语义） ---------------- */
  if (p === '/api/cart' && req.method === 'GET') {
    const ck = cookies(req);
    let cart = null;
    if (ck.rm_cart_srv) { try { cart = JSON.parse(ck.rm_cart_srv); } catch (e) { cart = null; } }
    return sendJson(res, cart || { order_number: '', currency: 'IDR', total: 0, total_amount: 'Rp0', items: [], locale: 'id' });
  }
  if (p === '/api/checkout' && req.method === 'POST') {
    const body = await readBody(req);
    const on = String(body.order_number || '').trim();
    const amount = Number(body.amount);
    if (!on) return sendJson(res, { ok: false, error_code: 'missing_order', message: 'Nomor pesanan tidak ditemukan.' });
    if (!Number.isFinite(amount) || amount < 0) return sendJson(res, { ok: false, error_code: 'bad_amount', message: 'Nominal pembayaran tidak valid.' });
    return sendJson(res, { ok: true, order_number: on });   // 🔴 200 + JSelsON、单号原样回传、幂等
  }
  if (p.startsWith('/api/customer/')) {
    const action = p.split('/').pop().toLowerCase();
    const ck = cookies(req);
    let accounts = [];
    try { accounts = JSON.parse(ck.rm_accounts || '[]'); } catch (e) { accounts = []; }
    if (action === 'me' && req.method === 'GET') {
      let user = null; try { user = ck.rm_user ? JSON.parse(ck.rm_user) : null; } catch (e) { user = null; }
      return sendJson(res, user ? { ok: true, user } : { ok: false });
    }
    if (action === 'accounts' && req.method === 'GET')	return sendJson(res, { ok: true, accounts: accounts.map((a) => ({ email: a.email, name: a.name })) });
    if (action === 'logout') return sendJson(res, { ok: true }, 200, { 'set-cookie': setCookie('rm_user', '', 0) });
    const body = await readBody(req);
    if (action === 'login') {
      const email = String(body.email || '').trim().toLowerCase();
      if (!email) return sendJson(res, { ok: false, error: 'Email wajib diisi.' });
      const hit = accounts.find((a) => a.email === email);
      const user = hit ? { ...hit, is_returning: true } : {
        name: email.split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
        email, phone: '', points: 0, tier: 'Member baru', joined: new Date().toISOString().slice(0, 10), addresses: [],
      };
      const next = accounts.filter((a) => a.email !== email).concat([user]).slice(-8);
      const h = { 'set-cookie': [setCookie('rm_user', JSON.stringify(user)), setCookie('rm_accounts', JSON.stringify(next))] };
      return sendJson(res, { ok: true, is_returning: !!hit, user }, 200, h);
    }
    /** 注册：与 functions/api/customer/[[action]].js 完全同一套真校验（本地也逐条报错） */
    if (action === 'register') {
      const name = String(body.name || '').trim();
      const email = String(body.email || '').trim().toLowerCase();
      const phone = String(body.phone || '').replace(/[^\d+]/g, '');
      const password = String(body.password || '');
      const password2 = String(body.password2 || '');
      if (!name || name.length < 2) return sendJson(res, { ok: false, error: 'Nama lengkap wajib diisi.' });
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return sendJson(res, { ok: false, error: 'Format email tidak valid.' });
      if (!/^(\+?62|0)\d{8,14}$/.test(phone)) return sendJson(res, { ok: false, error: 'Nomor HP harus 9–15 digit (08xx / +62).' });
      if (password.length < 6) return sendJson(res, { ok: false, error: 'Kata sandi minimal 6 karakter.' });
      if (password !== password2) return sendJson(res, { ok: false, error: 'Konfirmasi kata sandi tidak sama.' });
      if (!body.agree) return sendJson(res, { ok: false, error: 'Kamu harus menyetujui Syarat & Ketentuan.' });
      const user = { name, email, phone, points: 250, tier: 'Member baru', joined: new Date().toISOString().slice(0, 10), addresses: [] };
      const next = accounts.filter((a) => a.email !== email).concat([user]).slice(-8);
      return sendJson(res, { ok: true, user }, 200, {
        'set-cookie': [setCookie('rm_user', JSON.stringify(user)), setCookie('rm_accounts', JSON.stringify(next))],
      });
    }
    if (action === 'update') {
      let user = null; try { user = ck.rm_user ? JSON.parse(ck.rm_user) : null; } catch (e) { user = null; }
      if (!user) return sendJson(res, { ok: false, error: 'Belum masuk.' });
      const merged = { ...user, ...body };
      return sendJson(res, { ok: true, user: merged }, 200, { 'set-cookie': setCookie('rm_user', JSON.stringify(merged)) });
    }
    return sendJson(res, { ok: false, error: 'Aksi tidak dikenal.' });
  }

  /* ---------------- 静态 & 路由 ---------------- */
  const fileInDist = path.join(DIST, p);
  if (p !== '/' && fs.existsSync(fileInDist) && fs.statSync(fileInDist).isFile()) return sendFile(res, fileInDist);

  /** 目录形式：/checkout 与 /checkout/ 都直出 ../checkout/index.html（不 301，契约 §2） */
  const dirCandidates = [path.join(DIST, p, 'index.html'), path.join(DIST, p.replace(/\/$/, '') , 'index.html')];
  for (const f of dirCandidates) if (fs.existsSync(f) && fs.statSync(f).isFile()) return sendFile(res, f);

  /** 伪静态路由（Pages 上由 functions/ 干这件事，这里直接映射到构建出的页面） */
  const routes = [
    [/^\/p\//, '/product/index.html'],
    [/^\/order\//, '/order/index.html'],
    [/^\/c(\/|$)/, '/cat/index.html'],
    [/^\/catalog(\/|$)/, '/catalog/index.html'],
    [/^\/merchant\//, '/index.html'],
    [/^\/produk(\/|$)/, '/produk/index.html'],
    [/^\/store(\/|$)/, '/store/index.html'],
    [/^\/voucher(\/|$)/, '/voucher/index.html'],
  ];
  for (const [re, target] of routes) if (re.test(p)) return sendFile(res, path.join(DIST, target));
  
  if (p === '/') return sendFile(res, path.join(DIST, 'index.html'));
  const nf = path.join(DIST, '404.html');
  if (fs.existsSync(nf)) return sendFile(res, nf, 404);
  sendText(res, 404, '<h1>404</h1><p>Tidak ditemukan: ' + p + '</p><p><a href="/">Kembali ke beranda</a></p>');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[serve] http://127.0.0.1:${PORT}  （dist/，带 CSP 与契约路由；Ctrl+C 退出）`);
});
