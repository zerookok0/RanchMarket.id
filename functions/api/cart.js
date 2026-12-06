/**
 * =======================================================================
 * 文件：functions/api/cart.js
 * GET /api/cart —— 契约 §5.2（双保险）
 *
 * 购物车在前端 localStorage；结账页把订单快照写进同源 cookie `rm_cart_srv`
 * （SameSite=Lax，由 site/assets/checkout.js 写入）。这里原样解析后返回，
 * 结构必须与 window.__BP_CART__ **完全一致**：
 *   { order_number, currency, total, total_amount, items:[{name,qty,price}], locale }
 * 没有数据时返回空骨架 —— connector 会降级运行，不报错（契约 §5.1 备注）。
 * =======================================================================
 */
export const onRequestGet = async ({ request }) => {
  const cookie = request.headers.get('cookie') || '';
  const m = cookie.match(/(?:^|;\s*)rm_cart_srv=([^;]*)/);
  let cart = null;
  if (m) {
    try { cart = JSON.parse(decodeURIComponent(m[1])); } catch (e) { cart = null; }
  }
  const body = cart || {
    order_number: '',
    currency: 'IDR',
    total: 0,
    total_amount: 'Rp0',
    items: [],
    locale: 'id',
  };
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });
};
