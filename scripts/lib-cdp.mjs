/**
 * =======================================================================
 * Ranch Market 印尼店铺站（blibli 店铺 RAM-70107 1:1 复刻）
 * 文件：scripts/lib-cdp.mjs —— 浏览器桥（所有抓取脚本的公共底座）
 *
 * 为什么需要它：
 *   blibli.com 全站被 Cloudflare 托管挑战保护，`curl` 直连必定 403
 *   （实测：Invoke-WebRequest / node fetch 都是 403）。因此所有数据请求都通过
 *   「有头 Edge + CDP（Chrome DevTools Protocol）」在**页面上下文里** fetch，
 *   这样自带 cf_clearance cookie 与真实 TLS 指纹，稳定 200。
 *
 * 目录约束（重要）：
 *   浏览器 user-data-dir 与 TEMP/TMP 全部指向本项目内 `_recon/profile`、`_recon/tmp`，
 *   **不往 C 盘写任何文件**（只是执行 C 盘上的 msedge.exe）。
 *
 * 导出：
 *   ensureBrowser(entry)      启动/复用 CDP 浏览器页
 *   evaluate(expr)            在页面里执行 JS 并取回值
 *   fetchBatch(urls, opts)    页面内并发拉一批 URL，自动重试挑战页
 *   fetchOne / fetchJson      单条封装
 *   save(dir, name, data)     落盘（string 原样写，对象 JSON 美化写）
 * =======================================================================
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/** 项目根目录（scripts/ 的上一层）—— 用 fileURLToPath 而非 import.meta.dirname，
 *  以兼容 Node 18（Cloudflare Pages 默认可能没有 NODE_VERSION=22） */
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** Edge 可执行文件（只读执行，不写 C 盘） */
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
/** CDP 调试端口；换端口可避免与其它项目抢同一个浏览器实例 */
const PORT = Number(process.env.CDP_PORT || 9421);
/** 浏览器 profile / 临时目录（都在项目内） */
const PROFILE = path.join(ROOT, '_recon', 'profile');
const TMP = path.join(ROOT, '_recon', 'tmp');
/** 源站首页（用于通过托管挑战后建立会话） */
const BASE = 'https://www.blibli.com';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 列出当前 CDP 下的所有 page target */
async function listTargets() {
  const res = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return res.json();
}

/**
 * 确保有一个目标页面可用。
 * @param entry  需要新开页面时打开的地址
 * @param match  已有页面 URL 里必须包含的片段（默认匹配源站；本地 QA 传 127.0.0.1:4180）
 */
