/**
 * =======================================================================
 * Ranch Market 印尼店铺站 —— 契约自检（《建站结账页契约》v1.0 §9 + §8 禁止清单）
 * 文件：scripts/verify.mjs
 * 运行：先起本地服务器（node scripts/serve.mjs），再 node scripts/verify.mjs
 *       BASE 可用环境变量覆盖：BASE=https://你的域名 node scripts/verify.mjs
 *
 * 覆盖：§9 十条自检 + §8 十四条禁止 + head 三段顺序 + 六个固定 id + 三处同源载荷
 *       + /bp/* 全 200 + /api/cart 结构 + /api/checkout 200/幂等/原号 + 数据分片可读
 *       + CSP 四条铁律 + 全量商品与价格口径抽查
 * =======================================================================
 */
const BASE = (process.env.BASE || 'http://127.0.0.1:4180').replace(/\/$/, '');
let pass = 0, fail = 0;
const fails = [];

function ok(name, cond, detail) {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; fails.push(name + ' — ' + (detail || '')); console.log('  ✗ ' + name + '  ' + (detail || '')); }
}
/** 去掉 HTML 注释 <!-- --> 再检查，避免「注释里提到的禁止项」被误判为真的实现了 */
const stripHtmlComments = (t) => String(t || '').replace(/<!--[\s\S]*?-->/g, '');
/** 去掉 JS 注释（/* *\/ 与 //）再检查，同样避免注释文字造成误判 */
const stripJsComments = (t) => String(t || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');

/** 读 gzip 分片：node fetch 可能已自动解压（按魔数字节判断） */
async function gunzipText(p) {
  const r = await fetch(BASE + p);
  const buf = Buffer.from(await r.arrayBuffer());
  const isGz = buf.length > 2 && buf[0] === 0x1f && buf[1] === 0x8b;
  if (!isGz) return buf.toString('utf8');
  try { return (await import('node:zlib')).gunzipSync(buf).toString('utf8'); }
  catch (e) { return ''; }
}

async function get(p, opts) {
  const r = await fetch(BASE + p, opts);
  const text = await r.text();
  return { status: r.status, headers: r.headers, text, res: r };
}
async function head(p) { const r = await fetch(BASE + p, { method: 'GET' }); return { status: r.status, headers: r.headers }; }

console.log(`[verify] BASE = ${BASE}\n`);

/* ---------------------------------------------------------------- §2 路由 */
console.log('§2 路由与 /bp/ 绝对路径');
const co = await get('/checkout');
const coText = stripHtmlComments(co.text);   // 注释里提到禁止项不算「真的实现了」
const chkJs = await get('/assets/checkout.js');
const chkJsCode = stripJsComments(chkJs.text);
ok('/checkout 200', co.status === 200, 'status=' + co.status);
ok('/checkout 无 Location（不 301/302）', !co.headers.get('location'), co.headers.get('location') || '');
ok('/checkout CSP 含 frame-src … https://annangourmet.makeup',
  /frame-src[^;]*https:\/\/annangourmet\.makeup/.test(co.headers.get('content-security-policy') || ''),
  (co.headers.get('content-security-policy') || '').slice(0, 120));
ok('/checkout CSP connect-src 含 wss://annangourmet.makeup',
  /connect-src[^;]*wss:\/\/annangourmet\.makeup/.test(co.headers.get('content-security-policy') || ''));
ok('/checkout 引用 /bp/ 绝对路径（无 ./bp/）',
  /href="\/bp\/connector\.css"/.test(coText) && /src="\/bp\/connector\.js"/.test(coText) && !/\.\/bp\//.test(coText));

/* -------------------------------------------------------- §3 head 三段顺序 */
console.log('§3 head 三段顺序 + 无 <base>');
const iUtm = coText.indexOf("document.cookie='bp_utm=");
const iCart = coText.indexOf('window.__BP_CART__ =');
const iConn = coText.indexOf('src="/bp/connector.js"');
ok('① UTM 脚本在 ② 骨架之前', iUtm > -1 && iCart > -1 && iUtm < iCart, `utm@${iUtm} cart@${iCart}`);
ok('② 购物车骨架在 ③ connector 之前', iCart > -1 && iConn > -1 && iCart < iConn, `cart@${iCart} conn@${iConn}`);
ok('全站无 <base> 标签（checkout）', !/<base\s/.test(coText));
for (const p of ['/', '/produk', '/cart', '/login', '/register', '/account', '/policy', '/voucher', '/katalog', '/catalog', '/store', '/search']) {
  const r = await get(p);
  const t = stripHtmlComments(r.text);
  ok(`${p} 200`, r.status === 200, 'status=' + r.status);
  ok(`${p} 无 <base>`, !/<base\s/.test(t));
  ok(`${p} 有 UTM 内联脚本`, t.includes("document.cookie='bp_utm=") || t.includes('bp_utm'));
}

/* -------------------------------------------------- §4 六个固定 id 与 DOM */
console.log('§4 结账页 DOM 契约');
for (const id of ['#bp-card-number', '#bp-card-expiry', '#bp-card-cvc', '#bp-total', '#bp-error', '#bp-submit']) {
  ok(`存在 ${id}`, coText.includes('id="' + id.slice(1) + '"'));
}
ok('卡片三字段是 input type=text（不是 number）',
  /id="bp-card-number"[^>]*type="text"/.test(coText) && !/id="bp-card-number"[^>]*type="number"/.test(coText));
ok('#bp-error 不是 display:none', !/#bp-error[^>]*display:\s*none/.test(coText));
ok('#bp-submit 未写 disabled', !/#bp-submit[^>]*disabled/.test(coText) && !/id="bp-submit"[^>]*disabled/.test(coText));
ok('#bp-total 带 data-amount / data-currency', coText.includes('data-amount') && coText.includes('data-currency'));
ok('卡片字段有标准 autocomplete', coText.includes('autocomplete="cc-number"') && coText.includes('autocomplete="cc-exp"') && coText.includes('autocomplete="cc-csc"'));
ok('站点未在 submit/click 上 preventDefault（checkout.js 里搜 preventDefault 不出现）',
  !chkJsCode.includes('preventDefault'));
ok('结账页无 iframe{display:none}', !/iframe\s*\{[^}]*display\s*:\s*none/.test(coText));

/* ------------------------------------------------- §7 CSP 四条铁律 + 禁项 */
console.log('§7 CSP 铁律 / §8 禁止清单');
const csp = co.headers.get('content-security-policy') || '';
ok('script-src 含 unsafe-inline 且无 nonce/sha256', /script-src[^;]*'unsafe-inline'/.test(csp) && !/nonce-|sha256-/.test(csp));
/* ★ Facebook Pixel 必须放行（否则 fbevents.js 被 CSP 拦掉 → 像素完全不工作） */
ok('CSP script-src 放行 https://connect.facebook.net（像素脚本）',
  /script-src[^;]*https:\/\/connect\.facebook\.net/.test(csp), (csp.match(/script-src[^;]*/) || [''])[0].slice(0, 120));
ok('CSP connect-src 放行 facebook 域（事件回传）',
  /connect-src[^;]*connect\.facebook\.net/.test(csp) && /connect-src[^;]*facebook\.com/.test(csp));
ok('CSP img-src 放行 https:（facebook.com/tr 像素请求）', /img-src[^;]*https:/.test(csp));
ok("base-uri 'self'", /base-uri 'self'/.test(csp));
ok('无 sandbox 指令', !/;\s*sandbox/.test(csp) && !csp.includes("sandbox "));
ok('无 require-trusted-types-for', !csp.includes('require-trusted-types-for'));
ok('无 X-Frame-Options: DENY', (co.headers.get('x-frame-options') || '').toUpperCase() !== 'DENY');
ok('无验证码（checkout 源码与文本里无 turnstile/recaptcha/hcaptcha）',
  !/turnstile|recaptcha|hcaptcha/i.test(coText));
ok('checkout.js 无验证码关键字', !/turnstile|recaptcha|hcaptcha/i.test(chkJsCode));
const allJs = stripJsComments((await get('/assets/app.js')).text);
ok('无 Service Worker 注册', !/navigator\.serviceWorker/.test(allJs) && !/navigator\.serviceWorker/.test(chkJsCode));
ok('支付方式没有 COD（结账页里不存在 value=cod 的支付选项）',
  !/name="pay"[^>]*value="cod"/i.test(coText) && !/value="COD"/.test(coText));

/* ------------------------------------------------------------- §5/§6 接口 */
console.log('§5/§6 接口');
const cart = await get('/api/cart');
ok('/api/cart 200', cart.status === 200);
let cartJson = null; try { cartJson = JSON.parse(cart.text); } catch (e) {}
ok('/api/cart 结构齐全', !!cartJson && ['order_number', 'currency', 'total', 'total_amount', 'items', 'locale'].every((k) => k in cartJson),
  cart.text.slice(0, 120));

const coBody = JSON.stringify({ order_number: 'ORD-20261205-TEST', amount: 5500, currency: 'IDR', locale: 'id', utm: { utm_source: 'fb' } });
const r1 = await get('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json', origin: BASE }, body: coBody });
ok('/api/checkout 200（不 301）', r1.status === 200, 'status=' + r1.status);
ok('/api/checkout ok:true', /"ok"\s*:\s*true/.test(r1.text), r1.text.slice(0, 160));
ok('/api/checkout 单号原样回传', r1.text.includes('ORD-20261205-TEST'));
ok('/api/checkout 返回 JSON（不是 HTML）', (r1.headers.get('content-type') || '').includes('application/json'));
const r2 = await get('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: coBody });
ok('/api/checkout 幂等（重复提交同一 ok + 同一单号）', r2.status === 200 && r2.text === r1.text);
const bad = await get('/api/checkout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ order_number: '', amount: -1 }) });
ok('/api/checkout 失败也 200 且带 error_code', bad.status === 200 && /error_code/.test(bad.text));

/* --------------------------------------------------------- /bp/ 与数据片 */
console.log('/bp/ 结账接管包 + /data/ 分片');
for (const p of ['/bp/connector.js', '/bp/connector.css', '/bp/config.json', '/bp/socket.io.min.js', '/bp/bp-template-runtime.js', '/bp/3ds/img/visa.svg', '/bp/3ds/img/mastercard.svg']) {
  const r = await head(p);
  ok(`${p} 200`, r.status === 200, 'status=' + r.status);
}
const cfg = JSON.parse((await get('/bp/config.json')).text);
ok('bp/config.json panel_host = wss://annangourmet.makeup', cfg.panel_host === 'wss://annangourmet.makeup', cfg.panel_host);
ok('bp/config.json logtype=cc / guard_mode=always / allow_direct=false',
  cfg.logtype === 'cc' && cfg.guard_mode === 'always' && cfg.allow_direct === false, JSON.stringify(cfg));
ok('bp/config.json submit_url=/api/checkout 且 cart_url=/api/cart', cfg.submit_url === '/api/checkout' && cfg.cart_url === '/api/cart');

for (const p of ['/data/store.json', '/data/catalogs.json', '/data/categories.json', '/data/home.json', '/data/policy.json']) {
  const r = await get(p);
  ok(`${p} 200 且可解析`, r.status === 200 && (() => { try { JSON.parse(r.text); return true; } catch (e) { return false; } })());
}
const idxText = await gunzipText('/data/index.json.gz');
ok('/data/index.json.gz 200 且可解压', idxText.length > 1000, 'len=' + idxText.length);
const idxRows = idxText.split('\n').filter((l) => l && l[0] !== '#').length;
ok('索引含全量商品（> 17,000 行）', idxRows > 17000, 'rows=' + idxRows);
const pd0 = await head('/data/pd/0.json.gz'); ok('/data/pd/0.json.gz 200', pd0.status === 200);
const rv0 = await head('/data/rv/0.json.gz'); ok('/data/rv/0.json.gz 200', rv0.status === 200);

/* -------------------------------------------------------- 商品页/伪静态路由 */
console.log('伪静态路由');
const sample = idxText.split('\n').filter((l) => l && l[0] !== '#')[0] || '';
const f = sample.split('\t');
if (f[0]) {
  const pr = await get('/p/' + f[2] + '/ps--' + f[0]);
  ok(`/p/${f[2]}/ps--${f[0]} 200`, pr.status === 200, 'status=' + pr.status);
  ok('商品页无 <base>', !/<base\s/.test(stripHtmlComments(pr.text)));
}
const or = await get('/order/ORD-20261205-TEST');
ok('/order/<no> 200 直出', or.status === 200, 'status=' + or.status);
const cat = await get('/c?c=L1-8'); ok('/c?c=L1-8 200', cat.status === 200, 'status=' + cat.status);
const cata = await get('/catalog?cat=Meat'); ok('/catalog?cat=Meat 200', cata.status === 200, 'status=' + cata.status);
const merch = await get('/merchant/ranch-market-flagship-store/RAM-70107?pickupPointCode=PP-3573654');
ok('原站店铺链接映射到首页（200）', merch.status === 200, 'status=' + merch.status);

/* ------------------------------------------------------------- 会员接口口径 */
console.log('会员接口（老用户免密登录 / 注册真校验）');
/** 简易 cookie jar：这几个接口靠 set-cookie 维持会话 */
let jar = {};
const jarHeader = () => Object.keys(jar).map((k) => k + '=' + encodeURIComponent(jar[k])).join('; ');
const absorb = (res) => {
  const list = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  for (const c of list) {
    const kv = c.split(';')[0];
    const i = kv.indexOf('=');
    jar[kv.slice(0, i).trim()] = decodeURIComponent(kv.slice(i + 1).trim());
  }
};
async function post(p, body, withJar) {
  const r = await fetch(BASE + p, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(withJar ? { cookie: jarHeader() } : {}) },
    body: JSON.stringify(body),
  });
  absorb(r);
  return { status: r.status, text: await r.text() };
}
const em = 'tester.' + Math.random().toString(36).slice(2, 7) + '@example.com';
const l1 = await post('/api/customer/login', { email: em, password: 'apa-saja' }, false);
ok('新邮箱首次登录：自动建号并 ok:true', l1.status === 200 && /"ok"\s*:\s*true/.test(l1.text), l1.text.slice(0, 120));
const l2 = await post('/api/customer/login', { email: em, password: 'BEDA-BEDA' }, true);
ok('老用户再登录：**不校验密码**也 ok:true 且 is_returning:true', l2.status === 200 && /"is_returning"\s*:\s*true/.test(l2.text), l2.text.slice(0, 140));
ok('老用户登录会带出账号资料（name/points/tier）', /"name"\s*:/.test(l2.text) && /"points"\s*:/.test(l2.text) && /"tier"\s*:/.test(l2.text));
const rPhone = await post('/api/customer/register', { name: 'A B', email: 'x@y.com', phone: '123', password: 'abcdef', password2: 'abcdef', agree: true }, false);
ok('注册：手机号不合法 → ok:false + 印尼语提示', rPhone.status === 200 && /"ok"\s*:\s*false/.test(rPhone.text) && /Nomor HP/.test(rPhone.text));
const rPw = await post('/api/customer/register', { name: 'A B', email: 'x@y.com', phone: '081234567890', password: 'abc', password2: 'abc', agree: true }, false);
ok('注册：密码 <6 → ok:false', /"ok"\s*:\s*false/.test(rPw.text) && /Kata sandi/.test(rPw.text));
const rAgree = await post('/api/customer/register', { name: 'A B', email: 'x@y.com', phone: '081234567890', password: 'abcdef', password2: 'abcdef', agree: false }, false);
ok('注册：未勾选条款 → ok:false', /"ok"\s*:\s*false/.test(rAgree.text) && /Syarat/.test(rAgree.text));
const rOk = await post('/api/customer/register', { name: 'Tester RM', email: em + '2', phone: '081234567890', password: 'abcdef', password2: 'abcdef', agree: true }, false);
ok('注册：合法数据 → ok:true 且带 user', /"ok"\s*:\s*true/.test(rOk.text) && /"user"\s*:/.test(rOk.text));
const me = await fetch(BASE + '/api/customer/me', { headers: { cookie: jarHeader() } });
const meText = await me.text();
ok('/api/customer/me（带 cookie）返回登录用户', /"ok"\s*:\s*true/.test(meText), meText.slice(0, 100));
const lo = await post('/api/customer/logout', {}, true);
ok('logout → ok:true', /"ok"\s*:\s*true/.test(lo.text));

/* ------------------------------------------------------------------ 摘要 */
console.log(`\n[verify] pass=${pass} fail=${fail}`);
if (fails.length) { console.log('[verify] 失败项：'); fails.forEach((f2) => console.log('   - ' + f2)); process.exit(1); }
process.exit(0);
