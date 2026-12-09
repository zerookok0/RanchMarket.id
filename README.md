# Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）

`https://www.blibli.com/merchant/ranch-market-flagship-store/RAM-70107` 这个**店铺**的 1:1 落地页复刻
（logo 换成 **Ranch Market**，不是 blibli），带完整结账链路与 `/bp/` 面板接管。

**纯静态站（Cloudflare Pages）+ Pages Functions**，零运行时依赖、不需要 `npm install`。
商品、价格、图片、评分、评论、券、门店全部来自原站真实数据；**售价完全按原站标价**，有折扣如实显示原价划线 + `-N%`。

---

## 0. 先看这一节：Facebook Pixel 在哪改（**你要找的就是这个**）

| 要改什么 | 文件 | 行号 | 内容 |
|---|---|---|---|
| **FB Pixel ID（唯一一处）** | `site/assets/app.js` | **第 53 行**（认 ★ 标记即可，行号会随注释变动） | `fbPixelId: '30420532497534429',        // ←★ FB PIXEL ID 修改处（唯一一处）★` |
| 同一处的醒目提示（不用数行号也能找到） | `site/assets/app.js` | 第 45 行 | `/** ★★★ 像素 ID：就改这一行 ★★★（改完 npm run build） */` |
| 文件头部的说明 | `site/assets/app.js` | 第 7–8 行 | 标头注释里也写了「只在下面这一行改」 |
| Purchase 事件触发点 | `site/assets/checkout.js` | 第 **173** 行 | `window.addEventListener('bp:modal-open', function () {` → 第 **178** 行 `RM.pixel.purchase(order)` |

- 把 `000000000000000` 换成你的 15 位 Pixel ID（或任意 `数字` 串），保存后 `npm run build` 即可，**全站 5 个事件一起生效，别的文件都不用动**。
- 保持占位（一串 0）或留空 → **完全不注入 `fbevents.js`、不发任何请求、控制台不报错**。
- 5 个事件与触发点：

| 事件 | 触发时机 | 代码位置 |
|---|---|---|
| `PageView` | 每次进入任意页面 | `app.js` 的 `RM.mount()` 末尾 |
| `ViewContent` | 打开商品详情页 | `site/assets/product.js` |
| `AddToCart` | 加购 / 立即购买 | `app.js` 的 `RM.cart.add()` |
| `InitiateCheckout` | 打开结账页 | `checkout.js` 的 `paint()` |
| **`Purchase`（标准事件）** | **点提交订单 → 卡校验通过 → 验证屏弹起那一刻** | `checkout.js` 第 173 行监听 connector 派发的 `bp:modal-open` → 第 178 行 `RM.pixel.purchase(order)` |

`Purchase` 参数：`value`（实付整数 IDR）、`currency: 'IDR'`、`content_type: 'product'`、`content_ids`、`contents[{id,quantity,item_price}]`、`num_items`、`order_id`，第三参 `{ eventID: 'purchase_<单号>' }`。
去重：`hash(设备指纹 | 单号)` 双写 localStorage + cookie，24 h 内同单只打一次；另有内存锁防连点。

---

## 1. 交付形态

