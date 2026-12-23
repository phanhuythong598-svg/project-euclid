import './style.css';
import { solveTriangle, SIDES, ANGLES } from './math/triangle.js';
import { explain } from './math/explain.js';
import { math } from './math/formula.js';
import { parseNumber, parseAngle, validateValue, toDMS } from './math/parse.js';
import { formatNumber, makeFormatter } from './format.js';
import { parseImportText, MAX_IMPORT_BYTES } from './importer.js';
import { createViewer } from './viewer.js';

const $ = (s) => document.querySelector(s);
const KEYS = ['a', 'b', 'c', 'A', 'B', 'C'];
const isAngle = (k) => k === k.toUpperCase();
/** Below this width the sidebar slides over the page instead of sitting beside it (same value in style.css). */
const overlayLayout = window.matchMedia('(max-width: 1099px)');
/** A variable letter in math italics. */
const varEl = (name) => Object.assign(document.createElement('i'), { className: 'var', textContent: name });

const state = {
  type: 'any',
  vertex: { right: 'C', isosceles: 'A' },
  precision: loadPref('euclid.precision', 4, (v) => Number.isInteger(v) && v >= 0 && v <= 10),
  f: null,
  result: null,
  sol: 0,
  data: null, // raw input strings + type of the last solved problem (for export)
};
state.f = makeFormatter(state.precision);

const SAMPLES = [
  { name: 'Vuông tại C', desc: 'a = 3, b = 4', type: 'right', vertex: 'C', v: { a: '3', b: '4' } },
  { name: 'Ba cạnh', desc: 'a = 3, b = 4, c = 5', v: { a: '3', b: '4', c: '5' } },
  { name: 'Hai cạnh và góc xen giữa', desc: 'b = 7, c = 5, A = 60°', v: { b: '7', c: '5', A: '60' } },
  { name: 'Một cạnh và hai góc kề', desc: 'A = 45°, B = 75°, c = 10', v: { A: '45', B: '75', c: '10' } },
  { name: 'Hai góc và một cạnh đối', desc: 'A = 40°, B = 65°, a = 8', v: { A: '40', B: '65', a: '8' } },
  { name: 'Có hai nghiệm', desc: 'a = 6, b = 10, A = 30°', v: { a: '6', b: '10', A: '30' } },
  { name: 'Vô nghiệm', desc: 'a = 4, b = 10, A = 30°', v: { a: '4', b: '10', A: '30' } },
  { name: 'Vuông tại A', desc: 'cạnh huyền a = 13, b = 5', type: 'right', vertex: 'A', v: { a: '13', b: '5' } },
  { name: 'Cân tại A', desc: 'b = 6, A = 40°', type: 'isosceles', vertex: 'A', v: { b: '6', A: '40' } },
  { name: 'Tam giác đều', desc: 'a = 5', type: 'equilateral', v: { a: '5' } },
  { name: 'Tam giác tù', desc: 'a = 11, b = 6, c = 7', v: { a: '11', b: '6', c: '7' } },
];

function loadPref(key, fallback, ok) {
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null && ok(Number(raw))) return Number(raw);
  } catch { /* storage unavailable */ }
  return fallback;
}
function savePref(key, value) {
  try {
    localStorage.setItem(key, String(value));
  } catch { /* ignore */ }
}

// ================= Viewer =================
const viewerEl = $('#viewer');
const modelPanel = $('#modelPanel');
const viewer = createViewer(viewerEl, {
  onGridStep: (step) => ($('#gridNote').textContent = `1 ô lưới = ${String(Number(step.toPrecision(6))).replace('.', ',')} đơn vị`),
  // keep the triangle clear of the toolbar at the top and of the notes at the bottom;
  // a wide and short panel (phone on its side) has room between the two toolbar groups
  insets: () => ({ top: viewerEl.clientHeight < 340 && viewerEl.clientWidth >= 560 ? 4 : $('#modelBar').offsetHeight + 4, bottom: 32 }),
});
window.__euclid = { cameraState: () => viewer?.cameraState(), arcState: () => viewer?.arcState(), screenPoints: () => viewer?.screenPoints() }; // used by automated UI tests
if (!viewer) {
  $('#viewerEmpty p').textContent = 'Trình duyệt này không hỗ trợ WebGL nên không vẽ được hình. Kết quả và cách tính vẫn hoạt động bình thường.';
  modelPanel.querySelectorAll('.model-bar button').forEach((b) => (b.disabled = true));
}

