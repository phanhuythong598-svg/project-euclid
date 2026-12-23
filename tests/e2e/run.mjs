// End-to-end UI check driving headless Microsoft Edge / Chrome over the DevTools Protocol.
// No extra dependencies (Node ≥ 22 has a global WebSocket).
// Usage: node tests/e2e/run.mjs <url> <outDir> [browserPath]
// The checks are split in independent parts, each with its own browser, that run at the same time.
// E2E_PART=solve|view|input|wide|narrow runs a single part.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const url = process.argv[2] || 'http://127.0.0.1:5191/';
const out = resolve(process.argv[3] || 'e2e-out');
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

const PARTS = ['solve', 'view', 'input', 'wide', 'narrow'];
const part = process.env.E2E_PART;
if (!part) {
  const codes = await Promise.all(PARTS.map((p) => new Promise((done) => {
    const child = spawn(process.execPath, [fileURLToPath(import.meta.url), url, out, browserPath], { env: { ...process.env, E2E_PART: p } });
    let log = '';
    child.stdout.on('data', (d) => (log += d));
    child.stderr.on('data', (d) => (log += d));
    child.on('close', (code) => { console.log(`===== ${p} =====\n${log}`); done(code); });
  })));
  const reports = PARTS.map((p) => join(out, `report-${p}.json`)).filter((f) => existsSync(f)).map((f) => JSON.parse(readFileSync(f, 'utf8')));
  const total = reports.flatMap((r) => r.results);
  console.log(`TOTAL ${total.filter((r) => r.pass).length}/${total.length} checks passed; parts failed: ${PARTS.filter((_, i) => codes[i]).join(', ') || 'none'}`);
  process.exit(codes.some(Boolean) ? 1 : 0);
}
if (!PARTS.includes(part)) throw new Error('Unknown part ' + part);
try { rmSync(join(out, `report-${part}.json`)); } catch { /* first run */ }