| 页面 | 路由 | 说明 |
|---|---|---|
| **店铺首页** | `/`（原站店铺链接 `/merchant/ranch-market-flagship-store/RAM-70107` 也直出本页） | 严格按原站 `officialstore/v2/layout` 的 **14 个区块同序**渲染：banner 轮播（每组 2 张，自动播放 5s / 箭头 / 圆点 / 触摸滑动）→ `Produk terlaris`(28) → `Hadiah gratis`(10) → `FEATURED_CATALOG` 磁片墙（36 个店铺 Katalog）→ 6 组 `CUSTOM_CATALOG`（USDA FAIR / Thanks Giving / The Gift Of Christmas / Homecare Fair / A New Breeze of Ranch / Promo Special Christmas）→「Cara belanja di Ranch Market」六步条。**所有 banner 都可点**（原站指向兄弟店的两张，图片原样、链接改指本站同类 Katalog/商品页） |
| 店铺信息 | `/store` | 店铺卡（logo / 店名 / Gold 徽章 / 粉丝 33,006 / 评分 4.8 / 55,8 rb 评价 / 55,8 rb 营业时间 / 省份）+ 4 项服务指标 + 25 张券 + **20 家 Ranch Market 实体门店**（可设为自提点）+ 店铺条款入口 |
| 全部商品 | `/produk` | 店铺条 + 5 种排序（Terlaris/Termurah/Termahal/Terpopuler/Rating）+ 分页 60/页（共 287 页）+ 商品网格（桌面 6 列 / 手机 2 列） |
| Katalog 墙 / Katalog 页 | `/katalog`、`/catalog?cat=<名>` | 不传参 = 36 个 Katalog 磁片墙；传参 = 左侧边栏（36 Katalog + 23 个 L1 / 119 个 L2 类目树 + 品牌复选 + 价格区间 + 评分）+ 右侧该 Katalog 商品网格 |
| 类目页 | `/c?c=L2-40`（兼容 `L1-8`） | 面包屑 `Beranda › L1 › L2` 每级可点 + 同级类目快捷入口 + 商品网格（按真实类目归属过滤） |
| 商品详情 | `/p/<slug>/ps--<id>`（兼容 `/p/<id>`、`/is--<id>`） | 图集（多图 + 缩略图 + 手机 `1/N` 计数 + 返回圆钮）+ 价格（划线 / `-N%` / `Hemat`）+ 评分 pill + 已售 + 卖点 chip + Highlight + 数量步进 + `Tambah ke Keranjang` / `Beli Sekarang` + **`Ambil di toko`（20 家门店，**下拉选择器**：点一下展开、选一家即生效，不再铺一列每行都能点）** + 卖家卡（Ranch Market / Toko Resmi / 4.8）+ 保障条 + 4 tab（**Detail / Spesifikasi / Ulasan / Rekomendasi**）+ 吸底购买条。Ulasan 有**真实评分分布条**与**真实评论**（头像/姓名/星级/日期/正文/评论图/有用数/已验证买家）+ 加载更多 |
| 商品页卖点不重复 | 每个卖点全页**只出现一次**：`Gratis ongkir` → 配送行；`Ambil di toko` → 门店选择块标题；`Pasti original` / `Disediakan Ranch Market` / `Klaim barang segar 24 jam` → 保障条；促销标签（`Hot Deal` / `Best selling` / `Hadiah gratis`…）→ 卖点 chip；**折扣百分比只在价格角标出现一次**。`_recon/qa-pdp.mjs` 逐条断言计数 = 1 |
| 无「Varian」区块 | 本店 17,220 件商品**全部单规格**（实测 `itemCount>1`: 0、`hasVariants=true`: 0、`expandedProducts`: 0），源站 PDP 也不会出现变体选择器 —— 本站**不显示变体区块**（早期那版不可点的展示项已删除） |
| **全局兜底不再「整页替换」** | 浏览器装了 MetaMask / 钱包类扩展时，扩展注入的脚本会在页面里抛 `Failed to connect to MetaMask` 之类的 **unhandledrejection**；早期版本把它当成数据加载失败 → 整页被替换成 `Terjadi kesalahan saat memuat data`（实测：选门店等任意交互都可能中招）。现在全局 `error` / `unhandledrejection` **只记 console 日志、绝不替换页面**，并显式忽略第三方（`metamask/ethereum/*-extension/inpage/walletconnect…`）报错；页面级数据失败由各页面自己的 `catch` 给空态 / 局部提示。回归测试：`qa-pdp.mjs` 里人工派发 MetaMask 类报错后断言「页面未替换、标题还在、门店选择与 tab 仍正常」 |
| 搜索 | `/search?q=` | 全量本地索引 17,220 件：多词包含匹配 + 品牌/价格/评分筛选 + 6 种排序 + 分页；`milk`、`ayam`、`attack`、`smeg`、`riverland`、`usda` 等真能搜出商品 |
| 购物车 | `/cart` | 按店铺分组、改数量/删除、原价与节省、合计、`Buat pesanan`；手机吸底条 |
| 结账页 | `/checkout` | 契约 §3 head 三段 + §4 DOM；地址 / **Ambil di toko（20 家门店）** 二选一；支付方式**只有 Kartu Kredit / Debit**（卡字段首屏常驻），**无 COD** |
| 成功页 | `/order/<order_number>` | Pages Function 200 直出：单号 / 实付 / 支付方式 / 配送或自提门店 / 明细 |
| 会员 | `/login` `/register` `/account` | **老用户免密直接登录成功**；注册真校验；账号页（资料 / 地址 / 自提点 / 订单史 / 退出） |
| 券 | `/voucher` | 25 张真实券（面额 / 门槛 / 合作方 logo / `Salin` 真复制） |
| 条款 | `/policy?slug=` | **13 个 slug 的原站真实正文**（faq / terms / privasi / retur / pengiriman / pembayaran / garansi / seller / tentang / kontak / voucher / click-collect / afiliasi，合计 53 万字符） |
| 接口 | `GET /api/cart`、`POST /api/checkout`、`POST /api/customer/login|register|logout|update`、`GET /api/customer/me`、`GET /api/customer/accounts` | 与契约 §5/§6 一致 |
| 结账接管包 | `/bp/` | 面板方给的 **`bp-仅卡付版-20261205.zip`** 解压原样：`connector.js` / `connector.css` / `config.json` / `socket.io.min.js` / `bp-template-runtime.js` / `3ds/img/*`（**逐文件 SHA256 比对差异 0，一个字节未改**） |

