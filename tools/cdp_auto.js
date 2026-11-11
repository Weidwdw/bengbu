const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = `file:///${ROOT.replace(/\\/g, "/")}/index.html`;
const PORT = 9343;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-auto");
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

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  let loaded = once("Page.loadEventFired"); await send("Page.navigate", { url: URL }); await loaded; await sleep(400);
  await ev("localStorage.clear(); location.reload()"); await sleep(700);
  await ev("window.__quiz.startSession({bank:'signal',type:'single',count:3,order:'sequential',mode:'practice'})"); await sleep(300);
  const ans = await ev("(()=>{const s=window.__quiz.state();const q=window.QUIZ_BANK.questions.find(x=>x.id===s.session.ids[s.session.index]);return q.answer})()");
  await ev(`document.querySelector('[data-opt="${ans}"]').click()`);
  await sleep(100);
  const at100 = await ev("window.__quiz.state().session.index");
  await sleep(220);
  const at320 = await ev("window.__quiz.state().session.index");
  console.log("auto timing:", JSON.stringify({ at100, at320, auto: await ev("window.__quiz.state().settings.autoNext") }));
  await ev("location.hash='#/settings'"); await sleep(200);
  await ev("document.querySelector('[data-action=toggle-auto-next]').click()"); await sleep(100);
  await ev("window.__quiz.startSession({bank:'signal',type:'single',count:3,order:'sequential',mode:'practice'})"); await sleep(250);
  const ans2 = await ev("(()=>{const s=window.__quiz.state();const q=window.QUIZ_BANK.questions.find(x=>x.id===s.session.ids[s.session.index]);return q.answer})()");
  await ev(`document.querySelector('[data-opt="${ans2}"]').click()`); await sleep(500);
  console.log("auto off:", await ev("JSON.stringify({idx:window.__quiz.state().session.index,auto:window.__quiz.state().settings.autoNext})"));
  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
