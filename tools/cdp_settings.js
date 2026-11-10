const { spawn } = require("child_process");
const http = require("http");
const path = require("path");
const fs = require("fs");

const EDGE = "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
const ROOT = path.resolve(__dirname, "..");
const URL = `file:///${ROOT.replace(/\\/g, "/")}/index.html`;
const PORT = 9339;

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => { let d = ""; res.on("data", (x) => (d += x)); res.on("end", () => { try { resolve(JSON.parse(d)); } catch (e) { reject(e); } }); }).on("error", reject);
  });
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const userDir = path.join(process.env.TEMP, "edge-cdp-quiz-settings");
  const downloadDir = path.join(process.env.TEMP, "quiz-downloads");
  fs.rmSync(userDir, { recursive: true, force: true });
  fs.rmSync(downloadDir, { recursive: true, force: true });
  fs.mkdirSync(downloadDir, { recursive: true });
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
  await send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: downloadDir });
  await send("Emulation.setDeviceMetricsOverride", { width: 1200, height: 900, deviceScaleFactor: 1, mobile: false });
  let loaded = once("Page.loadEventFired"); await send("Page.navigate", { url: URL }); await loaded; await sleep(400);
  await ev("localStorage.clear(); location.reload()"); await sleep(700);

  // 导出
  await ev("location.hash='#/settings'"); await sleep(300);
  await ev("document.querySelector('[data-action=export]').click()"); await sleep(800);
  const files = fs.readdirSync(downloadDir);
  console.log("export:", files.length, files[0] || "none");

  // 导入（用 DataTransfer 构造文件）
  const backup = {
    app: "刷题", version: 2,
    data: {
      settings: { theme: "dark", font: "xl", autoNext: true },
      session: null,
      wrong: {},
      favorites: ["c4ee5afeba24"],
      stats: { date: "2026-11-10", answered: 5, correct: 4 },
      seen: {},
      filter: { bank: "signal", type: "single", count: 50, order: "sequential", mode: "practice" }
    }
  };
  const json = JSON.stringify(backup);
  await ev(`(function(){
    const input=document.getElementById('importFile');
    const file=new File([${JSON.stringify(json)}], 'backup.json', {type:'application/json'});
    const dt=new DataTransfer(); dt.items.add(file);
    input.files=dt.files;
    input.dispatchEvent(new Event('change',{bubbles:true}));
  })()`);
  await sleep(600);
  console.log("confirm shown:", await ev("!!document.querySelector('[data-confirm-ok]')"));
  await ev("document.querySelector('[data-confirm-ok]').click()"); await sleep(500);
  console.log("imported:", await ev("JSON.stringify({theme:document.documentElement.dataset.theme,font:document.documentElement.dataset.font,fav:window.__quiz.state().favorites.length,answered:window.__quiz.state().stats.answered})"));

  // 自动下一题：3 个单选，答对后等待跳题
  await ev("window.__quiz.startSession({bank:'signal',type:'single',count:3,order:'sequential',mode:'practice'})");
  await sleep(400);
  const q1 = await ev("(()=>{const s=window.__quiz.state();const q=window.QUIZ_BANK.questions.find(x=>x.id===s.session.ids[s.session.index]);return q.answer})()");
  await ev(`document.querySelector('[data-opt="${q1}"]').click()`);
  await sleep(900);
  console.log("auto-next:", await ev("JSON.stringify({idx:window.__quiz.state().session.index,auto:window.__quiz.state().settings.autoNext})"));

  // 背题模式：不判分、不记统计
  const before = await ev("JSON.stringify(window.__quiz.state().stats)");
  await ev("window.__quiz.startSession({bank:'all',type:'all',count:'all',order:'sequential',mode:'study'}, ['c4ee5afeba24','db3caceef44e'])");
  await sleep(350);
  console.log("study:", await ev("JSON.stringify({mode:window.__quiz.state().session.mode,disabled:document.querySelectorAll('[data-opt][disabled]').length,feedback:document.querySelector('.feedback')?.innerText.slice(0,20)})"));
  await ev("document.querySelector('[data-opt=B]') && document.querySelector('[data-opt=B]').click()");
  await sleep(150);
  console.log("study stats unchanged:", before === await ev("JSON.stringify(window.__quiz.state().stats)"));

  proc.kill(); process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