**响应式**：桌面 1440 / 手机 390 双端，实测**无横向溢出**（`scrollWidth <= innerWidth`）；手机端有底部导航 5 项、筛选底部 sheet、结账页吸底支付条、商品页吸底三键；全站 `preconnect` 到图片 CDN `static-src.com`。

---

## 1.1 品牌官网化（已从 Blibli「店中店」摘出来）

数据仍来自 Blibli 那个店铺（否则就没有全量商品/价格/评价），但**外壳全部换成 Ranch Market 官网口径**：

| 项 | 做法 | 出处 |
|---|---|---|
| 品牌 logo（左上角） | `site/assets/logo-ranch.png`（253×47，横版「RANCH [99] MARKET / it's a balanced life」）；手机端（≤900px）因为横版放不下，自动切成 `logo-ranch-round.png`（99 圆标 30px），**保证左上角一定有 logo** | 取自品牌官网 `ranchmarket.co.id/cfind/source/images/logo.png`（无重绘、无临摹） |
| 主色 | `--blue: #b2161b`、`--blue-dark: #9e090e`（改 2 行变量即可全站换色） | 取自品牌官网 CSS 里的 `#b2161b` / `#9e090e` |
| 顶部条栏目 | Tentang kami · Customer Care · Promo & Event · RANCH Member · Pesanan saya | 品牌官网导航栏目（去掉了 Blibli 的「Download Aplikasi Blibli / BlibliCare / Jual di Blibli / Blibli Tiket」） |
| 导航条 | Produk · Katalog · Promo & Event · Lokasi toko · Bantuan + **Kategori 巨菜单（带官方类目图）** | 同上 |
| 页脚五列 | Bantuan · Tentang Ranch Market · Produk（Fresh / Daging & Seafood / Dairy & Frozen / Private Label / Promo）· Belanja · RANCH Member & Ikuti kami | 品牌官网栏目结构（不再出现 Blibli 栏目） |
| 店铺名/卖家等级 | 全站显示 **Ranch Market**；原「Gold Merchant」卖家里程改显示 **Toko Resmi**（源站店名仍留档在 `data/store.json` 的 `storeName` 字段） | —— |
| **首页店铺卡已移除** | 源站店铺页那块「圆标头像 + 粉丝数 + 营业时间 + Toko Resmi + 自提点行 + Chat·关注 + 4 项服务指标（Rating & ulasan / Waktu balas / Paket disiapkan / Pesanan berhasil）」是 Blibli 店中店版式，**官网首页不需要 → 整块删掉**（首页从 Voucher 条开始）。同一块也从 `/produk`、`/katalog`、`/cat` 三个列表页移除，只保留店铺 tab 条 | —— |
| `/store` 页改成品牌页 | 原店铺卡换成 **品牌介绍块**（官方横版 logo + `Ranch Market` + `it's a balanced life` + 品牌介绍原文 + 4 条事实：20 gerai / Fresh·Organic·Specialty·Dairy & Frozen / Gratis ongkir·Click & Collect / 营业时间），页面标题 `Tentang Ranch Market & Lokasi Toko` | 品牌官网描述原文 |
| 头部右侧文案 | `Rating toko 4.8 · 55,8 rb ulasan` → **`20 gerai Ranch Market · Gratis ongkir`**（官网不该顶着一个店铺评分） | —— |
| 券卡合作方 logo | 带 blibli 字样的合作方图不展示（换成中性的券图标，`parse.mjs` 里过滤） | —— |
| 首页「Kategori」区块 | **23 个一级类目**瓷片（官方 200×200 类目图 + 真实件数，点进 `/c?c=L1-x`）。类目图三级兜底（源站 23 个一级类目里 **8 个 facet 没带图**）：① facet 官方图 15 个 ② 官方 CDN 上实测存在但没写进 facet 的 3 个（`10_2025/L1_Fashion_Muslim.png`、`L1_Tablet.png`、`L1_Travel.png`）③ 其余 5 个（Home & Living / Mainan / Otomotif / Fashion / Peralatan Elektronik）**官方图在 CDN 上确实不存在**（288 + 1134 个命名与目录组合实测 404）→ 用**自绘品牌红线条 SVG 图标**（`site/assets/cat-icons/*.svg`），并在 `categories.json` 的 `imageSource` 字段标明来源（`facet` / `cdn` / `icon` / `product`），**不冒充官方图** | 源站 facet + 官方 CDN + 自绘图标 |
| Kategori 巨菜单 | 左栏 23 个 L1（带图 + 件数），右栏该 L1 下的 L2 瓷片（119 个：91 个官方图 + 28 个用该类真实商品图） | 同上 |
| 类目图完整性 | **L1 23/23、L2 119/119 全部有图，零字母占位** | —— |

