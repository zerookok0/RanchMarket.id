/**
 * =======================================================================
 * 文件：functions/catalog/[[path]].js
 * /catalog?cat=<店铺 Katalog 名> 与 /catalog/<name>  →  200 直出 catalog.html
 * =======================================================================
 */
import { serveAsset } from '../_asset-route.js';

export const onRequest = (context) => serveAsset(context, '/katalog/index.html', 'Katalog tidak dapat dimuat.');