// ================= Sidebar =================
const sidebar = $('#sidebar');
const btnSidebar = $('#btnSidebar');
const sidebarOpen = () => document.body.classList.contains('sidebar-open');
/** While the sidebar covers the page, everything behind it is out of reach. */
function syncSidebar() {
  const open = sidebarOpen();
  const covering = open && overlayLayout.matches;
  sidebar.inert = !open;
  $('#main').inert = covering;
  $('#topbar').inert = covering;
  btnSidebar.setAttribute('aria-expanded', String(open));
  btnSidebar.title = open ? 'Đóng bảng nhập dữ kiện' : 'Mở bảng nhập dữ kiện';
  btnSidebar.setAttribute('aria-label', btnSidebar.title);
}
function setSidebar(open, focus = true) {
  document.body.classList.toggle('sidebar-open', open);
  syncSidebar();
  if (!focus) return;
  if (!open) btnSidebar.focus({ preventScroll: true });
  // on touch screens focusing a field would raise the keyboard over the form
  else (overlayLayout.matches ? $('#btnCloseSidebar') : inputs.a).focus({ preventScroll: true });
}
btnSidebar.addEventListener('click', () => setSidebar(!sidebarOpen()));
$('#btnCloseSidebar').addEventListener('click', () => setSidebar(false));
$('#scrim').addEventListener('click', () => setSidebar(false));
$('#btnEmptyInput').addEventListener('click', () => setSidebar(true));
sidebar.addEventListener('keydown', (e) => e.key === 'Escape' && setSidebar(false));
overlayLayout.addEventListener('change', syncSidebar);

// ================= Type selector =================
const TYPE_HINT = {
  any: 'Nhập 3 dữ kiện, trong đó có ít nhất một cạnh.',
  equilateral: 'Ba cạnh bằng nhau, ba góc bằng 60°. Chỉ cần nhập 1 cạnh.',
};
const inputs = Object.fromEntries(KEYS.map((k) => [k, $(`#in-${k}`)]));

function setActive(container, attr, value) {
  container.querySelectorAll('button').forEach((b) => {
    const on = b.dataset[attr] === value;
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', String(on));
  });
}
function setType(type, vertex) {
  state.type = type;
  if (vertex && state.vertex[type]) state.vertex[type] = vertex;
  setActive($('#typeSeg'), 'type', type);
  const needsVertex = type === 'right' || type === 'isosceles';
  $('#vertexWrap').hidden = !needsVertex;
  $('#typeHint').hidden = needsVertex;
  if (needsVertex) {
    const word = type === 'right' ? 'Vuông' : 'Cân';
    const sel = $('#vertexSel');
    [...sel.options].forEach((o) => (o.textContent = `${word} tại ${o.value}`));
    sel.value = state.vertex[type];
  } else {
    $('#typeHint').textContent = TYPE_HINT[type];
  }
  applyFixedAngles();
}
/** Angles fixed by the chosen type are shown read-only; the user's own values are restored afterwards. */
function applyFixedAngles() {
  const fixed = {};
  if (state.type === 'right') fixed[state.vertex.right] = '90°';
  if (state.type === 'equilateral') Object.assign(fixed, { A: '60°', B: '60°', C: '60°' });
  for (const k of ANGLES) {
    const el = inputs[k];
    if (fixed[k]) {
      if (!el.readOnly) el.dataset.user = el.value;
      el.readOnly = true;
      el.value = fixed[k];
      el.title = 'Cố định theo loại tam giác đã chọn';
      el.parentElement.classList.remove('invalid');
    } else if (el.readOnly) {
      el.readOnly = false;
      el.value = el.dataset.user || '';
      delete el.dataset.user;
      el.removeAttribute('title');
    }
  }
}
$('#typeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setType(b.dataset.type);
});
$('#vertexSel').addEventListener('change', (e) => setType(state.type, e.target.value));