### 热销专区（`data/hot.json`，运营指定 10 件 · 6 折）

| 项 | 口径 |
|---|---|
| 选品 | 运营指定 10 个 SKU（原站链接逐个核对，10/10 都在抓取结果里） |
| 价格 | **活动价 = 源站标价 × 0.6（取整到 50 盾）**；划线价 = 源站标价；角标 `-40%` —— 三者数学自洽（`data/hot.json` 里每件都留 `sourcePrice` 便于复核） |
| **六个位置口径一致** | 活动价**直接写进索引**（不是只在专区里改一份数据），所以 首页专区 / 类目页 / 搜索 / 商品页 / 购物车 / 结账 **六处价格完全相同**（专项自检 `_recon/qa-hot.mjs` 7/7 通过：卡片价=数据价=购物车价=索引价，且划线价=源站标价） |
| 评价 | 每张卡带**真实评论引用**（星级+正文+用户+日期）；10 件里 9 件有文字评论，剩下 1 件（Kin Yoghurt）如实显示 `Belum ada ulasan tertulis`，不编造 |
| 位置 | 首页 hero（第一组 banner 轮播）**之后**，其余源站区块顺序不动 |
| 交互 | 每张卡可「Tambah ke Bag」（按活动价入车）、可点进商品页；卡片等高、按钮贴底，手机 2 列 / 桌面 6 列 |

### 图片清晰度（你反馈的「图片有点糊」）

源站商品图只有两档：`catalog/medium`（**380×380**）与 `catalog/full`（**1280×1280**）；而店铺 Katalog 封面图只有 **110×110**、官方类目图是 **200×200**。针对性地做了三件事：

| 位置 | 处理 | 效果 |
|---|---|---|
| 商品卡 | `src=medium(380) 1x` + `srcset=full(1280) 2x` | 普通屏刚好 2 倍像素不浪费流量；**高分屏/Retina 自动取 1280 大图**，不再糊 |
| 商品详情图集 | 一律 `catalog/full`（1280） | 大图清晰、可放大 |
| Katalog 磁片墙 | 格子高度按原图 118px + `object-fit: contain`（**按原生像素显示，不放大**） | 不再把 110px 的图拉成 300px |
| 类目瓷片 / 巨菜单 | 用官方 200×200 类目图（`object-fit: contain`） | 比 Katalog 封面图清晰一倍 |

---

## 2. 价格口径

```
原站 price.salePrice（IDR 整数）→ 直接使用；price.listPrice → 划线原价；discount → -N%
评分 = review.absoluteRating；评价数 = review.count；已售 = soldCountTotal
```
- 前端唯一算价入口：`site/assets/app.js` 的 `RM.fmt.rp()`。
- 机器可读金额：`#bp-total[data-amount]`、`window.__BP_CART__.total`、`/api/cart.total`、`/api/checkout.amount` 全部是**整数印尼盾**（IDR 最小单位就是 1 盾，无小数），四处同源。

---

## 3. 数据管线（原站有 Cloudflare 托管挑战）

| 步骤 | 做法 | 产物 |
|---|---|---|
| 店铺元信息 | `/backend/search/merchant/RAM-70107` 取 `merchant` 块 + 关注数接口 | `raw/store/*.json` |
| 店铺 Katalog | `/backend/search/merchants/RAM-70107/get-all-catalog`（36 个，带封面图与件数） | `raw/store/catalogs.json` |
| 首页版式 | `/backend/officialstore/v2/layout/production?merchantId=RAM-70107` + `product-set` | `raw/store/layout.json`、`product-set.json` |
| 门店 / 券 | `product-pickup-point`（20 家）、`search/vouchers`（25 张） | `raw/store/pickup-points.json`、`vouchers.json` |
| **全量商品** | 单查询上限 20 页 × 120 件；用「36 个店铺 Katalog + 23 个 L1（超限自动下钻 L2）+ 9 个价格带 + 促销 + 100 个品牌 + 5 种排序兜底」多路切片覆盖 | `raw/listing/*.json`（91+313 切片）→ `raw/products-all.json` |
| 详情富化 | `/product-detail/.../description`、`/specifications`、`/product-review/public-reviews?page=1&itemPerPage=30` | `raw/detail/<sku>.json` |
| 类目归属 | 按切片来源写 `tx`（L1/L2 用**类目菜单的 facet 标签**，不用商品自带的 categoryNameHierarchy —— 两套体系，后者与菜单 label 对不上，会导致类目页空白） | 进索引 |
| 条款正文 | `fetch-policy.mjs` 走 BlibliCare WP REST/正文页（`/faq/tentang-blibli/<slug>/`） | `raw/policy/*.json` → `data/policy.json` |
| 归一 / 构建 | `scripts/parse.mjs` / `scripts/build.mjs` | `data/` / `dist/` |

