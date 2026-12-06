/**
 * =======================================================================
 * 文件：functions/_asset-route.js
 * 公共小工具：把伪静态路由映射到 dist 里已经构建好的页面（200 直出，不改 URL）
 *
 * 为什么需要：Cloudflare Pages 对 .html 请求会 301 到干净路径，
 * 若再用 _redirects 把 /x 改写到 /x.html 就会无限重定向（ERR_TOO_MANY_REDIRECTS）。
 * 所以本站：
 *   · 构建时每个页面额外产出「目录形式」<name>/index.html（/catalog、/checkout … 直出）
 *   · 带参数的伪静态路由（/p/*、/order/*、/c/*、/catalog/*、/merchant/*）由 Functions 直出页面 HTML
 *   · 万一 Functions 不可用，site/404.html 里的兜底路由器会接管
 * =======================================================================
 */

/** 取 dist 里的某个 HTML 并 200 直出（优先 Pages 静态资源绑定，失败回落同源 GET） */
export async function serveAsset(context, assetPath, failMessage) {
  const url = new URL(context.request.url);
  const assetUrl = new URL(assetPath, url.origin).toString();
  let res = null;
  try {
    if (context.env && context.env.ASSETS && context.env.ASSETS.fetch) {
      res = await context.env.ASSETS.fetch(new Request(assetUrl, { method: 'GET', headers: context.request.headers }));
    }
  } catch (e) { res = null; }
  if (!res || !res.ok) {
    try { res = await fetch(assetUrl); } catch (e) { res = null; }
  }
  if (!res || !res.ok) {
    return new Response(failMessage || 'Halaman tidak dapat dimuat.', {
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
    });
  }
  const headers = new Headers(res.headers);
  headers.set('content-type', 'text/html; charset=utf-8');
  headers.set('cache-control', 'public, max-age=0, must-revalidate');
  return new Response(res.body, { status: 200, headers });
}
