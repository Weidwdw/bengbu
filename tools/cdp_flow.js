const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = `file:///${ROOT.replace(/\\/g, "/")}/index.html`;
const PORT = 9336;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-flow");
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
  async function confirmIfAny() {
    if (await ev("!!document.querySelector('[data-confirm-ok]')")) {
      await ev("document.querySelector('[data-confirm-ok]').click()");
      await sleep(300);
    }
  }
  async function startIds(ids) {
    await ev(`window.__quiz.startSession({bank:'all',type:'all',count:'all',order:'sequential',mode:'practice'}, ${JSON.stringify(ids)})`);
    await sleep(350);
  }
  async function shot(name) {
    const s = await send("Page.captureScreenshot", { format: "png", fromSurface: true });
    fs.writeFileSync(path.join(ROOT, "artifacts", name), Buffer.from(s.data, "base64"));
  }

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  let loaded = once("Page.loadEventFired"); await send("Page.navigate", { url: URL }); await loaded; await sleep(400);
  await ev("localStorage.clear(); location.reload()"); await sleep(700);

  // 3 道题：单选答错、判断答对、填空答对
  await startIds(["c4ee5afeba24", "db3caceef44e", "bd37a6dc1ca7"]);
  console.log("session:", await ev("JSON.stringify({total:window.__quiz.state().session.ids.length,idx:window.__quiz.state().session.index})"));
  // Q1 单选：正确答案 A，故意选 B
  await ev("document.querySelector('[data-opt=B]').click()"); await sleep(250);
  console.log("q1 feedback:", await ev("document.querySelector('.feedback').innerText.replace(/\\n/g,' | ')"));
  await ev("document.querySelector('[data-action=next]').click()"); await sleep(250);
  // Q2 判断：正确答案 N，选 N
  await ev("document.querySelector('[data-opt=N]').click()"); await sleep(200);
  await ev("document.querySelector('[data-action=next]').click()"); await sleep(250);
  // Q3 填空：正确答案 双数
  await ev("(()=>{const el=document.querySelector('.blank-input');el.value='双数';el.dispatchEvent(new Event('input',{bubbles:true}));document.querySelector('[data-action=check-fill]').click();})()"); await sleep(250);
  console.log("q3 feedback:", await ev("document.querySelector('.feedback').innerText.replace(/\\n/g,' | ')"));
  await ev("document.querySelector('[data-action=next]').click()"); await sleep(500);
  console.log("result route:", await ev("location.hash"));
  console.log("result:", await ev("document.querySelector('.result-score').innerText.replace(/\\n/g,' ') + ' | ' + document.querySelector('.result-sub').innerText.replace(/\\n/g,' ')"));
  console.log("review:", await ev("document.querySelectorAll('.review-item').length + ' / ' + (document.querySelector('.review-item')?.innerText.slice(0,80) || '')"));
  await shot("result-desktop.png");

  // 重做错题
  await ev("document.querySelector('[data-action=retry-wrong]').click()"); await sleep(150); await confirmIfAny(); await sleep(300);
  console.log("retry:", await ev("location.hash + ' / ' + window.__quiz.state().session.ids.length"));
  // 单选重做答对
  await ev("document.querySelector('[data-opt=A]').click()"); await sleep(200);
  await ev("document.querySelector('[data-action=next]').click()"); await sleep(400);
  console.log("after retry result:", await ev("document.querySelector('.result-sub')?.innerText || 'none'"));
  console.log("wrong count:", await ev("Object.keys(window.__quiz.state().wrong).length"));

  // 收藏
  await ev("location.hash='#/home'"); await sleep(250);
  await startIds(["c4ee5afeba24"]);
  await ev("document.querySelector('[data-action=fav]').click()"); await sleep(200);
  console.log("favorites:", await ev("window.__quiz.state().favorites.length + ' / ' + document.querySelector('[data-action=fav]').innerText"));
  await ev("location.hash='#/home'"); await sleep(250);
  await ev("document.querySelector('[data-action=favorites]').click()"); await sleep(250);
  console.log("fav page:", await ev("document.querySelectorAll('.list-item').length + ' / ' + document.querySelector('.page-head p').innerText"));
  await ev("document.querySelector('[data-fav-action=remove]').click()"); await sleep(200);
  console.log("fav removed:", await ev("window.__quiz.state().favorites.length"));

  // 设置主题和字号
  await ev("location.hash='#/settings'"); await sleep(300);
  await ev("document.querySelector('[data-theme-value=eye]').click()"); await ev("document.querySelector('[data-font-value=lg]').click()"); await sleep(200);
  console.log("settings:", await ev("JSON.stringify({theme:document.documentElement.dataset.theme,font:document.documentElement.dataset.font,autoNext:window.__quiz.state().settings.autoNext})"));
  await shot("settings-eye.png");
  await ev("location.reload()"); await sleep(800);
  console.log("persist:", await ev("JSON.stringify({theme:document.documentElement.dataset.theme,font:document.documentElement.dataset.font,route:location.hash})"));

  // 答题卡跳转
  await startIds(["c4ee5afeba24", "db3caceef44e", "bd37a6dc1ca7"]);
  await ev("document.querySelector('[data-action=sheet]').click()"); await sleep(200);
  console.log("sheet cells:", await ev("document.querySelectorAll('.answer-cell').length"));
  await ev("document.querySelector('[data-jump=\"2\"]').click()"); await sleep(300);
  console.log("jump:", await ev("JSON.stringify({idx:window.__quiz.state().session.index,route:location.hash})"));

  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