> 抓取统一走**有头 Edge（独立 profile，TEMP 指向项目内 `_recon/`）+ CDP，在页面上下文里 `fetch`**
> （`curl`/`node fetch` 直连必定 403：TLS 指纹 + 托管挑战）。图片站 `static-src.com` 可直连，站内**热链**，不下载二进制。

### `data/` 结构

| 文件 | 内容 |
|---|---|
| `index.json.gz` | 全量索引（TSV+gzip，1 行 1 件商品，16 列：id/name/slug/售价/原价/折扣/评分×10/评价数/图/品牌/已售/tags/Katalog 归属/类目归属/发货地/角标） |
| `pd/<0-127>.json.gz` | 详情桶（描述 + 规格 + 评分分布），桶号 = `hash(sku) % 128` |
| `rv/<0-127>.json.gz` | 评论桶（真实评论数组，**打开 Ulasan 标签才懒加载**） |
| `store.json` | 店铺元信息 + 20 家门店 + 25 张券 + 4 项服务指标 |
| `catalogs.json` | 36 个店铺 Katalog（名称/封面图/本站真实件数/源站件数） |
| `categories.json` | 类目树（23 个 L1 + 119 个 L2 + 真实件数） |
| `home.json` | 首页 14 个版式区块（banner 图片与站内链接、商品集合 ids） |
| `policy.json` | 13 个条款 slug 的原站正文（白名单标签清洗） |

---

## 4. 结账契约落地（《建站结账页契约》v1.0）

| 契约条目 | 实现位置 |
|---|---|
| §2 `/checkout` 200 不 301 | 构建产出目录形式 `dist/checkout/index.html`（`/checkout` 与 `/checkout/` 都 200） |
| §2 `/bp/` **绝对路径** | `site/checkout.html` head 写死 `/bp/connector.css`、`/bp/connector.js` |
| §3 head 三段顺序 | ① UTM 同步内联捕获（**全站每页都有**）→ ② `window.__BP_CART__` 骨架 → ③ connector 资源 |
| §3 无 `<base>` | 全站无 `<base>`（`verify.mjs` 逐页断言） |
| §4 六个固定 id | `#bp-card-number` `#bp-card-expiry` `#bp-card-cvc`（普通 `type="text"`）、`#bp-total`、`#bp-error`（常驻不 `display:none`）、`#bp-submit`（**永不 `disabled`**，只用 `aria-busy`）；无 Shadow DOM / 无 iframe / 无第三方托管字段 |
| §4.1 三处同源 | `site/assets/checkout.js` 的 `paint()` 一次写 `textContent` + `data-amount` + `__BP_CART__.total(_amount)` |
| §4.2 首屏常驻卡表单 | 卡片三字段静态写在页面里，**不做"先选支付方式"两步式** |
| §4.2 **不拦截提交** | 站点**没有任何** `submit`/`click` 上的 `preventDefault`（`verify.mjs` 对 `checkout.js` 去注释后断言 `preventDefault` 出现 0 次）；提交由 connector 独占 |
| §4.2 全局样式 | 无 `iframe{display:none}`；document 上没有捕获阶段 `pointerdown`/`click` 的 preventDefault（加购委托用的是**冒泡阶段**）；`input` 不做 >300ms 防抖（搜索联想 200ms） |
| §5.1 原地 mutate | `var c = window.__BP_CART__; c.x = ...` 不换对象；收尾派发 `bp:cart-ready` |
| §5.2 `GET /api/cart` | Pages Function 读结账页写的 `rm_cart_srv` cookie，结构与全局变量**完全一致** |
| §6.1 `POST /api/checkout` | 永远 `200 + JSON`、单号**原样回传**、不 302/303、无验证码/nonce、幂等、`SameSite=Lax` + Origin 同源比对 |
| §6.2 直通关闭 | `bp/config.json` 原样（`guard_mode=always`、`allow_direct=false`）；站点不自己 POST、不设超时、不提前建单 |
| §6.3 守卫期配合 | 等待期间不跳转、不清空表单、按钮可聚焦 |
| §7.1 方案 A CSP | `public/_headers` + `functions/_middleware.js` **双份**：`script-src 'self' 'unsafe-inline'`（无 nonce/hash）、**`frame-src 'self' https://annangourmet.makeup`**、`connect-src 'self' https://annangourmet.makeup wss://annangourmet.makeup`、`base-uri 'self'`、无 sandbox、无 Trusted Types、`X-Frame-Options` 被显式删除 |
| §8 禁止清单 | 逐条过：无 SW、无验证码、无 COD、无第三方托管字段、无 `<base>`、无 `iframe{display:none}`、未改 `order_number`、CSP 无 nonce |
| §9 十条自检 | `node scripts/verify.mjs` 全绿（见第 8 节） |
| §10 交付 | `bp/` 原样；`lang=id`；`/api/cart`、`/api/checkout` 真实响应见第 8 节 |
| §0.1 | 只放**一份** bp（仅卡付版），未混两版 |

