const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = `file:///${ROOT.replace(/\\/g, "/")}/index.html`;
const PORT = 9341;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-search");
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
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  let loaded = once("Page.loadEventFired"); await send("Page.navigate", { url: URL }); await loaded; await sleep(400);
  await ev("localStorage.clear(); location.reload()"); await sleep(700);

  await ev("document.querySelector('[data-action=search]').click()"); await sleep(250);
  console.log("search route:", await ev("location.hash + ' / ' + document.title"));
  await ev("(()=>{const el=document.getElementById('searchInput');el.value='ZPW';el.dispatchEvent(new Event('input',{bubbles:true}));})()"); await sleep(200);
  console.log("results:", await ev("JSON.stringify({count:document.getElementById('searchSummary').textContent,items:document.querySelectorAll('.search-item').length,marks:document.querySelectorAll('.search-item mark').length,first:document.querySelector('.search-item .list-stem')?.innerText.slice(0,60)})"));
  await shot("search-desktop.png");
  await ev("(()=>{const el=document.querySelector('[data-list-filter][data-list=search][data-key=type]');el.value='single';el.dispatchEvent(new Event('change',{bubbles:true}));})()"); await sleep(250);
  console.log("filter single:", await ev("document.getElementById('searchSummary').textContent + ' / ' + Array.from(document.querySelectorAll('.search-item .tag')).slice(0,2).map(x=>x.textContent).join(',')"));
  // 查看详情
  await ev("document.querySelector('[data-action=search-view]').click()"); await sleep(250);
  console.log("detail:", await ev("JSON.stringify({title:document.querySelector('.search-detail h2')?.textContent,ref:!!document.querySelector('.search-detail .reference,.search-detail .feedback'),explain:!!document.querySelector('.search-detail .explain')})"));
  await ev("document.querySelector('.search-detail [data-action=search-fav]').click()"); await sleep(200);
  console.log("fav after detail:", await ev("window.__quiz.state().favorites.length"));
  await ev("document.querySelector('.search-detail [data-close]').click()"); await sleep(150);
  // 练这题
  await ev("document.querySelector('[data-action=search-practice]').click()"); await sleep(150);
  if (await ev("!!document.querySelector('[data-confirm-ok]')")) await ev("document.querySelector('[data-confirm-ok]').click()");
  await sleep(350);
  console.log("practice from search:", await ev("JSON.stringify({route:location.hash,total:window.__quiz.state().session?.ids.length})"));
  // 无结果
  await ev("location.hash='#/search'"); await sleep(250);
  await ev("(()=>{const el=document.getElementById('searchInput');el.value='绝对不存在的关键词XYZ';el.dispatchEvent(new Event('input',{bubbles:true}));})()"); await sleep(150);
  console.log("no result:", await ev("document.querySelector('#searchResults .empty')?.textContent || 'none'"));

  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await ev("location.hash='#/home'"); await sleep(200);
  await ev("document.querySelector('[data-action=search]').click()"); await sleep(200);
  await ev("(()=>{const el=document.getElementById('searchInput');el.value='道岔';el.dispatchEvent(new Event('input',{bubbles:true}));})()"); await sleep(200);
  console.log("mobile search overflow:", await ev("JSON.stringify({w:innerWidth,sw:document.documentElement.scrollWidth,items:document.querySelectorAll('.search-item').length})"));
  await shot("search-mobile.png");

  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
