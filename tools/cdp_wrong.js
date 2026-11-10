const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = `file:///${ROOT.replace(/\\/g, "/")}/index.html`;
const PORT = 9338;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-wrong");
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

  await ev("window.__quiz.startSession({bank:'all',type:'all',count:'all',order:'sequential',mode:'practice'}, ['c4ee5afeba24','db3caceef44e','bd37a6dc1ca7'])");
  await sleep(350);
  await ev("document.querySelector('[data-opt=B]').click()"); await sleep(250); // 单选答错
  await ev("document.querySelector('[data-action=next]').click()"); await sleep(200);
  await ev("document.querySelector('[data-opt=N]').click()"); await sleep(200); // 判断答对
  await ev("document.querySelector('[data-action=next]').click()"); await sleep(200);
  await ev("(()=>{const el=document.querySelector('.blank-input');el.value='双数';el.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-action=check-fill]').click();})()");
  await sleep(250);
  await ev("document.querySelector('[data-action=next]').click()"); await sleep(400); // 完成
  console.log("result wrong:", await ev("Object.keys(window.__quiz.state().wrong).length"));
  await ev("location.hash='#/wrong'"); await sleep(350);
  console.log("wrong page:", await ev("document.querySelectorAll('.list-item').length + ' / ' + document.querySelector('.page-head p').innerText"));
  console.log("wrong explain:", await ev("document.querySelector('.explain') ? 'yes' : 'no'"));
  await shot("wrong-desktop.png");
  // 搜索
  await ev("(()=>{const el=document.getElementById('listSearch'); el.value='绝缘'; el.dispatchEvent(new Event('input',{bubbles:true}));})()"); await sleep(150);
  console.log("search filter:", await ev("Array.from(document.querySelectorAll('.list-item')).filter(x=>!x.hidden).length"));
  await ev("document.getElementById('listSearch').value=''; document.getElementById('listSearch').dispatchEvent(new Event('input',{bubbles:true}))"); await sleep(100);
  // 收藏并查看
  await ev("location.hash='#/home'"); await sleep(250);
  await ev("window.__quiz.startSession({bank:'all',type:'all',count:'all',order:'sequential',mode:'practice'}, ['c4ee5afeba24'])");
  await sleep(300);
  await ev("document.querySelector('[data-action=fav]').click()"); await sleep(200);
  await ev("location.hash='#/favorites'"); await sleep(300);
  console.log("fav page:", await ev("document.querySelectorAll('.list-item').length + ' / ' + document.querySelector('.page-head p').innerText"));
  await shot("favorites-desktop.png");

  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
