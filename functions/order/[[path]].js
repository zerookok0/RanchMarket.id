/**
 * =======================================================================
 * 文件：functions/order/[[path]].js
 * /order/<order_number>  →  200 直出 order.html（单号从 URL 里读，不做跳转）
 * 契约 §6.1：成功页由前端 location.href 决定，服务端只负责把页面内容 200 返回。
 * =======================================================================
 */
import { serveAsset } from '../_asset-route.js';

export const onRequest = (context) => serveAsset(context, '/order/index.html', 'Pesanan tidak dapat dimuat.');
