const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = `file:///${ROOT.replace(/\\/g, "/")}/index.html`;
const PORT = 9337;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-mobile");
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

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  let loaded = once("Page.loadEventFired"); await send("Page.navigate", { url: URL }); await loaded; await sleep(500);
  await ev("localStorage.clear(); location.reload()"); await sleep(800);

  console.log("home overflow:", await ev("JSON.stringify({w:innerWidth,sw:document.documentElement.scrollWidth})"));
  await shot("home-mobile.png");
  await ev("window.__quiz.state().settings.autoNext = false");
  await ev("window.__quiz.startSession({bank:'all',type:'all',count:'all',order:'sequential',mode:'practice'}, ['c4ee5afeba24','db3caceef44e','bd37a6dc1ca7'])");
  await sleep(400);
  console.log("practice overflow:", await ev("JSON.stringify({w:innerWidth,sw:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight})"));
  await ev("document.querySelector('[data-opt=A]').click()"); await sleep(300);
  console.log("explain open:", await ev("!!document.querySelector('.explain[open]')"));
  await shot("practice-mobile.png");

  await ev("document.querySelector('[data-action=sheet]').click()"); await sleep(250);
  await shot("sheet-mobile.png");
  console.log("sheet overflow:", await ev("JSON.stringify({w:innerWidth,sw:document.documentElement.scrollWidth})"));
  await ev("document.querySelector('[data-close]').click()"); await sleep(150);

  // 字号特大 + 护眼
  await ev("window.__quiz.setFont('xl'); window.__quiz.setTheme('eye')"); await sleep(250);
  await shot("practice-mobile-eye-xl.png");
  console.log("font/theme:", await ev("JSON.stringify({font:document.documentElement.dataset.font,theme:document.documentElement.dataset.theme,sw:document.documentElement.scrollWidth})"));

  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
