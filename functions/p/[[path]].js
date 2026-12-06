/**
 * =======================================================================
 * 文件：functions/p/[[path]].js
 * /p/<slug>/ps--<id>  →  200 直出 product.html（URL 不变，页面自己从 pathname 取 id）
 * 与源站一致的商品页路径语义（便于原站链接直接改域名就能打开）。
 * =======================================================================
 */
import { serveAsset } from '../_asset-route.js';

export const onRequest = (context) => serveAsset(context, '/product/index.html', 'Produk tidak dapat dimuat.');