// ================= Form =================
function showFormError(msg) {
  const el = $('#formError');
  el.hidden = !msg;
  el.textContent = msg || '';
}
function clearInvalid() {
  KEYS.forEach((k) => inputs[k].parentElement.classList.remove('invalid'));
}
KEYS.forEach((k) => inputs[k].addEventListener('input', () => inputs[k].parentElement.classList.remove('invalid')));

function readInputs() {
  clearInvalid();
  const values = {};
  const raw = {};
  const errors = [];
  for (const k of KEYS) {
    if (inputs[k].readOnly) continue; // fixed by the triangle type: the solver applies the constraint
    const r = isAngle(k) ? parseAngle(inputs[k].value) : parseNumber(inputs[k].value);
    if (r.empty) continue;
    const msg = r.error || validateValue(r.value, isAngle(k) ? 'angle' : 'side');
    if (msg) {
      errors.push(`${isAngle(k) ? 'Góc' : 'Cạnh'} ${k}: ${msg}`);
      inputs[k].parentElement.classList.add('invalid');
    } else {
      values[k] = r.value;
      raw[k] = inputs[k].value.trim();
    }
  }
  return { values, raw, errors };
}

function solve({ scroll = true } = {}) {
  const { values, raw, errors } = readInputs();
  if (errors.length) {
    showFormError(errors.join(' '));
    showNoResult();
    return;
  }
  const vertex = state.vertex[state.type] || 'A';
  const result = solveTriangle({ ...values, type: state.type, vertex });
  if (!result.ok) {
    showFormError(result.error.message);
    showNoResult();
    return;
  }
  showFormError('');
  state.result = result;
  state.sol = 0;
  state.data = { raw, type: state.type, vertex };
  render(true);
  if (scroll && overlayLayout.matches && sidebarOpen()) {
    setSidebar(false);
    window.scrollTo({ top: 0 });
  }
}
$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  solve();
});

function fillInputs(values, type, vertex) {
  setType('any'); // release fixed fields first
  KEYS.forEach((k) => (inputs[k].value = values[k] ?? ''));
  clearInvalid();
  setType(type || 'any', vertex);
}
$('#btnReset').addEventListener('click', () => {
  fillInputs({}, 'any');
  showFormError('');
  showNoResult();
  viewer?.resetView();
  inputs.a.focus({ preventScroll: true });
});

function showNoResult() {
  state.result = null;
  $('#resultsBody').hidden = true;
  $('#resultsEmpty').hidden = false;
  $('#resultsEmpty').textContent = 'Số đo các cạnh, các góc, diện tích và chu vi sẽ hiện ở đây.';
  $('#resKind').textContent = 'Giải tam giác';
  $('#resBasis').textContent = 'Nhập ba dữ kiện, trong đó có ít nhất một cạnh.';
  $('#viewerEmpty').hidden = false;
  $('#btnEmptyInput').hidden = false;
  $('#gridNote').textContent = '';
  $('#solSeg').hidden = true;
  $('#stepsSol').textContent = '';
  $('#stepsBody').replaceChildren();
  $('#stepsPanel').hidden = true;
  ['#btnCopy', '#btnExport', '#btnCopySteps'].forEach((s) => ($(s).disabled = true));
  viewer?.clear();
}

// ================= Samples =================
const sampleList = $('#sampleList');
SAMPLES.forEach((s, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sample';
  b.dataset.sample = String(i);
  const name = Object.assign(document.createElement('span'), { className: 'sample-name', textContent: s.name });
  const desc = Object.assign(document.createElement('span'), { className: 'sample-desc', textContent: s.desc });
  b.append(name, desc);
  sampleList.appendChild(b);
});
sampleList.addEventListener('click', (e) => {
  const b = e.target.closest('.sample');
  if (b) loadSample(Number(b.dataset.sample));
});
function loadSample(i, scroll = true) {
  const s = SAMPLES[i];
  fillInputs(s.v, s.type, s.vertex);
  solve({ scroll });
}

