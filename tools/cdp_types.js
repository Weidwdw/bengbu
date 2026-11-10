const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = `file:///${ROOT.replace(/\\/g, "/")}/index.html`;
const PORT = 9335;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-types");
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
  async function startIds(ids) {
    await ev(`window.__quiz.startFromIds(${JSON.stringify(ids)},'practice')`);
    await sleep(150);
    if (await ev("!!document.querySelector('[data-confirm-ok]')")) {
      await ev("document.querySelector('[data-confirm-ok]').click()");
    }
    await sleep(350);
  }

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  let loaded = once("Page.loadEventFired"); await send("Page.navigate", { url: URL }); await loaded; await sleep(400);
  await ev("localStorage.clear(); location.reload()"); await sleep(700);

  // 多空填空
  await ev("window.__quiz.startFromIds(['339b34ff8cab'],'practice')"); await sleep(400);
  console.log("fill inputs:", await ev("document.querySelectorAll('.blank-input').length"));
  console.log("fill text:", await ev("document.querySelector('.fill-stem').innerText"));
  await ev("(()=>{const vals=['局部','轨道']; document.querySelectorAll('.blank-input').forEach((el,i)=>{el.value=vals[i]; el.dispatchEvent(new Event('input',{bubbles:true}));}); document.querySelector('[data-action=check-fill]').click();})()");
  await sleep(300);
  console.log("fill feedback:", await ev("document.querySelector('.feedback').innerText.replace(/\\n/g,' | ')"));
  console.log("fill parts:", await ev("document.querySelectorAll('.blank-readonly').length"));
  let shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  fs.writeFileSync(path.join(ROOT, "artifacts", "fill-check.png"), Buffer.from(shot.data, "base64"));

  // 判断
  await startIds(['db3caceef44e']);
  console.log("judge buttons:", await ev("Array.from(document.querySelectorAll('.judge-btn')).map(x=>x.textContent).join('/')"));
  await ev("document.querySelector('[data-opt=N]').click()"); await sleep(250);
  console.log("judge feedback:", await ev("document.querySelector('.feedback').innerText.replace(/\\n/g,' | ')"));
  console.log("judge correct:", await ev("document.querySelector('.judge-btn.correct')?.textContent"));

  // 多选
  await startIds(['f7db38e267ec']);
  console.log("multi opts:", await ev("document.querySelectorAll('[data-opt]').length"));
  await ev("document.querySelector('[data-opt=A]').click()"); await ev("document.querySelector('[data-opt=B]').click()"); await ev("document.querySelector('[data-opt=C]').click()");
  await sleep(150); await ev("document.querySelector('[data-action=submit-multi]').click()"); await sleep(250);
  console.log("multi feedback:", await ev("document.querySelector('.feedback').innerText.replace(/\\n/g,' | ')"));
  console.log("multi selected:", await ev("document.querySelectorAll('.option.correct').length"));
  shot = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
  fs.writeFileSync(path.join(ROOT, "artifacts", "multi-check.png"), Buffer.from(shot.data, "base64"));

  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
