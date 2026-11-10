const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = `file:///${ROOT.replace(/\\/g, "/")}/index.html`;
const PORT = 9340;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-short");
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
  async function start(cfg, ids) {
    await ev(`window.__quiz.startSession(${JSON.stringify(cfg)}, ${JSON.stringify(ids)})`);
    await sleep(350);
  }

  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
  let loaded = once("Page.loadEventFired"); await send("Page.navigate", { url: URL }); await loaded; await sleep(400);
  await ev("localStorage.clear(); location.reload()"); await sleep(700);

  const cfg = { bank: "all", type: "all", count: "all", order: "sequential", mode: "practice" };
  // 大题：先隐藏答案，再展开，自评判对
  await start(cfg, ["112eca144c29"]);
  console.log("short tag:", await ev("document.querySelector('.tag').textContent"));
  console.log("before reveal:", await ev("JSON.stringify({ref:!!document.querySelector('.reference'),btn:!!document.querySelector('[data-action=show-reference]'),self:!!document.querySelector('[data-action=short-correct]')})"));
  await ev("document.querySelector('[data-action=show-reference]').click()"); await sleep(250);
  console.log("after reveal:", await ev("JSON.stringify({ref:document.querySelector('.reference-body')?.innerText.slice(0,40),self:document.querySelectorAll('[data-action^=short-]').length,explain:!!document.querySelector('.explain')})"));
  await shot("short-reveal.png");
  await ev("document.querySelector('[data-action=short-correct]').click()"); await sleep(300);
  console.log("self correct:", await ev("JSON.stringify({feedback:document.querySelector('.feedback')?.innerText.replace(/\\n/g,' | '),stats:window.__quiz.state().stats})"));
  await ev("document.querySelector('[data-action=next]').click()"); await sleep(400);
  console.log("short result:", await ev("location.hash + ' / ' + (document.querySelector('.result-score')?.innerText || '')"));
  await shot("short-result.png");

  // 大题自评判错 -> 错题本
  await start(cfg, ["a061a99a3f13"]);
  await ev("document.querySelector('[data-action=show-reference]').click()"); await sleep(150);
  await ev("document.querySelector('[data-action=short-wrong]').click()"); await sleep(250);
  console.log("self wrong:", await ev("JSON.stringify({wrong:Object.keys(window.__quiz.state().wrong).length,feedback:document.querySelector('.feedback')?.innerText.replace(/\\n/g,' | ')})"));
  await ev("location.hash='#/wrong'"); await sleep(300);
  console.log("wrong page label:", await ev("document.querySelector('.list-answer')?.innerText.slice(0,40)"));

  // 综合题配图
  await start(cfg, ["19fae2a55d81"]);
  console.log("images:", await ev("document.querySelectorAll('.q-images img').length"));
  await shot("short-image.png");

  // 默认自动下一题（单选）
  console.log("auto default:", await ev("window.__quiz.state().settings.autoNext"));
  await start({ bank: "signal", type: "single", count: 3, order: "sequential", mode: "practice" });
  let ans = await ev("(()=>{const s=window.__quiz.state();const q=window.QUIZ_BANK.questions.find(x=>x.id===s.session.ids[s.session.index]);return q.answer})()");
  await ev(`document.querySelector('[data-opt="${ans}"]').click()`);
  await sleep(900);
  console.log("auto single:", await ev("window.__quiz.state().session.index"));
  // 关闭自动后不再跳
  await ev("location.hash='#/settings'"); await sleep(250);
  await ev("document.querySelector('[data-action=toggle-auto-next]').click()"); await sleep(150);
  await start({ bank: "signal", type: "single", count: 3, order: "sequential", mode: "practice" });
  ans = await ev("(()=>{const s=window.__quiz.state();const q=window.QUIZ_BANK.questions.find(x=>x.id===s.session.ids[s.session.index]);return q.answer})()");
  await ev(`document.querySelector('[data-opt="${ans}"]').click()`);
  await sleep(900);
  console.log("auto off index:", await ev("JSON.stringify({idx:window.__quiz.state().session.index,auto:window.__quiz.state().settings.autoNext})"));

  // 大题背题模式
  await start({ bank: "all", type: "all", count: "all", order: "sequential", mode: "study" }, ["112eca144c29"]);
  console.log("short study:", await ev("JSON.stringify({ref:!!document.querySelector('.reference'),self:!!document.querySelector('[data-action=short-correct]'),explain:!!document.querySelector('.explain'),stats:window.__quiz.state().stats.answered})"));

  await ev("location.reload()"); await sleep(800);
  console.log("auto persisted:", await ev("JSON.stringify({auto:window.__quiz.state().settings.autoNext,touched:window.__quiz.state().settings.autoNextTouched})"));

  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
