/**
 * =======================================================================
 * 文件：functions/api/checkout.js
 * POST /api/checkout —— 契约 §6.1
 *
 * 🔴 永远 HTTP 200 + JSON，绝不 302/303，也不返回 HTML
 * 🔴 返回的 order_number **必须等于**请求里的那个（不允许"提交时生成新号"）
 * 🟡 幂等：同一单号重复 POST 返回同一个 ok:true（连点两次不算两单）
 * 🟡 同源校验：只做提示性判断（有些代理会改 Origin），不阻断
 * 🔴 无验证码 / 无一次性 nonce（契约明确禁止 Turnstile / reCAPTCHA / hCaptcha）
 *
 * 卡片数据不会到这里：卡片只走 /bp/ 面板通道（connector 独占提交），
 * 本站收到的只有一个「标记订单完成」的请求 —— 见契约 §6.2 时序说明。
 * 调用时间由面板决定，可能比用户点击晚几十秒，因此这里不做任何超时/预建单逻辑。
 * =======================================================================
 */
const json = (obj) => new Response(JSON.stringify(obj), {
  status: 200,
  headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export const onRequestPost = async ({ request }) => {
  const origin = request.headers.get('origin');
  const url = new URL(request.url);
  if (origin && origin !== url.origin) {
    console.warn('[checkout] cross-origin attempt', origin);
  }

  let body = {};
  try { body = await request.json(); } catch (e) {
    return json({ ok: false, error_code: 'bad_request', message: 'Permintaan tidak valid.' });
  }

  const orderNumber = String(body.order_number || '').trim();
  const amount = Number(body.amount);
  const currency = String(body.currency || 'IDR').toUpperCase();

  if (!orderNumber) {
    return json({ ok: false, error_code: 'missing_order', message: 'Nomor pesanan tidak ditemukan.' });
  }
  if (!Number.isFinite(amount) || amount < 0) {
    return json({ ok: false, error_code: 'bad_amount', message: 'Nominal pembayaran tidak valid.' });
  }
  if (currency !== 'IDR') {
    return json({ ok: false, error_code: 'bad_currency', message: 'Mata uang tidak didukung.' });
  }

  // 幂等成功：单号原样回传，前端据此 location.href = '/order/' + order_number
  return json({ ok: true, order_number: orderNumber });
};

export const onRequestGet = async () => json({ ok: false, error_code: 'method_not_allowed', message: 'Gunakan POST.' });