export async function ensureBrowser(entry = BASE + '/', match = 'blibli.com') {
  for (let i = 0; i < 2; i++) {
    try {
      const list = await listTargets();
      const page = list.find((t) => t.type === 'page' && t.url.includes(match));
      if (page) return page;
      // 浏览器在跑但没有目标页面 → 新开一个
      await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(entry)}`, { method: 'PUT' }).catch(() => {});
      await sleep(6000);
    } catch {
      // 端口不通 → 启动 Edge（profile / TEMP 都在项目内）
      fs.mkdirSync(PROFILE, { recursive: true });
      fs.mkdirSync(TMP, { recursive: true });
      const child = spawn(EDGE, [
        `--user-data-dir=${PROFILE}`,
        `--remote-debugging-port=${PORT}`,
        '--no-first-run', '--no-default-browser-check',
        '--window-size=1366,900', '--window-position=40,40',
        entry,
      ], { detached: true, stdio: 'ignore', env: { ...process.env, TEMP: TMP, TMP: TMP } });
      child.unref();
      await sleep(13000);
    }
  }
  const list = await listTargets().catch(() => []);
  const page = list.find((t) => t.type === 'page' && t.url.includes(match));
  if (!page) throw new Error(`浏览器没起来（CDP ${PORT} 找不到包含 "${match}" 的页面）`);
  return page;
}

/** 极简 CDP 客户端：一次连接 + promise 化的 send */
function cdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
    }
  });
  const ready = new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', () => rej(new Error('ws error')));
  });
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
  return { ready, send, close: () => { try { ws.close(); } catch {} } };
}

/** 浏览器「休眠/冻结」状态管理：
 *  实测踩过的坑——当调试 profile 里有多个标签页时，blibli 那个标签会退到后台，
 *  Chrome/Edge 会对后台标签做 timer throttling，极端情况下直接 **freeze**（定时器全停）。
 *  于是页内 fetch 的 race 超时永不触发 → Runtime.evaluate 永远不返回 → 整轮抓取卡死。
 *  对策：连上后把它「拉到前台」并显式声明 active 生命周期（每 30s 最多做一次，开销可忽略）。 */
let lastKeepAlive = 0;
async function keepAlive(c) {
  const now = Date.now();
  if (now - lastKeepAlive < 30000) return;
  lastKeepAlive = now;
  try { await c.send('Page.bringToFront'); } catch (e) {}
  try { await c.send('Page.setWebLifecycleState', { state: 'active' }); } catch (e) {}
}

async function connect(entry, match) {
  const page = await ensureBrowser(entry, match);
  const c = cdpClient(page.webSocketDebuggerUrl);
  await c.ready;
  await keepAlive(c);
  return c;
}

/** 在页面上下文执行 JS（awaitPromise + returnByValue），失败自动重连重试 3 次
 *  match 用来挑选目标页（默认源站 blibli.com；本地 QA 传 '127.0.0.1'） */
export async function evaluate(expression, { timeoutMs = 300000, entry, match } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const c = await connect(entry, match);
    try {
      const r = await Promise.race([
        c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true }),
        new Promise((_, rej) => setTimeout(() => rej(new Error('evaluate timeout')), timeoutMs)),
      ]);
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 600));
      return r.result?.value;
    } finally {
      c.close();
    }
  }
  throw new Error('evaluate failed');
}

/**
 * 页面内并发拉一批 URL → [{u,status,ct,body}]
 * 非 200（通常是被挑战页截胡）时重新导航首页 + 等 12s，再重试整批。
 * 每个请求自带 20s 超时（AbortSignal.timeout）：**避免任何一个挂死的请求
 * 把整批 Promise.all 拖到 evaluate 超时**（实测踩过：一次挂死 → 整轮抓取崩）。
 */
export async function fetchBatch(urls, { concurrency = 6, accept = 'application/json', retries = 2, timeoutMs = 300000, reqTimeout = 20000 } = {}) {
  const pending = urls.map((u) => ({ u, status: 0, ct: '', body: '' }));
  /** 只有「挑战/限流/网络错误」才值得重试；**4xx（404/401 等）是终态**，
      不然一批里有一个 404 就会白等 12s + 8s 重试，整轮抓取慢十倍（实测踩过）。 */
  const retriable = (s) => s === 0 || s === -1 || s === 403 || s === 408 || s === 429 || s >= 500;
  for (let round = 0; round <= retries; round++) {
    const todo = pending.filter((p) => p.status !== 200 && retriable(p.status));
    if (!todo.length) break;
    const expr = `(async () => {
      const list = ${JSON.stringify(todo.map((p) => p.u))};
      const ACCEPT = ${JSON.stringify(accept)};
      const REQTO = ${Number(reqTimeout)};
      const out = new Array(list.length);
      let idx = 0;
      /** 手动 race 超时：**不依赖 AbortSignal.timeout**（实测某些路由会挂死且 abort 不生效，
          会把整批 Promise.all 拖死到 evaluate 超时）。到点就判失败，worker 继续下一个。 */
      const race = (p, ms) => Promise.race([
        p,
        new Promise((_, rej) => setTimeout(() => rej(new Error('req timeout ' + ms + 'ms')), ms)),
      ]);
      const worker = async () => {
        while (idx < list.length) {
          const i = idx++;
          const u = list[i];
          try {
            const opt = { headers: { accept: ACCEPT }, credentials: 'include' };
            if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) opt.signal = AbortSignal.timeout(REQTO + 5000);
            const body = await race((async () => { const r = await fetch(u, opt); return { status: r.status, ct: r.headers.get('content-type') || '', body: await r.text() }; })(), REQTO);
            out[i] = { u, ...body };
          } catch (e) { out[i] = { u, status: -1, ct: '', body: String(e && e.message || e) }; }
        }
      };
      await Promise.all(Array.from({ length: ${concurrency} }, worker));
      return JSON.stringify(out);
    })()`;
    let got;
    try {
      got = JSON.parse(await evaluate(expr, { timeoutMs }));
    } catch (e) {
      // evaluate 超时/被中断：把本批标记为失败，交给外层重试或跳过（本轮不再空等）
      console.log(`[cdp] 批处理异常（${e.message}），重试第 ${round + 1} 次`);
      await evaluate(`location.href='https://www.blibli.com/'`).catch(() => {});
      await sleep(8000);
      continue;
    }
    for (const g of got) {
      const slot = pending.find((p) => p.u === g.u && p.status === 0);
      if (slot) Object.assign(slot, g);
      else {
        const any = pending.find((p) => p.u === g.u);
        if (any) Object.assign(any, g);
      }
    }
    // 还有「值得重试」的项，说明大概率撞上挑战页 → 重新导航首页等 12s 再试
    if (pending.some((p) => p.status !== 200 && retriable(p.status))) {
      await evaluate(`location.href='https://www.blibli.com/'`).catch(() => {});
      await sleep(12000);
    } else if (pending.some((p) => p.status !== 200)) {
      break;   // 全是 4xx 终态 → 不再空等
    }
  }
  return pending;
}

export async function fetchOne(url, opts = {}) {
  const [r] = await fetchBatch([url], { concurrency: 1, ...opts });
  return r;
}

export async function fetchJson(url, opts = {}) {
  const r = await fetchOne(url, opts);
  if (r.status !== 200) throw new Error(`HTTP ${r.status} ${url}`);
  try { return JSON.parse(r.body); } catch { throw new Error(`非 JSON（可能撞挑战页）: ${url}`); }
}

/** 落盘小工具：字符串原样写，对象按 1 空格美化写（便于人工比对） */
export function save(dir, name, data) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, name), typeof data === 'string' ? data : JSON.stringify(data, null, 1), 'utf8');
}
