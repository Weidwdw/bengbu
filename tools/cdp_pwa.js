const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = "http://127.0.0.1:8765/%E5%88%B7%E9%A2%98/";
const PORT = 9342;
const IOS_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1";

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-pwa");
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
  async function shot(name) {
    const s = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(path.join(ROOT, "artifacts", name), Buffer.from(s.data, "base64"));
  }

  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await send("Emulation.setUserAgentOverride", { userAgent: IOS_UA });
  let loaded = once("Page.loadEventFired"); await send("Page.navigate", { url: URL }); await loaded; await sleep(800);
  await ev("localStorage.clear()");

  console.log("manifest:", await ev("document.querySelector('link[rel=manifest]')?.href || 'none'"));
  console.log("apple icon:", await ev("document.querySelector('link[rel=apple-touch-icon]')?.href || 'none'"));
  console.log("standalone meta:", await ev("document.querySelector('meta[name=apple-mobile-web-app-capable]')?.content || 'none'"));
  console.log("install button:", await ev("!!document.querySelector('[data-action=install-app]')"));
  console.log("install info:", await ev("JSON.stringify(window.__quiz.installInfo())"));
  await sleep(800);
  console.log("explanations online:", await ev("!!window.AI_EXPLANATIONS"));
  await ev("window.__quiz.installHelp()"); await sleep(250);
  console.log("ios help:", await ev("JSON.stringify({sheet:!!document.querySelector('.install-sheet'),text:document.querySelector('.install-sheet')?.innerText.split('\\n').slice(0,4).join(' | ')})"));
  await shot("install-ios.png");
  await ev("document.querySelector('.install-sheet [data-close]').click()"); await sleep(150);

  const sw = await ev("(async()=>{const r=await navigator.serviceWorker.ready;return JSON.stringify({scope:r.scope,active:!!r.active})})().catch(e=>'ERR:'+e.message)");
  console.log("sw:", sw);
  await sleep(1200);

  await send("Network.emulateNetworkConditions", { offline: true, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  let reloaded = once("Page.loadEventFired");
  await send("Page.reload", { ignoreCache: false });
  await reloaded;
  await sleep(1200);
  console.log("offline:", await ev("JSON.stringify({online:navigator.onLine,h1:document.querySelector('h1')?.textContent||'',total:window.QUIZ_BANK?.total||0,explanations:!!window.AI_EXPLANATIONS})"));
  await ev("window.__quiz.navigate('settings')"); await sleep(250);
  console.log("offline settings:", await ev("document.body.innerText.includes('离线模式，不加载')"));
  await shot("offline-home.png");

  await send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
