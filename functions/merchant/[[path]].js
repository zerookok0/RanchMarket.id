/**
 * =======================================================================
 * 文件：functions/merchant/[[path]].js
 * 原站店铺链接 /merchant/ranch-market-flagship-store/RAM-70107?... → 200 直出首页
 * 目的：让「照抄原站链接只改域名」也一定能打开（不 404、不跳转丢参数）。
 * =======================================================================
 */
import { serveAsset } from '../_asset-route.js';

export const onRequest = (context) => serveAsset(context, '/index.html', 'Halaman toko tidak dapat dimuat.');