// ================= Settings & theme =================
/** Button + popover pair: closes on Escape and on a press outside. */
function popover(btn, pop) {
  const set = (open) => {
    pop.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) pop.querySelector('button:not(:disabled)').focus({ preventScroll: true });
  };
  btn.addEventListener('click', () => set(pop.hidden));
  document.addEventListener('pointerdown', (e) => {
    if (!pop.hidden && !pop.contains(e.target) && !btn.contains(e.target)) set(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || pop.hidden) return;
    set(false);
    btn.focus();
  });
}
popover($('#btnSettings'), $('#settingsPop'));
popover($('#btnMore'), $('#morePop'));

function setPrecision(p) {
  state.precision = Math.max(0, Math.min(10, p));
  state.f = makeFormatter(state.precision);
  $('#precOut').textContent = state.precision;
  $('#precDown').disabled = state.precision === 0;
  $('#precUp').disabled = state.precision === 10;
  savePref('euclid.precision', state.precision);
  if (state.result) render(false);
}
$('#precDown').addEventListener('click', () => setPrecision(state.precision - 1));
$('#precUp').addEventListener('click', () => setPrecision(state.precision + 1));

function setTheme(dark, save = true) {
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  $('#btnTheme').setAttribute('aria-checked', String(dark));
  document.querySelector('meta[name="theme-color"]').content = getComputedStyle(document.documentElement).getPropertyValue('--bar-bg').trim();
  viewer?.updateColors();
  if (save) savePref('euclid.theme', dark ? 'dark' : 'light');
}
$('#btnTheme').addEventListener('click', () => setTheme(document.documentElement.dataset.theme !== 'dark'));

// ================= Results =================
const fmtParts = (x) => formatNumber(x, state.precision);

function render(geometryChanged) {
  const r = state.result;
  const sol = r.solutions[state.sol];
  const f = state.f;
  $('#resultsEmpty').hidden = true;
  $('#resultsBody').hidden = false;
  $('#viewerEmpty').hidden = !!viewer; // without WebGL the explanation stays
  $('#btnEmptyInput').hidden = true;
  $('#stepsPanel').hidden = false;
  ['#btnCopy', '#btnExport', '#btnCopySteps'].forEach((s) => ($(s).disabled = false));

  // solution switcher
  const seg = $('#solSeg');
  seg.hidden = r.solutions.length < 2;
  seg.innerHTML = '';
  if (r.solutions.length > 1) {
    r.solutions.forEach((_, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = `Nghiệm ${i + 1}`;
      b.dataset.sol = String(i);
      b.setAttribute('role', 'radio');
      seg.appendChild(b);
    });
    setActive(seg, 'sol', String(state.sol));
  }

  // notices
  const notes = [];
  notes.push(...r.warnings, ...sol.warnings);
  const nEl = $('#resNotice');
  nEl.hidden = !notes.length;
  nEl.replaceChildren(...notes.map((n) => Object.assign(document.createElement('p'), { textContent: n })));

  // values
  const known = (k) => !!k && (k.source === 'given' || k.source === 'constraint');
  $('#resSides').replaceChildren(...SIDES.map((k, i) => valRow(k, sol.sides[i], known(r.given.sides[i]), '')));
  $('#resAngles').replaceChildren(...ANGLES.map((k, i) => valRow(k, sol.angles[i], known(r.given.angles[i]), '°', toDMS(sol.angles[i]))));
  setMetric($('#resArea'), sol.area);
  setMetric($('#resPerim'), sol.perimeter);
  $('#resHeights').replaceChildren(
    ...SIDES.map((k, i) => {
      const p = fmtParts(sol.heights[i]);
      const d = document.createElement('span');
      d.className = 'height-val';
      d.innerHTML = `<i>h</i><sub><i>${k}</i></sub><span></span>`; // k is one of a, b, c
      d.lastChild.textContent = ` ${p.approx ? '≈' : '='} ${p.text}`;
      return d;
    }),
  );
  const [, kind, detail] = sol.classification.label.match(/^(.*?)(?: \((.*)\))?$/);
  $('#resKind').replaceChildren(...titleParts(kind));
  const givens = [
    ...SIDES.map((k, i) => [k, r.given.sides[i], '']),
    ...ANGLES.map((k, i) => [k, r.given.angles[i], '°']),
  ].filter(([, g]) => known(g));
  $('#resBasis').replaceChildren(
    detail ? `Tam giác ${detail}, tính từ ` : 'Tính từ ',
    ...givens.flatMap(([k, g, unit], i) => [i ? ', ' : '', varEl(k), ` ${f.rel(g.value)} ${f(g.value)}${unit}`]),
    r.solutions.length > 1 ? '. Có hai tam giác thỏa mãn.' : '.',
  );
  const { pass } = sol.verification;
  $('#resVerify').classList.toggle('bad', !pass);
  $('#resVerify span').textContent = pass ? 'Đã kiểm tra lại, kết quả khớp.' : 'Kiểm tra lại không đạt, không nên dùng kết quả này.';

  if (viewer) {
    const data = { sides: sol.sides, angles: sol.angles, heights: sol.heights };
    if (geometryChanged) viewer.setTriangle(data, fmtParts);
    else viewer.updateLabels(fmtParts);
  }
  renderSteps();
}