const PORT = 9400 + PARTS.indexOf(part) * 100 + Math.floor(Math.random() * 100);
const profile = mkdtempSync(join(tmpdir(), 'euclid-e2e-'));
const proc = spawn(browserPath, [
  '--headless=new', `--remote-debugging-port=${PORT}`, `--user-data-dir=${profile}`,
  '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-first-run', 'about:blank',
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
/** Hash of the figure as shown; `skip` leaves out that many pixels at the top (the toolbar). */
const canvasHash = async (skip = 0) => {
  const r = await evaluate(`JSON.stringify(document.querySelector('#viewer canvas').getBoundingClientRect())`);
  const b = JSON.parse(r);
  const { data } = await send('Page.captureScreenshot', { format: 'png', clip: { x: b.x, y: b.y + skip, width: b.width, height: b.height - skip, scale: 0.5 } });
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
const visible = (sel) => evaluate(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); return !!e && e.checkVisibility(); })()`);

const results = [];
const check = (name, pass, detail = '') => {
  results.push({ name, pass: !!pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
};

await send('Page.enable');
await send('DOM.enable');
await send('Runtime.enable');
await send('Log.enable');
await send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'] }).catch(() => {});

async function load(width, height, mobile) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Emulation.setTouchEmulationEnabled', { enabled: mobile });
  await send('Page.navigate', { url });
  await sleep(2500);
}

const setTheme = (dark) => evaluate(`(() => { if ((document.documentElement.dataset.theme === 'dark') !== ${dark}) document.querySelector('#btnTheme').click(); })()`);
const selectSample = async (name) => {
  const ok = await evaluate(`(() => { const b = [...document.querySelectorAll('.sample')].find(b => b.querySelector('.sample-name').textContent === ${JSON.stringify(name)}); if (!b) return false; b.click(); return true; })()`);
  if (!ok) throw new Error('missing sample ' + name);
  await sleep(150);
};
const cardText = (key) => evaluate(`document.querySelector('.val[data-key="${key}"] .val-main')?.textContent.trim()`);
const escape = async () => {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  await sleep(100);
};
/** Visible figure labels that touch each other, a floating toolbar, or leave the viewer. */
const labelProblems = () => evaluate(`(() => {
  const r = (e) => e.getBoundingClientRect();
  const hit = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
  const v = r(document.querySelector('#viewer'));
  const ls = [...document.querySelectorAll('.lbl')].filter(e => e.style.display !== 'none');
  const bars = [...document.querySelectorAll('.seg-mode, .tools')];
  const bad = [];
  ls.forEach((e, i) => {
    const b = r(e);
    if (b.left < v.left || b.right > v.right || b.top < v.top || b.bottom > v.bottom) bad.push(e.textContent + ' outside');
    ls.slice(i + 1).forEach(o => hit(b, r(o)) && bad.push(e.textContent + ' × ' + o.textContent));
    bars.forEach(o => hit(b, r(o)) && bad.push(e.textContent + ' × toolbar'));
  });
  // an angle label must read as its own corner
  const mid = (e) => { const b = r(e); return [(b.left + b.right) / 2, (b.top + b.bottom) / 2]; };
  const pts = window.__euclid.screenPoints().map(p => [p.x + v.left, p.y + v.top]);
  [...document.querySelectorAll('.lbl-angle')].forEach((e, i) => {
    if (e.style.display === 'none') return;
    const d = pts.map(p => Math.hypot(p[0] - mid(e)[0], p[1] - mid(e)[1]));
    if (d.indexOf(Math.min(...d)) !== i) bad.push(e.textContent + ' at the wrong corner');
  });
  return ls.length ? bad : ['no labels'];
})()`);
/** WCAG contrast of every visible text against the nearest opaque background. */
const lowContrast = () => evaluate(`(() => {
  const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const rgba = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); return [...cv.getImageData(0, 0, 1, 1).data]; };
  const lum = (c) => { const [r, g, b] = c.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const bgOf = (e) => { for (; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] === 255) return c; } return [255, 255, 255, 255]; };
  const out = new Set();
  document.querySelectorAll('body *').forEach(e => {
    if (!e.checkVisibility({ visibilityProperty: true }) || e.closest(':disabled, .toast, .gizmo')) return;
    if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) return;
    const a = lum(rgba(getComputedStyle(e).color).slice(0, 3)), b = lum(bgOf(e).slice(0, 3));
    const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    if (ratio < 4.5) out.add(e.tagName + '.' + (e.className.baseVal ?? e.className) + ' "' + e.textContent.trim().slice(0, 20) + '" ' + ratio.toFixed(2));
  });
  return [...out];
})()`);
await send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: out, eventsEnabled: true }).catch(() => {});

// ================= SOLVE: results, solution, samples, copy, import / export =================
async function partSolve() {
  await load(1440, 900, false);
  check('Page title', (await evaluate('document.title')).includes('Euclid Studio'));
  check('Initial sample solved (right at C, legs 3 and 4)', (await text('#resKind')) === 'Tam giác vuông tại C', await text('#resKind'));
  check('Right type shows the fixed angle read-only with a lock (C = 90°)', await evaluate(`(() => { const c = document.querySelector('#in-C'); return c.readOnly && c.value === '90°' && getComputedStyle(c.parentElement.querySelector('.lock')).display !== 'none'; })()`));
  check('Exact values use "=", rounded values use "≈", no redundant zeros', (await cardText('c')) === 'c = 5' && (await cardText('A')) === 'A ≈ 36,8699°' && (await cardText('C')) === 'C = 90°', [await cardText('c'), await cardText('A'), await cardText('C')].join(' | '));
  check('Given values are tagged "Đã cho", computed ones are not', await evaluate(`(() => { const b = (k) => document.querySelector('.val[data-key="' + k + '"] .origin')?.textContent; return b('a') === 'Đã cho' && !b('c') && b('C') === 'Đã cho' && !b('A'); })()`));
  check('Sides and angles in separate groups', await evaluate(`[...document.querySelectorAll('#resSides .val')].map(e => e.dataset.key).join('') === 'abc' && [...document.querySelectorAll('#resAngles .val')].map(e => e.dataset.key).join('') === 'ABC'`));
  check('Area and perimeter', (await text('#resArea')) === '6' && (await text('#resPerim')) === '12');
  check('Altitudes start folded', !(await visible('#resHeights .height-val')));
  await click('#heightsBox summary');
  const hts = await evaluate(`[...document.querySelectorAll('#resHeights .height-val')].map(e => e.textContent).join(' | ')`);
  check('Altitudes unfold (h_a = 4, h_b = 3, h_c = 2,4)', hts === 'ha = 4 | hb = 3 | hc = 2,4' && (await visible('#resHeights .height-val')), hts);
  check('Result is confirmed by the independent check', (await text('#resVerify')).includes('Đã kiểm tra lại') && !(await evaluate(`document.querySelector('#resVerify').classList.contains('bad')`)));

  check('Solution starts folded', !(await visible('.step')));
  await click('#stepsPanel > summary');
  await sleep(700);
  check('Solution unfolds and scrolls into view', (await visible('.step')) && (await evaluate(`document.querySelector('.step').getBoundingClientRect().bottom < innerHeight`)));
  const shortSteps = await evaluate(`[...document.querySelectorAll('.step')].map(s => s.querySelector('.step-title').textContent + ' → ' + (s.querySelector('.step-result')?.getAttribute('aria-label') ?? ''))`);
  check('Each step shows its result', shortSteps.includes('Tính cạnh huyền c → c = 5') && shortSteps.includes('Tính góc A → A ≈ 36,8699°') && shortSteps.includes('Dữ kiện → a = 3, b = 4'), shortSteps.join(' | '));
  check('Detailed formulas start hidden', !(await visible('.step-formulas')));
  await click('#btnFormulas');
  const nMath = await evaluate(`document.querySelectorAll('.step-formulas msqrt, .step-formulas mfrac').length`);
  check('Detailed formulas on demand (MathML roots and fractions)', (await visible('.step-formulas')) && nMath >= 4 && (await text('#stepsBody')).includes('Py-ta-go'), nMath + ' roots/fractions');
  check('Steps contain no NaN/undefined', !/NaN|undefined/.test(await text('#stepsBody')));
  check('One accent: letters and values use the text colours only', await evaluate(`(() => { const ok = new Set(['--text', '--muted', '--total-text'].map(v => { const e = document.body.appendChild(document.createElement('i')); e.style.color = 'var(' + v + ')'; const c = getComputedStyle(e).color; e.remove(); return c; })); return [...document.querySelectorAll('.var, .lbl, .lbl i, .step mi, .val-main, .metrics dd')].every(e => ok.has(getComputedStyle(e).color)); })()`));
  await shot('solve-steps-formulas');
  await click('#btnFormulas');
  check('Detailed formulas hide again', !(await visible('.step-formulas')));
  await click('#stepsPanel > summary');

  await click('#btnSidebar');
  await sleep(300);
  await click('#samples summary');
  check('Samples list opens', (await evaluate(`document.querySelector('#samples').open`)) && (await visible('.sample')));
  const sampleNames = await evaluate(`[...document.querySelectorAll('.sample-name')].map(e => e.textContent)`);
  await click('.sample[data-sample="10"]');
  await sleep(900);
  await click('.sample[data-sample="5"]');
  await sleep(900);
  const arcs = await evaluate('window.__euclid.arcState()');
  check('Every angle arc fully drawn after switching triangles (right → obtuse)', arcs.length === 3 && arcs.every((a) => a.segments > 2 && a.drawn === a.segments), JSON.stringify(arcs));
  for (const name of sampleNames) {
    await selectSample(name);
    const err = (await visible('#formError')) ? await text('#formError') : '';
    const kind = (await visible('#resKind')) ? await text('#resKind') : '';
    const none = name === 'Vô nghiệm';
    check('Sample "' + name + '"', none ? err.includes('Không tồn tại') && !(await visible('#resultsBody')) : !err && kind, err || kind);
    if (!none) {
      await sleep(900);
      const bad = await labelProblems();
      check('  labels clear of each other and of the toolbar', bad.length === 0, bad.join('; '));
    }
  }

  await selectSample('Có hai nghiệm');
  await sleep(900);
  check('Two solutions: switch visible with 2 options', (await visible('#solSeg')) && (await evaluate(`document.querySelectorAll('#solSeg button').length`)) === 2);
  const sol1 = await text('#resAngles');
  const h1 = await canvasHash();
  await click('#solSeg button:nth-child(2)');
  await sleep(900);
  const sol2 = await text('#resAngles');
  check('Two solutions: switching changes the values', sol1 !== sol2, sol1 + ' → ' + sol2);
  check('Two solutions: switching redraws the model', h1 !== (await canvasHash()));
  const stepsText = await text('#stepsBody');
  check('Two solutions: steps follow the chosen one', (await text('#stepsSol')).includes('Nghiệm 2') && stepsText.includes('hai khả năng') && stepsText.includes('Đang xem nghiệm 2'));
  await shot('solve-solution-2');

  await click('#btnCopy');
  await sleep(300);
  let clip = await evaluate(`navigator.clipboard.readText().catch(e => 'ERR ' + e.message)`);
  check('Copy: both solutions and the data line on the clipboard', clip.includes('Nghiệm 1') && clip.includes('Nghiệm 2') && clip.includes('Diện tích') && clip.includes('Dữ kiện: a = 6; b = 10; A = 30'), clip.slice(0, 80).replace(/\n/g, ' | '));
  check('Copy shows confirmation toast', (await text('#toast')).includes('Đã sao chép'));
  await click('#stepsPanel > summary');
  await sleep(600);
  await click('#btnCopySteps');
  await sleep(300);
  clip = await evaluate(`navigator.clipboard.readText().catch(e => 'ERR ' + e.message)`);
  check('Copy solution: text of the shown solution', clip.startsWith('CÁCH TÍNH KẾT QUẢ — NGHIỆM 2') && clip.includes('arcsin'), clip.slice(0, 60));

  const exportPath = join(out, 'euclid-ket-qua.txt');
  try { rmSync(exportPath); } catch {}
  await click('#btnExport');
  for (let i = 0; i < 30 && !existsSync(exportPath); i++) await sleep(100);
  await sleep(200);
  const exported = existsSync(exportPath) ? readFileSync(exportPath, 'utf8') : '';
  check('Export: text file with results and both solutions\' steps', exported.includes('EUCLID — Kết quả') && exported.includes('CÁCH TÍNH KẾT QUẢ — NGHIỆM 1') && exported.includes('CÁCH TÍNH KẾT QUẢ — NGHIỆM 2'), exported.length + ' chars');
  await click('#btnReset');
  const { root } = await send('DOM.getDocument');
  const setFile = async (path) => {
    const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#fileImport' });
    await send('DOM.setFileInputFiles', { nodeId, files: [path] });
    await sleep(600);
  };
  if (exported) await setFile(exportPath);
  check('Import: the exported file restores the same problem', (await evaluate(`document.querySelector('#in-a').value + '|' + document.querySelector('#in-b').value + '|' + document.querySelector('#in-A').value`)) === '6|10|30' && (await evaluate(`document.querySelectorAll('#solSeg button').length`)) === 2);
  const badPath = join(out, 'bad-input.txt');
  writeFileSync(badPath, 'a = abc\nb = 4\n');
  await setFile(badPath);
  check('Import: invalid data is rejected before solving', (await text('#formError')).includes('Tệp không hợp lệ') && (await evaluate(`document.querySelector('#in-a').value`)) === '6', await text('#formError'));
  const typedPath = join(out, 'typed-input.txt');
  writeFileSync(typedPath, 'loại = vuông tại C\na = 5\nb = 12\n');
  await setFile(typedPath);
  check('Import: hand-written file with a triangle type', (await cardText('c')) === 'c = 13' && (await text('#resKind')) === 'Tam giác vuông tại C', await cardText('c'));
}

// ================= VIEW: figure, toolbar, options menu, fullscreen =================
async function partView() {
  await load(1440, 900, false);
  check('WebGL canvas present', await evaluate(`!!document.querySelector('#viewer canvas')`));
  check('3D: axes gizmo shown (x, y, z)', await evaluate(`(() => { const g = document.querySelector('.gizmo'); return !!g && !g.hidden && g.textContent === 'xyz'; })()`));
  await selectSample('Tam giác tù');
  await sleep(1000);
  let h = await canvasHash();
  const cam0 = await evaluate('window.__euclid.cameraState()');
  await click('#btnZoomIn');
  await sleep(200);
  const h2 = await canvasHash();
  check('Zoom in changes the view', h !== h2);
  await click('#btnZoomOut');
  await click('#btnZoomOut');
  await sleep(200);
  check('Zoom out changes the view', h2 !== (await canvasHash()));
  await click('#btnMore');
  check('Options menu opens', (await visible('#morePop')) && (await evaluate(`document.querySelector('#btnMore').getAttribute('aria-expanded')`)) === 'true');
  await click('#btnResetView');
  await sleep(900);
  const cam1 = await evaluate('window.__euclid.cameraState()');
  const camDiff = Math.max(...cam0.pos.map((v, i) => Math.abs(v - cam1.pos[i])), ...cam0.target.map((v, i) => Math.abs(v - cam1.target[i])));
  check('Reset view returns to the fitted camera pose', camDiff < 1e-6, 'max diff ' + camDiff.toExponential(1));
  await escape();
  check('Options menu closes with Escape', !(await visible('#morePop')));
  await drag('#viewer', 160, 40);
  await sleep(700);
  check('Mouse drag rotates the 3D model', (await canvasHash()) !== h);
  await click('#btnZoomOut');
  await sleep(300);
  // the drag has inertia: compare only once the camera has come to rest
  let camD = await evaluate('window.__euclid.cameraState()');
  for (let i = 0, same = 0; i < 40 && same < 3; i++) {
    await sleep(100);
    const c = await evaluate('window.__euclid.cameraState()');
    same = JSON.stringify(c) === JSON.stringify(camD) ? same + 1 : 0;
    camD = c;
  }
  const dirOf = (c) => { const d = c.pos.map((v, i) => v - c.target[i]); const n = Math.hypot(...d); return d.map((x) => x / n); };
  await click('#btnFit');
  await sleep(900);
  const camF = await evaluate('window.__euclid.cameraState()');
  const dd = Math.max(...dirOf(camD).map((v, i) => Math.abs(v - dirOf(camF)[i])));
  check('Fit view keeps the viewing direction and re-frames the triangle', dd < 1e-6 && Math.hypot(...camF.target) < 1e-9 && Math.abs(Math.hypot(...camF.pos) - Math.hypot(...camD.pos.map((v, i) => v - camD.target[i]))) > 0.01, 'dir diff ' + dd.toExponential(1));
  await click('#btnMore');
  await click('#btnResetView');
  await sleep(900);
  const shown = (cls) => evaluate(`[...document.querySelectorAll('.lbl-${cls}')].filter(e => e.style.display !== 'none').length`);
  for (const [btn, cls, name, start] of [['#btnAngles', 'angle', 'Angles', 3], ['#btnSides', 'side', 'Side lengths', 3], ['#btnHeights', 'height', 'Altitudes', 0]]) {
    const before = await shown(cls);
    const hb = await canvasHash();
    await click(btn);
    await sleep(250);
    const after = await shown(cls);
    check(name + ' toggle on the figure', before === start && after === 3 - start && hb !== (await canvasHash()) && (await evaluate(`document.querySelector('${btn}').getAttribute('aria-pressed')`)) === String(!start), before + ' → ' + after);
    if (start) await click(btn);
  }
  await sleep(200);
  h = await canvasHash();
  await click('#btnGrid');
  await sleep(200);
  check('Grid toggle changes the view', h !== (await canvasHash()));
  await click('#btnGrid');
  await shot('view-menu-heights-3d');
  await click('#hModel');
  await escape();
  await click('#modeSeg button[data-mode="2d"]');
  await sleep(300);
  // the graphics context can be taken away and given back
  await sleep(700);
  const beforeLoss = await canvasHash(80);
  await evaluate(`(() => { window.__lose = document.querySelector('#viewer canvas').getContext('webgl2').getExtension('WEBGL_lose_context'); window.__lose.loseContext(); })()`);
  await sleep(300);
  await evaluate('window.__lose.restoreContext()');
  await sleep(800);
  check('Figure comes back unchanged after a lost graphics context', (await canvasHash(80)) === beforeLoss);
  check('2D mode active', (await evaluate(`document.querySelector('#modeSeg .active').dataset.mode`)) === '2d');
  check('Altitudes of an obtuse triangle stay in the frame', (await labelProblems()).length === 0 && (await evaluate(`document.querySelectorAll('.lbl-height').length`)) === 3, (await labelProblems()).join('; '));
  await shot('view-2d-heights');

  // true proportions in 2D: measure the drawn triangle between its vertex dots via the camera
  await selectSample('Vuông tại C');
  await sleep(1000);
  const p = await evaluate('window.__euclid.screenPoints()');
  const len = (i, j) => Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y);
  const [la, lb, lc] = [len(1, 2), len(2, 0), len(0, 1)];
  check('2D: drawn sides are in the exact ratio 3 : 4 : 5', Math.abs(la / lb - 3 / 4) < 1e-3 && Math.abs(lc / lb - 5 / 4) < 1e-3, [la, lb, lc].map((x) => x.toFixed(1)).join(' : '));
  await drag('#viewer', 120, 0);
  await sleep(600);
  const p2 = await evaluate('window.__euclid.screenPoints()');
  check('2D: drag pans without distorting', Math.abs(p2[0].x - p[0].x - 120) < 40 && p2[0].x !== p[0].x && Math.abs(Math.hypot(p2[1].x - p2[2].x, p2[1].y - p2[2].y) - la) < 0.5, (p2[0].x - p[0].x).toFixed(1) + 'px');
  await click('#modeSeg button[data-mode="3d"]');

  await click('#btnFullscreen');
  await sleep(500);
  check('Fullscreen enters', await evaluate(`document.fullscreenElement === document.querySelector('#modelPanel') || document.querySelector('#modelPanel').classList.contains('pseudo-fs')`));
  await click('#btnMore');
  check('Fullscreen keeps the toolbar and options usable', (await visible('#btnZoomIn')) && (await visible('#btnResetView')));
  await click('#btnMore');
  await shot('view-fullscreen');
  await click('#btnFullscreen');
  await sleep(500);
  check('Fullscreen exits', !(await evaluate(`!!document.fullscreenElement || document.querySelector('#modelPanel').classList.contains('pseudo-fs')`)));

  // a very narrow triangle: labels move outside the corners instead of covering the sides
  await evaluate(`(() => { document.querySelector('#btnReset').click(); const set = (k, v) => (document.querySelector('#in-' + k).value = v); set('a', '1'); set('b', '9'); set('c', '9'); document.querySelector('#btnSolve').click(); })()`);
  await sleep(1000);
  const thin = await labelProblems();
  check('Narrow triangle (1, 9, 9): labels stay apart', thin.length === 0, thin.join('; '));
  await shot('view-narrow');
}

// ================= INPUT: sidebar, form, errors, settings =================
async function partInput() {
  await load(1440, 900, false);
  const expanded = () => evaluate(`document.querySelector('#btnSidebar').getAttribute('aria-expanded')`);
  const share = () => evaluate(`(() => { const w = (s) => document.querySelector(s).getBoundingClientRect().width; return w('.model') / w('.workspace'); })()`);
  const seen = (sel) => evaluate(`(() => { const e = document.querySelector('${sel}'); return getComputedStyle(e).visibility === 'visible' && e.getBoundingClientRect().left >= 0; })()`);
  check('Sidebar starts closed and out of the tab order', (await expanded()) === 'false' && !(await seen('#sidebar')) && (await evaluate(`document.querySelector('#sidebar').inert`)));
  const s0 = await share();
  check('Model takes about 75% of the main area with the sidebar closed', Math.abs(s0 - 0.75) < 0.02, (s0 * 100).toFixed(1) + '%');
  await click('#btnSidebar');
  await sleep(400);
  check('Sidebar opens beside the model, focus on side a', (await expanded()) === 'true' && (await seen('#sidebar')) && (await evaluate('document.activeElement.id')) === 'in-a' && (await evaluate(`document.querySelector('.model').getBoundingClientRect().left >= document.querySelector('#sidebar').getBoundingClientRect().right - 1`)));
  check('Sidebar holds type, sides, angles, solve, reset, samples, import, export', await evaluate(`['#typeSeg', '#in-a', '#in-b', '#in-c', '#in-A', '#in-B', '#in-C', '#btnSolve', '#btnReset', '#samples', '#btnImport', '#btnExport'].every(s => document.querySelector('#sidebar ' + s)?.getClientRects().length)`));
  await shot('input-sidebar');
  await escape();
  check('Escape closes the sidebar and returns the focus', (await expanded()) === 'false' && (await evaluate('document.activeElement.id')) === 'btnSidebar');
  await click('#btnSidebar');
  await sleep(300);

  await click('#btnReset');
  check('Reset clears inputs, results and solution', (await evaluate(`[...document.querySelectorAll('#form input:not([type=file])')].every(i => !i.value)`)) && !(await visible('#resultsBody')) && !(await visible('#stepsPanel')) && (await visible('#viewerEmpty')));
  await click('#btnSolve');
  check('Missing data: nothing entered', (await visible('#formError')) && !(await visible('#resultsBody')), await text('#formError'));
  await typeInto('#in-A', '40'); await typeInto('#in-B', '60'); await typeInto('#in-C', '80');
  await click('#btnSolve');
  check('Missing data: three angles, no side', (await text('#formError')).includes('cạnh') && !(await visible('#resultsBody')), await text('#formError'));
  await shot('input-error');
  await click('#btnReset');
  await click('#typeSeg button[data-type="right"]');
  check('Right type shows the vertex chooser', await visible('#vertexSel'));
  await typeInto('#in-a', '5');
  await typeInto('#in-b', '12');
  await pressEnter();
  await sleep(300);
  check('Enter key solves; right at C with legs 5, 12 → c = 13; sidebar stays open on desktop', (await cardText('c')) === 'c = 13' && (await expanded()) === 'true', await cardText('c'));
  await click('#typeSeg button[data-type="equilateral"]');
  check('Equilateral fixes all angles at 60° (read-only)', await evaluate(`['A','B','C'].every(k => { const e = document.querySelector('#in-' + k); return e.readOnly && e.value === '60°'; })`));
  await click('#typeSeg button[data-type="any"]');
  check('Leaving a type restores the angle fields', await evaluate(`['A','B','C'].every(k => !document.querySelector('#in-' + k).readOnly && document.querySelector('#in-' + k).value === '')`));
  await click('#btnReset');
  await typeInto('#in-a', '1'); await typeInto('#in-b', '2'); await typeInto('#in-c', '3');
  await click('#btnSolve');
  check('Degenerate 1-2-3 reports collinear points', (await text('#formError')).includes('thẳng hàng'));
  await typeInto('#in-a', 'abc');
  await click('#btnSolve');
  check('Non-numeric input flagged on the field', (await evaluate(`document.querySelector('#in-a').parentElement.classList.contains('invalid')`)) && (await visible('#formError')));
  await typeInto('#in-a', '-3');
  await click('#btnSolve');
  check('Negative side rejected', (await visible('#formError')) && !(await visible('#resultsBody')), await text('#formError'));
  await click('#btnReset');
  await typeInto('#in-a', '3,5'); await typeInto('#in-B', "36°52'"); await typeInto('#in-C', '90');
  await click('#btnSolve');
  check('Decimal comma and D°M′ angle input accepted', (await visible('#resultsBody')) && (await cardText('a')) === 'a = 3,5', await cardText('a'));

  await click('#btnSettings');
  check('Settings open', await visible('#settingsPop'));
  await selectSample('Hai cạnh và góc xen giữa');
  const before = await cardText('a');
  // a = √39 = 6,2449979…: 4 and 5 decimals both show 6,245 (trailing zero dropped), 6 decimals show 6,244998
  await click('#precUp'); await click('#precUp');
  const after = await cardText('a');
  check('Precision +2 shows more decimals (trailing zeros dropped)', before === 'a ≈ 6,245' && after === 'a ≈ 6,244998' && (await text('#precOut')) === '6', before + ' → ' + after);
  for (let i = 0; i < 4; i++) await click('#precUp');
  check('10 decimals still fit the results panel', await evaluate(`[...document.querySelectorAll('.val-num, .metrics dd')].every(e => e.scrollWidth <= e.clientWidth + 1) && ['.results', '#sidebar'].every(s => { const e = document.querySelector(s); return e.scrollWidth <= e.clientWidth; }) && [...document.querySelectorAll('.val-num, .metrics dd')].every(e => e.scrollWidth <= e.clientWidth && e.getClientRects().length && e.getBoundingClientRect().height < 40) && document.documentElement.scrollWidth <= innerWidth`));
  check('10 decimals: numbers keep their size', (await evaluate(`[...document.querySelectorAll('.val-num')].every(e => getComputedStyle(e).fontSize === '22px')`)));
  check('10 decimals: a rounded √39 is written with "≈"', (await cardText('a')).startsWith('a ≈ 6,2449979984'), await cardText('a'));
  await shot('input-10-decimals');
  for (let i = 0; i < 6; i++) await click('#precDown');
  await escape();
  check('Settings close with Escape', !(await visible('#settingsPop')));
  await click('#btnSettings');
  await click('#btnTheme');
  check('Dark theme on', (await evaluate('document.documentElement.dataset.theme')) === 'dark' && (await evaluate(`document.querySelector('#btnTheme').getAttribute('aria-checked')`)) === 'true');
  await click('#viewer');
  check('Settings close on an outside press', !(await visible('#settingsPop')));
  await load(1440, 900, false);
  check('Dark theme is remembered', (await evaluate('document.documentElement.dataset.theme')) === 'dark');
  await setTheme(false);
  check('Dark theme off', (await evaluate('document.documentElement.dataset.theme')) === 'light');

  await click('#btnSidebar'); // closed again by the reload above
  await sleep(500);
  await click('#btnReset');
  const solveAngle = async (A) => { await typeInto('#in-b', '7'); await typeInto('#in-c', '5'); await typeInto('#in-A', A); await click('#btnSolve'); return (await visible('#formError')) ? text('#formError') : text('#resBasis'); };
  check('A space between digits is refused, not joined ("12 5" ≠ 125°)', (await solveAngle('12 5')).includes('dấu cách'));
  check('Curly quotes of phone keyboards accepted (36°52’12”)', (await solveAngle('36°52’12”')).includes('A = 36,87°'), await text('#resBasis'));

  // a browser without WebGL: no figure, but an explanation, the results and the steps
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: 'HTMLCanvasElement.prototype.getContext = () => null;' });
  const errorsBefore = consoleErrors.length;
  await load(1440, 900, false);
  check('Without WebGL: results and steps shown, the missing figure explained', (await visible('#resultsBody')) && (await evaluate(`document.querySelectorAll('.step').length`)) > 5 && (await visible('#viewerEmpty p')) && (await text('#viewerEmpty p')).includes('WebGL') && !(await visible('#btnEmptyInput')));
  consoleErrors.splice(errorsBefore); // three.js reports the missing context
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
}

// ================= SIZES: layout, touch targets, contrast, screenshots =================
async function partSizes(sizes) {
  for (const [w, hgt] of sizes) {
    const phone = w < 600;
    const drawer = w < 1100;
    const at = w + 'px: ';
    await load(w, hgt, phone);
    await setTheme(false);
    const noOverflow = () => evaluate(`document.documentElement.scrollWidth <= innerWidth && ['.results', '#sidebar'].every(s => { const e = document.querySelector(s); return e.scrollWidth <= e.clientWidth; }) && [...document.querySelectorAll('.val-num, .metrics dd')].every(e => e.scrollWidth <= e.clientWidth && e.getClientRects().length && e.getBoundingClientRect().height < 40)`);
    const lay = await evaluate(`(() => { const r = (s) => document.querySelector(s).getBoundingClientRect(); const m = r('.model'), res = r('.results'); return { side: res.left >= m.right - 1 && Math.abs(res.top - m.top) < 2, below: res.top >= m.bottom - 1, share: +(m.width / (res.right - m.left)).toFixed(3), steps: r('.steps-panel').top >= Math.max(m.bottom, res.bottom) - 1 }; })()`);
    check(at + (w >= 900 ? 'model beside results' : 'model above results') + ', solution below', lay.steps && (w >= 900 ? lay.side : lay.below), JSON.stringify(lay));
    if (!drawer) check(at + 'model takes about 75%', Math.abs(lay.share - 0.75) < 0.02, lay.share);
    let bad = await labelProblems();
    check(at + 'figure labels clear', bad.length === 0, bad.join('; '));
    await shot(w + '-light');
    let low = await lowContrast();
    await setTheme(true);
    await sleep(300);
    low = low.concat((await lowContrast()).map((x) => 'dark ' + x));
    await shot(w + '-dark');
    await setTheme(false);

    await click('#btnSidebar');
    await sleep(500);
    await evaluate(`Promise.all(document.querySelector('#sidebar').getAnimations().map((a) => a.finished)).then(() => true)`);
    check(at + (drawer ? 'sidebar slides over, page behind inert' : 'sidebar beside the model'), await evaluate(`(() => { const s = document.querySelector('#sidebar').getBoundingClientRect(); return s.left === 0 && s.right <= innerWidth && getComputedStyle(document.querySelector('#scrim')).display === '${drawer ? 'block' : 'none'}' && document.querySelector('#main').inert === ${drawer}; })()`));
    await evaluate(`document.querySelector('#samples').open = true`);
    const o1 = await noOverflow();
    const small = () => evaluate(`[...document.querySelectorAll('button, input:not([type=file]), select, summary')].filter(e => e.checkVisibility({ visibilityProperty: true })).map(e => { let b = e.getBoundingClientRect(); return { t: (e.getAttribute('aria-label') || e.textContent || e.id).trim().slice(0, 20), h: Math.round(b.height - (e.closest('.seg') ? 2 * parseFloat(getComputedStyle(e, '::after').top) : 0)), w: Math.round(b.width) }; }).filter(x => x.h < 44 || x.w < 40)`);
    const tiny = await small();
    low = low.concat(await lowContrast());
    await evaluate(`document.querySelector('#samples').open = false`);
    await shot(w + '-sidebar');
    await evaluate(`document.querySelector('#in-a').value = '6'; document.querySelector('#in-b').value = '8'`);
    await click('#btnSolve');
    await sleep(1000);
    const isOpen = await evaluate(`document.body.classList.contains('sidebar-open')`);
    check(at + 'solving ' + (drawer ? 'closes the drawer and shows the result' : 'keeps the sidebar open'), isOpen === !drawer && (await cardText('c')) === 'c = 10', await cardText('c'));

    await selectSample('Có hai nghiệm');
    await evaluate(`document.querySelector('#heightsBox').open = true; document.querySelector('#stepsPanel').open = true; document.querySelector('#btnFormulas').click(); document.querySelector('#btnMore').click()`);
    await sleep(1200);
    const o2 = await noOverflow();
    check(at + 'no horizontal overflow (sidebar, two solutions, formulas)', o1 && o2);
    const tiny2 = [...tiny, ...(await small())];
    if (phone) check(at + 'touch targets ≥ 44px high, ≥ 40px wide', tiny2.length === 0, JSON.stringify(tiny2));
    low = low.concat(await lowContrast());
    check(at + 'text contrast ≥ 4.5:1 (light and dark)', low.length === 0, [...new Set(low)].join('; '));
    await evaluate(`document.querySelector('#btnMore').click(); window.scrollTo(0, 0)`);
    await sleep(500);
    check(at + '2D/3D reacts at the very edge of its 44px track', await evaluate(`(() => { const b = document.querySelector('#modeSeg .active').getBoundingClientRect(); return [b.top - 2, b.bottom + 2].every(y => document.elementFromPoint(b.left + b.width / 2, y)?.dataset.mode === '3d'); })()`));
    bad = await labelProblems();
    check(at + 'labels clear with two solutions', bad.length === 0, bad.join('; '));
    const minFont = await evaluate(`Math.min(...[...document.querySelectorAll('body *')].filter(e => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && e.getClientRects().length).map(e => parseFloat(getComputedStyle(e).fontSize)))`);
    const keyFont = await evaluate(`Math.min(...[...document.querySelectorAll('.val-num, .metrics dd, .height-val')].map(e => parseFloat(getComputedStyle(e).fontSize)))`);
    check(at + 'smallest text ≥ 12px, key numbers ≥ 18px', minFont >= 12 && keyFont >= 18, minFont + ' / ' + keyFont);
    const { cssContentSize } = await send('Page.getLayoutMetrics');
    const { data } = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: 0, width: w, height: Math.min(cssContentSize.height, 4000), scale: 1 } });
    writeFileSync(join(out, w + '-full.png'), Buffer.from(data, 'base64'));

    if (phone) {
      // iPhone Safari has no element fullscreen API: the CSS overlay fallback must cover the whole screen.
      await evaluate('Element.prototype.requestFullscreen = undefined; Element.prototype.webkitRequestFullscreen = undefined; window.scrollTo(0, 0);');
      await click('#btnFullscreen');
      await sleep(500);
      const fsRect = await evaluate(`(() => { const v = document.querySelector('#modelPanel'); const b = v.getBoundingClientRect(); return { pseudo: v.classList.contains('pseudo-fs'), w: Math.round(b.width), h: Math.round(b.height) }; })()`);
      check(at + 'fullscreen fallback (no API) covers the screen', fsRect.pseudo && fsRect.w === w && fsRect.h === hgt, JSON.stringify(fsRect));
      bad = await labelProblems();
      check(at + 'whole triangle framed in fullscreen', bad.length === 0, bad.join('; '));
      await click('#btnFullscreen');
      await sleep(200);
      check(at + 'fullscreen fallback exits', !(await evaluate(`document.querySelector('#modelPanel').classList.contains('pseudo-fs')`)));
    }
  }
}

try {
  await { solve: partSolve, view: partView, input: partInput, wide: () => partSizes([[1920, 1080], [1440, 900], [1024, 768]]), narrow: () => partSizes([[768, 1024], [390, 844], [320, 640]]) }[part]();
} catch (e) {
  check('Part "' + part + '" ran to the end', false, e.stack);
}

check('No console errors or exceptions', consoleErrors.length === 0, consoleErrors.join(' | '));
const failed = results.filter((r) => !r.pass);
writeFileSync(join(out, `report-${part}.json`), JSON.stringify({ url, results, consoleErrors }, null, 2));
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
ws.close();
proc.kill();
process.exit(failed.length ? 1 : 0);