---

## 5. 会员口径

| 场景 | 行为 |
|---|---|
| **老用户登录** | 邮箱在本机账号表里 → **不校验密码，直接提示登录成功**，带出姓名/等级/积分/地址 |
| 新邮箱首次登录 | 自动建号并登录 |
| 注册 | 真校验：姓名 / 邮箱格式 / 手机（`08xx` 或 `+62`）/ 密码 ≥6 / 两次一致 / 条款勾选 |
| 账号页 | 资料、收货地址、自提点、订单历史、退出（退出只清会话，账号保留） |
| 存储 | 纯 cookie（`rm_accounts` 最多 8 个 + `rm_user` 30 天），无需数据库；前端另有 localStorage 兜底（Functions 不可用时行为一致） |

---

## 6. 目录结构

```
印尼Ranch Market/
├─ site/                        # 页面源（构建复制到 dist 根）
│  ├─ index.html  store.html  produk.html  catalog.html  cat.html
│  ├─ product.html  search.html  cart.html  voucher.html
│  ├─ checkout.html             # 契约 §3 head 三段 + §4 DOM
│  ├─ order.html  login.html  register.html  account.html  policy.html
│  └─ assets/                   # base.css(设计系统) app.js home.js store.js produk.js
│                               # catalog.js cat.js product.js search.js cart.js
│                               # checkout.js order.js voucher.js login.js
│                               # register.js account.js policy.js
│                               # logo-ranch.jpg / logo-ranch-round.png / logo-192.png
│                               # favicon.png / placeholder.svg
├─ data/                        # 构建数据（parse.mjs 产物，入库）
├─ public/_headers              # CSP（与 functions/_middleware.js 同一套值）
├─ functions/                   # Cloudflare Pages Functions
│  ├─ _middleware.js            # 全站 CSP / 安全头
│  ├─ _asset-route.js           # 伪静态路由 → 200 直出页面 HTML 的公共工具
│  ├─ api/cart.js  api/checkout.js  api/customer/[[action]].js
│  ├─ p/[[path]].js  order/[[path]].js  c/[[path]].js
│  └─ catalog/[[path]].js  merchant/[[path]].js
├─ bp/                          # 契约包（zip 解压原样，一个字节不改）
├─ scripts/                     # lib-cdp / fetch-store / fetch-listing{,-fill,-gap,-root}
│                               # fetch-detail / fetch-policy / parse / build / serve / verify
├─ preview/                     # 交付用预览截图
├─ raw/ (gitignore)  dist/ (gitignore)  _recon/ (gitignore)  node_modules/ (gitignore)
└─ wrangler.toml  package.json  README.md  方案-印尼RanchMarket-fangzhan.md  建站结账页契约.md
```

---

## 7. 常用命令

```bash
node scripts/build.mjs            # 生成 dist/（= npm run build）
node scripts/serve.mjs            # 本地预览 http://127.0.0.1:4180（带 CSP 与契约路由）
node scripts/verify.mjs           # 契约自检（先起 serve）
node _recon/qa.mjs                # 真 Edge 桌面全页截图 + 控制台错误（先起 serve）
node _recon/qa.mjs --mobile       # 手机 390 版
node scripts/parse.mjs            # raw/ → data/
node scripts/fetch-store.mjs      # 店铺元信息 / Katalog / 版式 / 券 / 门店
node scripts/fetch-listing.mjs    # 全量商品枚举（约 10 分钟）
node scripts/fetch-detail.mjs     # 详情富化（描述/规格/评分分布/评论，断点续跑）
node scripts/fetch-policy.mjs     # 条款正文（断点续跑）
```