/** One line of the results table: letter · note · value (aligned right). */
function valRow(name, x, isKnown, unit, sub) {
  const p = fmtParts(x);
  const row = document.createElement('div');
  row.className = 'val';
  row.dataset.key = name;
  const main = document.createElement('span');
  main.className = 'val-main';
  const num = Object.assign(document.createElement('span'), { className: 'val-num' });
  num.append(Object.assign(document.createElement('span'), { className: p.approx ? 'rel' : 'sr-only', textContent: ` ${p.approx ? '≈' : '='} ` }), `${p.text}${unit}`);
  main.append(varEl(name), num);
  row.append(main);
  // one note per row: a given value, or degrees–minutes–seconds of a computed angle
  if (isKnown) row.append(Object.assign(document.createElement('span'), { className: 'origin', textContent: 'Đã cho' }));
  else if (sub) row.append(Object.assign(document.createElement('span'), { className: 'val-sub', textContent: sub }));
  if (sub) row.title = `${name} = ${sub}`;
  return row;
}
function setMetric(el, x) {
  const p = fmtParts(x);
  el.innerHTML = p.approx ? '<span class="rel">≈</span>' : '';
  el.append(p.text);
}
$('#solSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !state.result) return;
  const i = Number(b.dataset.sol);
  if (i === state.sol) return;
  state.sol = i;
  render(true);
});

// ================= Steps =================
/** Formula node → element. */
function mathEl(node, className) {
  const d = document.createElement('div');
  d.className = className;
  d.innerHTML = math(node); // markup built from escaped text by formula.js
  d.setAttribute('aria-label', node.t.trim());
  return d;
}
const para = (className, textContent) => Object.assign(document.createElement('p'), { className, textContent });

function renderSteps() {
  const r = state.result;
  $('#stepsSol').textContent = r.solutions.length > 1 ? `Nghiệm ${state.sol + 1}` : '';
  const steps = explain(r, state.sol, state.f);
  $('#stepsCount').textContent = `${steps.length} bước`;
  // one row per step: what is done and why · its result · (on demand) the full formulas
  $('#stepsBody').replaceChildren(
    ...steps.map((st) => {
      const li = document.createElement('li');
      li.className = 'step';
      const say = document.createElement('div');
      say.className = 'step-say';
      const h = Object.assign(document.createElement('h3'), { className: 'step-title' });
      h.append(...titleParts(st.title));
      say.append(h);
      if (st.note) say.append(para('step-note', st.note));
      const brief = st.brief || [];
      brief.forEach((t) => say.append(para('step-note', t)));
      li.append(say);
      if (st.result) li.append(mathEl(st.result, 'step-result'));
      const formulas = st.math.filter((m) => m !== st.result);
      const details = st.text.filter((t) => !brief.includes(t));
      if (formulas.length || details.length) {
        const box = document.createElement('div');
        box.className = 'step-formulas';
        box.append(...formulas.map((m) => mathEl(m, 'step-math')), ...details.map((t) => para('step-text', t)));
        li.append(box);
      }
      return li;
    }),
  );
}
// the solution opens below the fold: bring it up to the top bar
$('#stepsPanel').addEventListener('toggle', (e) => {
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (e.target.open) e.target.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
});
$('#btnFormulas').addEventListener('click', (e) => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  e.currentTarget.setAttribute('aria-pressed', String(on));
  e.currentTarget.textContent = on ? 'Ẩn công thức chi tiết' : 'Hiện công thức chi tiết';
  $('#stepsBody').classList.toggle('with-formulas', on);
});

