/**
 * =======================================================================
 * 文件：functions/c/[[path]].js
 * /c?c=L1-8 与 /c/<code>  →  200 直出 cat.html（源站改进版类目页）
 * =======================================================================
 */
import { serveAsset } from '../_asset-route.js';

export const onRequest = (context) => serveAsset(context, '/cat/index.html', 'Kategori tidak dapat dimuat.');