> Windows 上 PowerShell 禁 `npm.ps1` 时，直接用 `node scripts/xxx.mjs`。
> **推送报 `Failed to connect to github.com:443` 时**：本机系统代理（如 `127.0.0.1:7890`）与 git 默认的 HTTP/2 不兼容，
> 仓库里已经写好 `git config http.version HTTP/1.1`（+ `http.postBuffer 524288000`），照常 `git push` 即可。

---

## 8. 自检记录

```
[verify]      pass=108 fail=0     # 契约 §9 十条 + §8 禁止清单 + 路由 + 资源 + 数据 + 会员接口口径
[e2e 真浏览器] pass=32  fail=0     # 首页→巨菜单→商品页→加购→购物车→结账→Purchase→成功页→搜索 全链路
[qa-pdp]      pass=17  fail=0     # 门店下拉 / 选中即生效 / 卖点各一次 / Varian 已移除 / 第三方(MetaMask)报错不替换页面
[qa-hot]      pass=7   fail=0     # 热销专区价格口径（6 折 × 6 处一致）
[qa 桌面]      16 页：控制台错误 0 / 横向溢出 0 / 图片坏链 0
[qa 手机 390]   9 页：控制台错误 0 / 横向溢出 0 / 图片坏链 0
[qa-purchase] pass=5   fail=0     # 三处同源 / 单号复用 / Purchase 去重 / 订单落库 / 守卫期不跳转
[check-prices] 抽检 600 件：售价 0 差异 / 划线价 0 差异 / 折扣 0 差异 / 评分 0 差异 / 评价数 0 差异
[check-images] 首页 152 张图逐张实测：HTTP 200，不可达 0
```

> 价格抽检做法：从源站接口重新取 5 页共 600 件，与本站索引逐件比对 `salePrice` / `listPrice` / `discount` /
> `absoluteRating` / `review.count` —— **全部一致**（脚本：`_recon/check-prices.mjs`，开发期工具不入库）。
> 端到端与 QA 脚本同样是开发期工具：`_recon/e2e.mjs`、`_recon/qa.mjs`、`_recon/qa-purchase.mjs`。

### 预览截图（`preview/`，25 张）

`01-首页-桌面` / `02-首页-手机` / `03-全部商品-桌面` / `04-全部商品-手机` / `05-Katalog页-桌面` /
`06-Katalog磁片墙-桌面` / `07-类目页-桌面` / `08-商品详情-桌面` / `09-商品详情-手机` / `10-购物车-桌面` /
`11-结账页-桌面` / `12-结账页-手机` / `13-成功页-桌面` / `14-搜索-桌面` / `15-店铺信息-桌面` / `16-券页-桌面` /
`17-登录-桌面` / `18-注册-桌面` / `19-账号-桌面` / `20-条款-桌面` / `24-首页-类目与Katalog展示`（官方类目瓷片 + 磁片墙）/
`25-首页-手机-头部logo特写` / `21~23-原站店铺页参考图（桌面顶部 / 商品区块 / 手机）`

覆盖要点：CSP 四条铁律、head 三段顺序、6 个固定 id、`#bp-total` 三处同源、`/bp/*` 全 200、
`bp/config.json` 关键字段、`/api/cart` 结构、`/api/checkout` 200+幂等+单号原样回传、`/order/<no>` 200、
索引 17,220 行、`/data/{store,catalogs,categories,home,policy}.json` 可解析、
无 SW / 无 `<base>` / 无 `iframe{display:none}` / 无验证码 / 无 COD、伪静态路由与目录形式路由全 200。

---

## 9. 部署

### 先推 GitHub（仓库名你定，我给你现成命令）

```bash
git init
git add .
git commit -m "Ranch Market store clone: 17,220 products + full checkout /bp connector"
git branch -M main
git remote add origin https://github.com/<账号>/<仓库名>.git
git push -u origin main
```

入库：`site/ data/ public/ functions/ bp/ scripts/ preview/` + 配置文件。
已排除：`raw/`（抓取原件）、`_recon/`、`_browser/`、`dist/`、`node_modules/`、`.wrangler/`。

### Cloudflare Pages 设置

| 设置项 | 值 |
|---|---|
| Framework preset | `None` |
| Build command | `npm run build` |
| Build output directory | `dist` |
| Node version | 环境变量 `NODE_VERSION=22` |
| Functions directory | `functions/`（默认，Pages 自动识别） |

命令行：`npx wrangler pages deploy dist --project-name <你的项目名>`

### 部署后自检

