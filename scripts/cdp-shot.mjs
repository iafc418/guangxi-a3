// Lightweight Edge CDP capture: node scripts/cdp-shot.mjs <url> <out.png> [width height] [eval-file]
import { spawn } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [url, out = 'shot.png', w = '390', h = '844', evalFile] = process.argv.slice(2);
const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
const port = 9333 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), 'gx-edge-'));
const proc = spawn(edge, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
  '--inprivate', '--disable-sync', '--disable-extensions', '--disable-background-networking',
  '--autoplay-policy=no-user-gesture-required', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function getWs() {
  for (let i = 0; i < 50; i++) {
    try { const r = await fetch(`http://127.0.0.1:${port}/json/list`); const j = await r.json(); const page = j.find(x => x.type === 'page' && x.webSocketDebuggerUrl); if (page) return page.webSocketDebuggerUrl; } catch {}
    await sleep(200);
  }
  throw Error('Edge CDP did not start');
}
const ws = new WebSocket(await getWs());
await new Promise((ok, bad) => { ws.onopen = ok; ws.onerror = bad; });
let seq = 0; const pending = new Map();
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.reject(Error(JSON.stringify(m.error))) : p.resolve(m.result); } };
const send = (method, params = {}) => new Promise((resolve, reject) => { const id = ++seq; pending.set(id, { resolve, reject }); ws.send(JSON.stringify({ id, method, params })); });
await send('Page.enable'); await send('Runtime.enable');
const mode = process.env.ORIENT_MODE || 'touch';
const dims = { iOS: { orientation: 'landscape-primary', angle: 90 }, Android: { orientation: 'portrait-primary', angle: 0 },
  landscape: { orientation: 'landscape-primary', angle: 90 }, portrait: { orientation: 'portrait-primary', angle: 0 } };
const orientation = dims[mode] || dims.Android;
await send('Page.addScriptToEvaluateOnNewDocument', { source:
  "Object.defineProperty(screen, 'orientation', { get: () => ({ orientation: '" + orientation.orientation + "', angle: " + orientation.angle + ", type: '" + orientation.orientation + "', lock: async () => {}, unlock() {}, addEventListener() {}, removeEventListener() {} }) });" +
  "Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 1 });" +
  "Object.defineProperty(window, 'orientation', { get: () => " + orientation.angle + " });" });
await send('Emulation.setDeviceMetricsOverride', { width: Number(w), height: Number(h), deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url });
await sleep(Number(process.env.WAIT_MS || 1400));
if (evalFile && existsSync(evalFile)) {
  const exp = readFileSync(evalFile, 'utf8');
  const res = await send('Runtime.evaluate', { expression: exp, awaitPromise: true, returnByValue: true, userGesture: true });
  const failure = res.exceptionDetails?.exception?.description ?? res.exceptionDetails?.text ?? res.result?.value?.FAIL;
  console.log('EVAL:', JSON.stringify(failure ?? res.result?.value ?? res));
  if (failure) process.exitCode = 1;
  await sleep(Number(process.env.AFTER_EVAL_MS || 1000));
}
if (process.env.HAND_CHECK && !process.exitCode) {
  const { checkHand } = await import('./hand-check.mjs');
  try {
    await checkHand(send, sleep, process.env.HAND_CHECK);
  } catch (error) {
    process.exitCode = 1;
    console.error('HAND_CHECK failed:', error);
  }
}
if (process.env.TABLE_CHECK && !process.exitCode) {
  const { checkTable } = await import('./table-check.mjs');
  try {
    await checkTable(send, sleep, process.env.TABLE_CHECK, Number(w), Number(h));
  } catch (error) {
    process.exitCode = 1;
    console.error('TABLE_CHECK failed:', error);
  }
}
if (process.env.STRESS_TABLE) {
  // Test-only DOM fixture for names and the widest play; no game state is submitted.
  const fixture=await send('Runtime.evaluate',{returnByValue:true,expression:`(()=>{
    const area=document.querySelector('.last-play-area');
    document.querySelectorAll('.seat-title').forEach(el=>el.textContent='长昵称宽度验收测试');
    area.innerHTML='<div class="last-play"><div class="last-play-label">长昵称宽度验收测试 · 顺子</div><div class="played-cards">'+['10','J','Q','K','A'].map(r=>'<span class="playing-card static red"><span class="rank">'+r+'</span><span class="suit">♥</span></span>').join('')+'</div></div>';
    const box=s=>document.querySelector(s).getBoundingClientRect();
    return {leftGap:box('.playing-card.static').left-box('.ring-left').right,rightGap:box('.ring-right').left-box('.playing-card.static:last-child').right,header:box('.table-top').height};
  })()`}); console.log('fixture',fixture.result.value);
}
const info = await send('Runtime.evaluate', { returnByValue: true, expression: "JSON.stringify({url:location.href,title:document.title,w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight})" });
console.log('INFO:', info.result?.value);
const shot = await send('Page.captureScreenshot', { format: 'png' });
writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log('SAVED:', out);
try { await send('Browser.close'); } catch {}
ws.close(); proc.kill(); setTimeout(() => process.exit(process.exitCode || 0), 400);