/** Text with the variable letters (a, B, …) set in math italics. */
function titleParts(title) {
  // no lookbehind here: Safari before 16.4 rejects the whole script
  return title.split(/(\s+)/).map((word) => (/^[a-cA-C]$/.test(word) ? varEl(word) : document.createTextNode(word)));
}

// ================= Copy / export / import =================
function dataLine() {
  const d = state.data;
  const parts = KEYS.filter((k) => d.raw[k] != null).map((k) => `${k} = ${d.raw[k]}`);
  if (d.type !== 'any') {
    const word = { right: 'vuông', isosceles: 'cân', equilateral: 'đều' }[d.type];
    parts.push(`loại = ${word}${d.type === 'equilateral' ? '' : ` tại ${d.vertex}`}`);
  }
  return `Dữ kiện: ${parts.join('; ')}`;
}
function resultText() {
  const r = state.result;
  const f = state.f;
  const eq = (x) => `${f.rel(x)} ${f(x)}`;
  const out = ['EUCLID — Kết quả giải tam giác', dataLine(), `Trường hợp: ${r.caseName}`];
  r.solutions.forEach((sol, n) => {
    out.push('');
    if (r.solutions.length > 1) out.push(`— Nghiệm ${n + 1} —`);
    out.push(`Phân loại: ${sol.classification.label}`);
    out.push(`Cạnh: ${SIDES.map((k, i) => `${k} ${eq(sol.sides[i])}`).join('; ')}`);
    out.push(`Góc: ${ANGLES.map((k, i) => `${k} ${eq(sol.angles[i])}° (${toDMS(sol.angles[i])})`).join('; ')}`);
    out.push(`Diện tích S ${eq(sol.area)}`);
    out.push(`Chu vi P ${eq(sol.perimeter)}`);
    out.push(`Đường cao: ${SIDES.map((k, i) => `h${k} ${eq(sol.heights[i])}`).join('; ')}`);
    out.push(`Kiểm tra độc lập: ${sol.verification.pass ? 'đạt' : 'KHÔNG đạt'} (sai số tương đối lớn nhất ${sol.verification.maxError.toExponential(1).replace('.', ',')})`);
  });
  return out.join('\n');
}
function stepsText(index) {
  const r = state.result;
  const head = r.solutions.length > 1 ? `CÁCH TÍNH KẾT QUẢ — NGHIỆM ${index + 1}` : 'CÁCH TÍNH KẾT QUẢ';
  const body = explain(r, index, state.f).map((st, i) => [`${i + 1}. ${st.title}`, ...st.lines.map((l) => `   ${l}`)].join('\n'));
  return [head, ...body].join('\n\n');
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;top:-1000px;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch { /* ignore */ }
    ta.remove();
    return ok;
  }
}
const copyFail = 'Không sao chép được — trình duyệt chặn quyền truy cập bộ nhớ tạm.';
$('#btnCopy').addEventListener('click', async () => {
  if (!state.result) return;
  toast((await copyText(resultText())) ? 'Đã sao chép kết quả.' : copyFail);
});
$('#btnCopySteps').addEventListener('click', async () => {
  if (!state.result) return;
  toast((await copyText(stepsText(state.sol))) ? 'Đã sao chép cách tính.' : copyFail);
});
$('#btnExport').addEventListener('click', () => {
  if (!state.result) return;
  const text = [resultText(), ...state.result.solutions.map((_, i) => stepsText(i))].join('\n\n\n') + '\n';
  const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/plain;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: 'euclid-ket-qua.txt' });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast('Đã xuất tệp euclid-ket-qua.txt.');
});
$('#btnImport').addEventListener('click', () => $('#fileImport').click());
$('#fileImport').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (file.size > MAX_IMPORT_BYTES) {
    toast('Tệp quá lớn (tối đa 64 KB).');
    return;
  }
  const parsed = parseImportText(await file.text());
  if (!parsed.ok) {
    showFormError(parsed.error);
    return;
  }
  fillInputs(parsed.values, parsed.type, parsed.vertex);
  solve();
  toast(`Đã nhập dữ kiện từ ${file.name}.`);
});

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}

