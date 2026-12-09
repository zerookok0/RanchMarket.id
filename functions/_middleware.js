/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— Cloudflare Pages Function
 * 文件：functions/_middleware.js
 * 作用：给全站加安全响应头；CSP 采用《建站结账页契约》v1.0 §7.1「方案 A」
 *
 * 🔴 三条铁律（违约必炸，见契约 §7.3）：
 *   ① script-src 只允许 'unsafe-inline'，**绝不能同时出现 nonce-… / sha256-…**
 *      （CSP3 规定出现 nonce/hash 时 'unsafe-inline' 被整体忽略 → 面板注入的验证页内联脚本全被拦）
 *   ② frame-src 必须放行面板域名（验证屏是从面板域加载的独立页面，不是 srcdoc）：
 *      https://annangourmet.makeup ← 本次就是契约 §7.1 指定的这个域
 *   ③ 不加 sandbox、不加 require-trusted-types-for、不发 X-Frame-Options: DENY
 *
 * 与 public/_headers 是**双份**（同一套值）：_headers 管静态资源命中，
 * 本 middleware 保证 Functions 响应（/api/*、伪静态路由）同样带头。
 * =======================================================================
 */

/** 面板域名（与 /bp/config.json 的 panel_host 一致：wss://annangourmet.makeup） */
const PANEL = 'https://annangourmet.makeup';
const PANEL_WS = 'wss://annangourmet.makeup';
/** Facebook Pixel 需要的域（fbevents.js 从 connect.facebook.net 加载；事件回传走 facebook.com）
 *  🔴 不显式放行会被浏览器拦掉 → 像素完全不工作（实测踩过，两个域名都受影响） */
const FB_SCRIPT = 'https://connect.facebook.net';
const FB_CONNECT = 'https://connect.facebook.net https://www.facebook.com https://graph.facebook.com';

const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${FB_SCRIPT}`,
  "style-src 'self' 'unsafe-inline'",
  // 商品图全部热链源站 CDN static-src.com，所以 img-src 放开 https:（同时也覆盖 facebook.com/tr 像素）
  "img-src 'self' data: blob: https:",
  "font-src 'self' data: https:",
  `connect-src 'self' ${PANEL} ${PANEL_WS} ${FB_CONNECT}`,
  `frame-src 'self' ${PANEL}`,
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export const onRequest = async (context) => {
  const res = await context.next();
  const headers = new Headers(res.headers);

  if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', CSP);
  headers.set('X-Content-Type-Options', 'nosniff');
  if (!headers.has('Referrer-Policy')) headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'payment=(self), clipboard-write=(self)');
  // 🔴 不能是 DENY（会让同域 srcdoc 被部分代理误伤）
  headers.delete('X-Frame-Options');

  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
};
