// End-to-end UI check driving headless Microsoft Edge / Chrome over the DevTools Protocol.
// No extra dependencies (Node ≥ 22 has a global WebSocket).
// Usage: node tests/e2e/run.mjs <url> <outDir> [browserPath]
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const url = process.argv[2] || 'http://127.0.0.1:5191/';
const out = process.argv[3] || 'e2e-out';
const candidates = [
  process.argv[4],
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const browserPath = candidates.find((p) => existsSync(p));
if (!browserPath) throw new Error('No Chromium-based browser found');
mkdirSync(out, { recursive: true });

const PORT = 9400 + Math.floor(Math.random() * 400);
const profile = mkdtempSync(join(tmpdir(), 'euclid-e2e-'));
const proc = spawn(browserPath, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--hide-scrollbars', '--no-first-run', 'about:blank',
], { stdio: 'ignore' });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pageWs;
for (let i = 0; i < 50 && !pageWs; i++) {
  await sleep(200);
  try {
    const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    pageWs = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
  } catch { /* not up yet */ }
}
if (!pageWs) throw new Error('Could not connect to browser');

const ws = new WebSocket(pageWs);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let id = 0;
const pending = new Map();
const consoleErrors = [];
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
  } else if (msg.method === 'Runtime.exceptionThrown') {
    consoleErrors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
  } else if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
    consoleErrors.push(`${msg.params.type}: ` + msg.params.args.map((a) => a.value ?? a.description).join(' '));
  } else if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
    consoleErrors.push('log: ' + msg.params.entry.text);
  }
});
const send = (method, params = {}) =>
  new Promise((resolve, reject) => {
    const mid = ++id;
    pending.set(mid, { resolve, reject });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
const evaluate = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval error');
  return r.result.value;
};
const shot = async (name) => {
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  writeFileSync(join(out, `${name}.png`), Buffer.from(data, 'base64'));
  return createHash('sha1').update(data).digest('hex');
};
let clipN = 0;
const canvasHash = async () => {
  const r = await evaluate(`JSON.stringify(document.querySelector('#viewer canvas').getBoundingClientRect())`);
  const b = JSON.parse(r);
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: b.x, y: b.y, width: b.width, height: b.height, scale: 0.5 } });
  if (process.env.E2E_DEBUG) writeFileSync(join(out, 'clip-' + (++clipN) + '.png'), Buffer.from(data, 'base64'));
  return createHash('sha1').update(data).digest('hex');
};
async function click(sel) {
  const r = await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({block:'center'}); const b = e.getBoundingClientRect(); return [b.x + b.width/2, b.y + b.height/2]; })()`);
  if (!r) throw new Error('missing ' + sel);
  const [x, y] = r;
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  await sleep(120);
}
async function drag(sel, dx, dy) {
  const [x, y] = await evaluate(`(() => { const b = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [b.x + b.width/2, b.y + b.height/2]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
  for (let i = 1; i <= 10; i++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x + (dx * i) / 10, y: y + (dy * i) / 10, button: 'left', buttons: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: x + dx, y: y + dy, button: 'left', clickCount: 1 });
}
async function typeInto(sel, text) {
  await evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e.focus(); e.value = ''; })()`);
  await send('Input.insertText', { text });
}
const pressEnter = async () => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
};
const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim()`);
const visible = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && !e.closest('[hidden]') && e.getClientRects().length > 0; })()`);

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

await send('Page.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {});

async function load(width, height, mobile) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  await send('Page.navigate', { url });
  await sleep(2500);
}

// ================= DESKTOP =================
await load(1440, 900, false);
check('Desktop: page title', (await evaluate('document.title')).includes('Euclid'));
check('Desktop: WebGL canvas present', await evaluate(`!!document.querySelector('#viewer canvas')`));
check('Desktop: initial sample solved (3-4-5 right at C)', (await text('#resKind')) === 'Tam giác vuông tại C', await text('#resKind'));
const layout = await evaluate(`(() => { const p = document.querySelector('.panel').getBoundingClientRect(); const s = document.querySelector('.stage').getBoundingClientRect(); return { p: p.width, s: s.width, total: innerWidth }; })()`);
check('Desktop: panel ≈ 30% / stage ≈ 70%', Math.abs(layout.p / layout.total - 0.3) < 0.03, JSON.stringify(layout));
check('Desktop: no horizontal overflow', await evaluate('document.documentElement.scrollWidth <= innerWidth'));
const minFont = await evaluate(`Math.min(...[...document.querySelectorAll('body *')].filter(e => e.childNodes.length && [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.getClientRects().length).map(e => parseFloat(getComputedStyle(e).fontSize)))`);
check('Desktop: smallest visible text ≥ 12px', minFont >= 12, `${minFont}px`);
await shot('01-desktop-initial');

// every sample
const sampleNames = await evaluate(`[...document.querySelectorAll('.sample b')].map(b => b.textContent)`);
for (let i = 0; i < sampleNames.length; i++) {
  await click(`.sample:nth-child(${i + 1})`);
  await sleep(150);
  const err = (await visible('#formError')) ? await text('#formError') : '';
  const kind = (await visible('#resKind')) ? await text('#resKind') : '';
  const expectError = sampleNames[i].includes('vô nghiệm');
  check(`Sample "${sampleNames[i]}"`, expectError ? err.includes('Không tồn tại') : !err && kind, err || kind);
}

// two solutions
await click('.sample:nth-child(5)');
await sleep(900);
const solButtons = await evaluate(`document.querySelectorAll('#solSeg button').length`);
check('SSA: two-solution switch visible with 2 options', (await visible('#solSeg')) && solButtons === 2);
const sol1 = await text('#resAngles');
const h1 = await canvasHash();
await shot('02-ssa-solution-1');
await click('#solSeg button:nth-child(2)');
await sleep(900);
const sol2 = await text('#resAngles');
check('SSA: switching to solution 2 changes values', sol1 !== sol2, `${sol1} → ${sol2}`);
check('SSA: switching to solution 2 redraws the model', h1 !== (await canvasHash()));
await shot('03-ssa-solution-2');

// steps dialog
await click('#btnSteps');
await sleep(200);
const nSteps = await evaluate(`document.querySelectorAll('#stepsBody .step').length`);
const stepsText = await text('#stepsBody');
check('Steps dialog opens with steps', (await evaluate(`document.querySelector('#stepsDialog').open`)) && nSteps >= 5, `${nSteps} steps`);
check('Steps mention both SSA branches and chosen solution', stepsText.includes('hai khả năng') && stepsText.includes('Đang xem nghiệm 2'));
check('Steps contain no NaN/undefined', !/NaN|undefined/.test(stepsText));
await shot('04-steps-dialog');
await click('#btnCloseSteps');
check('Steps dialog closes', !(await evaluate(`document.querySelector('#stepsDialog').open`)));

// copy
await click('#btnCopy');
await sleep(300);
const clip = await evaluate(`navigator.clipboard.readText().catch(e => 'ERR ' + e.message)`);
check('Copy puts both solutions on the clipboard', clip.includes('Nghiệm 1') && clip.includes('Nghiệm 2') && clip.includes('Diện tích'), clip.slice(0, 60).replace(/\n/g, ' | '));
check('Copy shows confirmation toast', (await text('#toast')).includes('Đã sao chép'));

// precision
const before = await text('#resSides dd');
await click('#precUp');
const after = await text('#resSides dd');
check('Precision +1 adds a decimal', after.split(',')[1]?.replace(/\D.*$/, '').length === before.split(',')[1]?.replace(/\D.*$/, '').length + 1, `${before} → ${after}`);
await click('#precDown');

// viewer controls
await click('.sample:nth-child(10)');
await sleep(1000);
// Baseline after a reset: the first click inside the viewer fades out the usage hint overlay.
await click('#btnResetView');
await sleep(900);
let h = await canvasHash();
const cam0 = await evaluate('window.__euclid.cameraState()');
await click('#btnZoomIn');
await sleep(200);
let h2 = await canvasHash();
check('Zoom in changes the view', h !== h2);
await click('#btnZoomOut');
await click('#btnZoomOut');
await sleep(200);
check('Zoom out changes the view', h2 !== (await canvasHash()));
await click('#btnResetView');
await sleep(900);
const cam1 = await evaluate('window.__euclid.cameraState()');
const camDiff = Math.max(...cam0.pos.map((v, i) => Math.abs(v - cam1.pos[i])), ...cam0.target.map((v, i) => Math.abs(v - cam1.target[i])));
check('Reset view returns to the fitted camera pose', camDiff < 1e-6, 'max diff ' + camDiff.toExponential(1));
await drag('#viewer', 160, 40);
await sleep(700);
check('Mouse drag rotates the 3D model', (await canvasHash()) !== h);
await click('#btnResetView');
await sleep(900);
await click('#btnHeights');
await sleep(150);
check('Altitudes toggle on (labels visible)', await evaluate(`[...document.querySelectorAll('.lbl-height')].some(e => e.style.display !== 'none' && e.textContent.startsWith('h'))`));
await shot('05-3d-heights');
h = await canvasHash();
await click('#btnGrid');
await sleep(150);
check('Grid toggle changes the view', h !== (await canvasHash()));
await click('#btnGrid');
await click('#modeSeg button[data-mode="2d"]');
await sleep(300);
check('2D mode active', (await evaluate(`document.querySelector('#modeSeg .active').dataset.mode`)) === '2d');
await shot('06-2d-heights');
await drag('#viewer', 120, 0);
await sleep(600);
await shot('07-2d-panned');
await click('#btnResetView');
await sleep(800);
await click('#btnHeights');
await click('#modeSeg button[data-mode="3d"]');

// fullscreen
await click('#btnFullscreen');
await sleep(500);
const fsOn = await evaluate(`document.fullscreenElement === document.querySelector('#viewer') || document.querySelector('#viewer').classList.contains('pseudo-fs')`);
check('Fullscreen enters', fsOn);
await shot('08-fullscreen');
await click('#btnFullscreen');
await sleep(500);
check('Fullscreen exits', !(await evaluate(`!!document.fullscreenElement || document.querySelector('#viewer').classList.contains('pseudo-fs')`)));

// types, enter key, invalid input
await click('#btnReset');
check('Reset clears inputs and results', (await evaluate(`[...document.querySelectorAll('#form input')].every(i => !i.value)`)) && !(await visible('#resultsBody')));
await click('#typeSeg button[data-type="right"]');
check('Right type shows vertex chooser', await visible('#vertexRow'));
await typeInto('#in-a', '5');
await typeInto('#in-b', '12');
await pressEnter();
await sleep(300);
check('Enter key solves; right at C with legs 5, 12 → c = 13', (await text('#resSides')).includes('13,0000'), await text('#resSides'));
await click('#btnReset');
await typeInto('#in-a', '1');
await typeInto('#in-b', '2');
await typeInto('#in-c', '3');
await click('#btnSolve');
check('Degenerate 1-2-3 reports collinear points', (await text('#formError')).includes('thẳng hàng'));
await typeInto('#in-a', 'abc');
await click('#btnSolve');
check('Non-numeric input flagged on the field', (await evaluate(`document.querySelector('#in-a').parentElement.classList.contains('invalid')`)) && (await visible('#formError')));
await click('#btnReset');
await typeInto('#in-a', '3,5');
await typeInto('#in-B', `36°52'`);
await typeInto('#in-C', '90');
await click('#btnSolve');
check('Decimal comma and D°M′ angle input accepted', (await visible('#resultsBody')) && (await text('#resSides')).includes('3,5000'), await text('#resSides'));

// ================= MOBILE =================
for (const [w, hgt] of [[390, 844], [320, 640]]) {
  await load(w, hgt, true);
  check(`Mobile ${w}px: no horizontal overflow`, await evaluate('document.documentElement.scrollWidth <= innerWidth'), `${await evaluate('document.documentElement.scrollWidth')} vs ${w}`);
  const small = await evaluate(`[...document.querySelectorAll('button, input')].filter(e => e.getClientRects().length).map(e => { const b = e.getBoundingClientRect(); return { t: (e.textContent || e.id).trim().slice(0, 18), h: Math.round(b.height), w: Math.round(b.width) }; }).filter(x => x.h < 34 || x.w < 34)`);
  check(`Mobile ${w}px: all tap targets ≥ 34px`, small.length === 0, JSON.stringify(small));
  const vb = await evaluate(`(() => { const b = document.querySelector('#viewer').getBoundingClientRect(); return [Math.round(b.width), Math.round(b.height)]; })()`);
  check(`Mobile ${w}px: 3D viewer fits width`, vb[0] === w && vb[1] >= 300, vb.join('×'));
  await shot(`09-mobile-${w}-top`);
  // iPhone Safari has no element fullscreen API: the CSS overlay fallback must cover the whole screen.
  await evaluate(`Element.prototype.requestFullscreen = undefined; Element.prototype.webkitRequestFullscreen = undefined;`);
  await click('#btnFullscreen');
  await sleep(300);
  const fsRect = await evaluate(`(() => { const v = document.querySelector('#viewer'); const b = v.getBoundingClientRect(); return { pseudo: v.classList.contains('pseudo-fs'), w: Math.round(b.width), h: Math.round(b.height) }; })()`);
  check(`Mobile ${w}px: fullscreen fallback (no API) covers the screen`, fsRect.pseudo && fsRect.w === w && fsRect.h === hgt, JSON.stringify(fsRect));
  const vtx = await evaluate(`[...document.querySelectorAll('.lbl-vertex')].map(e => { const b = e.getBoundingClientRect(); return b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight; })`);
  check(`Mobile ${w}px: whole triangle stays framed in fullscreen`, vtx.length === 3 && vtx.every(Boolean), JSON.stringify(vtx));
  await shot(`09b-mobile-${w}-fullscreen-fallback`);
  await click('#btnFullscreen');
  await sleep(200);
  check(`Mobile ${w}px: fullscreen fallback exits`, !(await evaluate(`document.querySelector('#viewer').classList.contains('pseudo-fs')`)));
  await click('.sample:nth-child(5)');
  await sleep(1200);
  await shot(`10-mobile-${w}-viewer`);
  await evaluate(`document.querySelector('#results').scrollIntoView()`);
  await sleep(200);
  await shot(`11-mobile-${w}-results`);
}

check('No console errors or exceptions', consoleErrors.length === 0, consoleErrors.join(' | '));
const failed = results.filter((r) => !r.pass);
writeFileSync(join(out, 'report.json'), JSON.stringify({ url, results, consoleErrors }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
ws.close();
proc.kill();
process.exit(failed.length ? 1 : 0);
