const { spawn } = require("child_process");
const http = require("http");
const path = require("path");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const URL = "http://127.0.0.1:8765/%E5%88%B7%E9%A2%98/";
const PORT = 9344;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-slow");
  const fs = require("fs");
  fs.rmSync(userDir, { recursive: true, force: true });
  const proc = spawn(EDGE, ["--headless", "--disable-gpu", "--no-first-run", "--remote-debugging-port=" + PORT, "--user-data-dir=" + userDir, "about:blank"], { stdio: "ignore" });
  let list = null;
  for (let i = 0; i < 60; i++) { try { list = await getJson(`http://127.0.0.1:${PORT}/json/list`); if (list && list.length) break; } catch (e) {} await sleep(250); }
  const page = list.find((t) => t.type === "page") || list[0];
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let seq = 0; const pending = new Map(); const events = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); }
    else if (m.method) { const a = events.get(m.method) || []; a.splice(0).forEach((fn) => fn(m.params)); events.set(m.method, a); }
  };
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  const send = (method, params) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const once = (method) => new Promise((resolve) => { const a = events.get(method) || []; a.push(resolve); events.set(method, a); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails)); return r.result.value; };

  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  let loaded = once("Page.loadEventFired");
  await send("Page.navigate", { url: URL });
  await loaded;
  await sleep(1500);
  console.log("sw:", await ev("navigator.serviceWorker.controller ? 'controlled' : 'not-controlled'"));
  console.log("cache entries:", await ev("(async()=>{const c=await caches.open('quiz-pwa-v7');const keys=await c.keys();return keys.length})()"));
  // 删除解析缓存，模拟解析需要走弱网
  await ev("(async()=>{const c=await caches.open('quiz-pwa-v7');const keys=await c.keys();let n=0;for(const k of keys){if(k.url.includes('explanations')){await c.delete(k);n++;}}return n})()");
  await send("Network.setCacheDisabled", { cacheDisabled: true });
  await send("Network.emulateNetworkConditions", { offline: false, latency: 2500, downloadThroughput: 50000, uploadThroughput: 20000 });
  const t0 = Date.now();
  await send("Page.reload", { ignoreCache: false });
  let firstPaint = null;
  let aiAtPaint = null;
  for (let i = 0; i < 100; i++) {
    await sleep(100);
    const h1 = await ev("document.querySelector('h1')?.textContent || ''");
    if (h1 === "刷题") {
      firstPaint = Date.now() - t0;
      aiAtPaint = await ev("!!window.AI_EXPLANATIONS");
      break;
    }
  }
  console.log("app first paint ms:", firstPaint, "AI loaded at paint:", aiAtPaint);
  await sleep(1500);
  console.log("AI after 1.5s:", await ev("!!window.AI_EXPLANATIONS"));
  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