// ================= Viewer controls =================
const showHint = (mode) => ($('#viewerHint').textContent = mode === '2d' ? 'Kéo để di chuyển, cuộn hoặc chụm để phóng to' : 'Kéo để xoay, cuộn hoặc chụm để phóng to');
if (viewer) showHint('3d');
$('#modeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !viewer) return;
  viewer.setMode(b.dataset.mode);
  setActive($('#modeSeg'), 'mode', b.dataset.mode);
  showHint(b.dataset.mode);
});
$('#btnZoomIn').addEventListener('click', () => viewer?.zoom(1.25));
$('#btnZoomOut').addEventListener('click', () => viewer?.zoom(0.8));
$('#btnFit').addEventListener('click', () => viewer?.fitView());
$('#btnResetView').addEventListener('click', () => viewer?.resetView());

function toggleChip(btn, fn) {
  const on = btn.getAttribute('aria-pressed') !== 'true';
  btn.setAttribute('aria-pressed', String(on));
  fn(on);
}
$('#btnAngles').addEventListener('click', (e) => toggleChip(e.currentTarget, (v) => viewer?.setShowAngles(v)));
$('#btnSides').addEventListener('click', (e) => toggleChip(e.currentTarget, (v) => viewer?.setShowSides(v)));
$('#btnHeights').addEventListener('click', (e) => toggleChip(e.currentTarget, (v) => viewer?.setShowHeights(v)));
$('#btnGrid').addEventListener('click', (e) => toggleChip(e.currentTarget, (v) => viewer?.setShowGrid(v)));

// Fullscreen of the whole model panel (toolbars included): native API where available; CSS overlay fallback (iPhone).
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
function syncFs() {
  const on = fsElement() === modelPanel || modelPanel.classList.contains('pseudo-fs');
  modelPanel.classList.toggle('is-fs', on);
  document.body.style.overflow = modelPanel.classList.contains('pseudo-fs') ? 'hidden' : '';
  const b = $('#btnFullscreen');
  b.title = on ? 'Thoát toàn màn hình' : 'Toàn màn hình';
  b.setAttribute('aria-label', b.title);
  requestAnimationFrame(() => viewer?.resize());
}
$('#btnFullscreen').addEventListener('click', async () => {
  if (fsElement()) {
    await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  } else if (modelPanel.classList.contains('pseudo-fs')) {
    modelPanel.classList.remove('pseudo-fs');
  } else {
    const req = modelPanel.requestFullscreen || modelPanel.webkitRequestFullscreen;
    let ok = false;
    if (req) {
      try {
        await req.call(modelPanel);
        ok = true;
      } catch { /* fall back */ }
    }
    if (!ok) modelPanel.classList.add('pseudo-fs');
  }
  syncFs();
});
document.addEventListener('fullscreenchange', syncFs);
document.addEventListener('webkitfullscreenchange', syncFs);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modelPanel.classList.contains('pseudo-fs')) {
    modelPanel.classList.remove('pseudo-fs');
    syncFs();
  }
});
viewerEl.addEventListener('pointerdown', () => ($('#viewerHint').style.opacity = '0'), { once: true });

// ================= Init =================
setTheme(document.documentElement.dataset.theme === 'dark', false);
setType('any');
setPrecision(state.precision);
showNoResult();
loadSample(0, false);