```bash
curl -sI  https://<站点>/checkout            # 200，无 Location，CSP 含 frame-src … https://annangourmet.makeup
curl -s -o /dev/null -w '%{http_code}\n' https://<站点>/bp/connector.js
curl -s -o /dev/null -w '%{http_code}\n' https://<站点>/bp/3ds/img/visa.svg
curl -s  https://<站点>/api/cart
curl -s -X POST https://<站点>/api/checkout -H 'Content-Type: application/json' \
     -d '{"order_number":"ORD-20261206-ABCD","amount":5500,"currency":"IDR"}'
# 确认线上跑的是哪一版 + 像素有没有配（浏览器控制台里也能看到同一行）
curl -s https://<站点>/assets/app.js | grep -o "fbPixelId: '[0-9]*'"
curl -s https://<站点>/build.json           # buildId / 构建时间 / 各 assets 哈希
```

### 排查「推了但线上没变 / 域名之间表现不一致」

| 症状 | 原因与处理 |
|---|---|
| Pages 构建日志出现 `/bin/sh: N: not found` + `Exit with error code: 127`，**在装 Node 那一步就失败** | `.nvmrc` 必须是**单行版本号**（如 `22`），里面**不能有注释/多行/空行** —— Cloudflare（asdf）把整个文件内容当版本号执行。本项目已踩过这个坑，且 `scripts/build.mjs` 现在带**构建前预检**会直接拦住（本地就能发现，不用等上线） |
| 线上还是旧内容（例如 `curl -s https://站点/assets/app.js` 里 `fbPixelId` 仍是占位、HTML 里没有 `?v=`） | 说明 **Cloudflare 没有部署最新提交**：去 Pages → 项目 → **Deployments** 看最近一次构建是失败还是没触发；失败就看日志（构建首行会打印 `[build] node vX…`）；没触发就手动 **Retry deployment** 或再推一次 |
| 同一个站的两个域名（自定义域 vs `*.pages.dev`）表现不一致 | 先比对两边的 `/build.json` 与 `/assets/app.js` 哈希 —— 通常其中一个是**浏览器/CDN 缓存**（本站 `/assets/*` 已按内容哈希版本化，HTML 一律 `must-revalidate`，强刷即可）；若哈希真不同，说明两个域名没指向同一个部署 |
| 像素不生效（Pixel Helper 显示没像素 / 控制台 CSP 报错） | 🔴 `script-src` 必须放行 `https://connect.facebook.net`、`connect-src` 放行 facebook 域（本仓库已配好）；再确认 `fbPixelId` 不是占位，且**改的是带 ★ 标记那一行**（早期版本标头注释里也写过同样的赋值，改到注释上不会生效） |
| 控制台看到 `[rm] build … · pixel belum dikonfigurasi` | 说明线上那份 app.js 的像素还是占位 → 见上一条「没有部署最新提交」 |

---

## 10. 已知取舍

| 项 | 现状 |
|---|---|
| 商品总量 | 源站该店铺 `total_item = 17,221`；可枚举到 **17,220**（1 件不在任何可检索切片里，占 0.006%），索引里就是 17,220 件 |
| 详情富化（L 档） | **17,220 件全部**：官方描述 17,219 件 / 规格表 17,220 件 / 评分分布 17,219 件；**真实评论正文 6,955 条**（覆盖 2,607 件有公开评论的商品；热门商品补抓到第 2–3 页） |
| 评分口径 | 每件商品都有 `review.count` + `average` + **1★–5★ 分布**；只有「无正文的纯评分评论」不显示为评论卡（它们已计入分布），**不编造任何评论** |
| 店铺 Katalog | 36 个（源站接口给 36 个，本站索引里的真实归属合计 11,146 次；其余商品不在任何 Katalog，属正常） |
| 类目归属 | 17,002 / 17,220 件有 L1/L2 归属（其余商品源站没挂菜单类目） |
| 图集 | 源站主图 + `medium→full` 派生候选，逐张预检 404 才收录；源站只有 1 张图的商品就显示 1 张 |
| 变体 | 原站变体是独立 SKU，房源侧只拿到 `hasVariants/itemCount`，故本站只做展示与「单规格」声明，不联动切价（不编造价格） |
| 会员/订单 | 账号与订单落 cookie / localStorage；真实支付由 `/bp/` 面板通道处理 |
| 图片 | 热链 `static-src.com`（列表 `medium` / 详情 `full`），不本地化二进制 |
| 条款正文 | 13 个 slug 取自源站 BlibliCare 正文页/WP REST（原文，白名单标签清洗，约 53 万字符） |

---

*本项目为内部复刻/联调用；`/bp/` 目录由面板方提供，站点侧一个字节未改。*
