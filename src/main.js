import './style.css';
import { solveTriangle, SIDES, ANGLES } from './math/triangle.js';
import { explain } from './math/explain.js';
import { parseNumber, parseAngle, validateValue, toDMS } from './math/parse.js';
import { createViewer } from './viewer.js';

const $ = (s) => document.querySelector(s);
const KEYS = ['a', 'b', 'c', 'A', 'B', 'C'];
const isAngle = (k) => k === k.toUpperCase();

const state = {
  type: 'any',
  vertex: { right: 'C', isosceles: 'A' },
  precision: loadPrecision(),
  result: null,
  sol: 0,
};

const SAMPLES = [
  { name: 'Vuông 3 – 4 – 5', desc: 'a=3, b=4, c=5', v: { a: '3', b: '4', c: '5' } },
  { name: 'SAS', desc: 'b=7, c=5, A=60°', v: { b: '7', c: '5', A: '60' } },
  { name: 'ASA', desc: 'A=45°, B=75°, c=10', v: { A: '45', B: '75', c: '10' } },
  { name: 'AAS', desc: 'A=40°, B=65°, a=8', v: { A: '40', B: '65', a: '8' } },
  { name: 'SSA · hai nghiệm', desc: 'a=6, b=10, A=30°', v: { a: '6', b: '10', A: '30' } },
  { name: 'SSA · vô nghiệm', desc: 'a=4, b=10, A=30°', v: { a: '4', b: '10', A: '30' } },
  { name: 'Vuông tại C', desc: 'a=5, b=12', type: 'right', vertex: 'C', v: { a: '5', b: '12' } },
  { name: 'Cân tại A', desc: 'b=6, A=40°', type: 'isosceles', vertex: 'A', v: { b: '6', A: '40' } },
  { name: 'Tam giác đều', desc: 'a=5', type: 'equilateral', v: { a: '5' } },
  { name: 'Tam giác tù', desc: "a=11, b=6, c=7", v: { a: '11', b: '6', c: '7' } },
];

// ---------- Formatting ----------
function fmt(x) {
  if (!Number.isFinite(x)) return '—';
  const p = state.precision;
  let s;
  if (x !== 0 && (Math.abs(x) < 0.5 * 10 ** -p || Math.abs(x) >= 1e15)) s = x.toExponential(Math.max(p, 2));
  else s = x.toFixed(p);
  s = s.replace('.', ',');
  return /^-0(,0*)?$/.test(s) ? s.slice(1) : s;
}

function loadPrecision() {
  try {
    const v = Number(localStorage.getItem('euclid.precision'));
    if (Number.isInteger(v) && v >= 0 && v <= 10 && localStorage.getItem('euclid.precision') !== null) return v;
  } catch { /* storage unavailable */ }
  return 4;
}

// ---------- Viewer ----------
const viewerEl = $('#viewer');
const viewer = createViewer(viewerEl, {
  onGridStep: (step) => ($('#gridNote').textContent = `1 ô lưới = ${trimNum(step)} đơn vị`),
});
function trimNum(x) {
  return String(Number(x.toPrecision(6))).replace('.', ',');
}
window.__euclid = { cameraState: () => viewer?.cameraState() }; // used by automated UI tests
if (!viewer) {
  $('#viewerEmpty p').textContent = 'Trình duyệt này không hỗ trợ WebGL nên không thể hiển thị mô hình 3D. Kết quả tính toán vẫn hoạt động bình thường.';
  viewerEl.querySelectorAll('.tb button').forEach((b) => (b.disabled = true));
}

// ---------- Type selector ----------
const TYPE_HINT = {
  any: 'Không giả định thêm điều gì ngoài dữ kiện bạn nhập.',
  right: 'Góc tại đỉnh đã chọn bằng 90°. Nhập thêm 2 dữ kiện, có ít nhất 1 cạnh.',
  isosceles: 'Hai cạnh kề đỉnh đã chọn bằng nhau. Nhập thêm 2 dữ kiện, có ít nhất 1 cạnh.',
  equilateral: 'Ba cạnh bằng nhau, ba góc bằng 60°. Chỉ cần nhập 1 cạnh.',
};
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
  $('#vertexRow').hidden = !needsVertex;
  if (needsVertex) {
    $('#vertexLabel').textContent = type === 'right' ? 'Vuông tại đỉnh' : 'Cân tại đỉnh';
    setActive($('#vertexSeg'), 'vertex', state.vertex[type]);
  }
  $('#typeHint').textContent = TYPE_HINT[type];
}
$('#typeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setType(b.dataset.type);
});
$('#vertexSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (b) setType(state.type, b.dataset.vertex);
});

// ---------- Form ----------
const inputs = Object.fromEntries(KEYS.map((k) => [k, $(`#in-${k}`)]));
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
  const errors = [];
  for (const k of KEYS) {
    const r = isAngle(k) ? parseAngle(inputs[k].value) : parseNumber(inputs[k].value);
    if (r.empty) continue;
    const msg = r.error || validateValue(r.value, isAngle(k) ? 'angle' : 'side');
    if (msg) {
      errors.push(`${isAngle(k) ? 'Góc' : 'Cạnh'} ${k}: ${msg}`);
      inputs[k].parentElement.classList.add('invalid');
    } else values[k] = r.value;
  }
  return { values, errors };
}

function solve({ scroll = true } = {}) {
  const { values, errors } = readInputs();
  if (errors.length) {
    showFormError(errors.join(' '));
    showNoResult();
    return;
  }
  const input = { ...values, type: state.type, vertex: state.vertex[state.type] || 'A' };
  const result = solveTriangle(input);
  if (!result.ok) {
    showFormError(result.error.message);
    showNoResult();
    return;
  }
  showFormError('');
  state.result = result;
  state.sol = 0;
  render(true);
  if (scroll && window.matchMedia('(max-width: 900px)').matches) {
    viewerEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
}

$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  solve();
});

$('#btnReset').addEventListener('click', () => {
  KEYS.forEach((k) => (inputs[k].value = ''));
  clearInvalid();
  showFormError('');
  setType('any');
  showNoResult();
  viewer?.resetView();
  inputs.a.focus({ preventScroll: true });
});

function showNoResult() {
  state.result = null;
  $('#resultsBody').hidden = true;
  $('#resultsEmpty').hidden = false;
  $('#resultsEmpty').textContent = 'Chưa có kết quả.';
  $('#viewerEmpty').hidden = false;
  $('#gridNote').textContent = '';
  viewer?.clear();
}

// ---------- Samples ----------
const samplesEl = $('#samples');
SAMPLES.forEach((s, i) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'sample';
  b.innerHTML = `<b></b><span></span>`;
  b.querySelector('b').textContent = s.name;
  b.querySelector('span').textContent = s.desc;
  b.addEventListener('click', () => loadSample(i));
  samplesEl.appendChild(b);
});
function loadSample(i, scroll = true) {
  const s = SAMPLES[i];
  KEYS.forEach((k) => (inputs[k].value = s.v[k] ?? ''));
  setType(s.type || 'any', s.vertex);
  solve({ scroll });
}

// ---------- Precision ----------
function setPrecision(p) {
  state.precision = Math.max(0, Math.min(10, p));
  $('#precOut').textContent = state.precision;
  $('#precDown').disabled = state.precision === 0;
  $('#precUp').disabled = state.precision === 10;
  try {
    localStorage.setItem('euclid.precision', String(state.precision));
  } catch { /* ignore */ }
  if (state.result) render(false);
}
$('#precDown').addEventListener('click', () => setPrecision(state.precision - 1));
$('#precUp').addEventListener('click', () => setPrecision(state.precision + 1));

// ---------- Results ----------
function render(geometryChanged) {
  const r = state.result;
  const sol = r.solutions[state.sol];
  $('#resultsEmpty').hidden = true;
  $('#resultsBody').hidden = false;
  $('#viewerEmpty').hidden = true;

  $('#resCase').textContent = `Trường hợp ${r.caseName}`;
  $('#resKind').textContent = sol.classification.label;

  // solution switcher
  const seg = $('#solSeg');
  seg.hidden = r.solutions.length < 2;
  if (r.solutions.length > 1) {
    seg.innerHTML = '';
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
  if (r.solutions.length > 1) {
    notes.push({ info: true, text: `Bài toán có HAI nghiệm (trường hợp SSA không xác định duy nhất). Đang xem nghiệm ${state.sol + 1}.` });
  }
  [...r.warnings, ...sol.warnings].forEach((w) => notes.push({ text: w }));
  const nEl = $('#resNotice');
  nEl.hidden = !notes.length;
  nEl.className = 'notice' + (notes.length && notes.every((n) => n.info) ? ' info' : '');
  nEl.innerHTML = '';
  notes.forEach((n) => {
    const p = document.createElement('p');
    p.textContent = n.text;
    nEl.appendChild(p);
  });

  const given = r.given;
  const isGiven = (list, i) => list[i] && list[i].source === 'given';
  fillDl($('#resSides'), SIDES.map((k, i) => [k, fmt(sol.sides[i]), isGiven(given.sides, i)]));
  fillDl($('#resAngles'), ANGLES.map((k, i) => [k, `${fmt(sol.angles[i])}°`, isGiven(given.angles, i), toDMS(sol.angles[i])]));
  fillDl($('#resHeights'), SIDES.map((k, i) => [`h${k}`, fmt(sol.heights[i])]));
  fillDl($('#resMetrics'), [['S', fmt(sol.area)], ['P', fmt(sol.perimeter)]]);

  const v = sol.verification;
  $('#resVerify').innerHTML = '';
  const badge = document.createElement('span');
  badge.className = `badge ${v.pass ? 'ok' : 'bad'}`;
  badge.textContent = v.pass ? '✓ Kiểm tra độc lập: đạt' : '✗ Kiểm tra độc lập: KHÔNG đạt';
  const detail = document.createElement('span');
  detail.textContent = `Sai số tương đối lớn nhất ${v.maxError.toExponential(1).replace(".", ",")} · • = dữ kiện đã nhập`;
  $('#resVerify').append(badge, detail);

  if (viewer) {
    const data = { sides: sol.sides, angles: sol.angles, heights: sol.heights };
    if (geometryChanged) viewer.setTriangle(data, fmt);
    else viewer.updateLabels(fmt);
  }
  if ($('#stepsDialog').open) renderSteps();
}

function fillDl(dl, rows) {
  dl.innerHTML = '';
  for (const [k, val, given, sub] of rows) {
    const dt = document.createElement('dt');
    if (/^h[abc]$/.test(k)) dt.innerHTML = `h<sub>${k[1]}</sub>`;
    else dt.textContent = k;
    const dd = document.createElement('dd');
    dd.textContent = val;
    if (given) {
      dd.classList.add('given');
      dd.title = 'Dữ kiện đã nhập';
    }
    if (sub) {
      const s = document.createElement('small');
      s.textContent = sub;
      dd.appendChild(s);
    }
    dl.append(dt, dd);
  }
}

$('#solSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !state.result) return;
  const i = Number(b.dataset.sol);
  if (i === state.sol) return;
  state.sol = i;
  render(true);
});

// ---------- Steps dialog ----------
const dialog = $('#stepsDialog');
function renderSteps() {
  const body = $('#stepsBody');
  body.innerHTML = '';
  if (!state.result) return;
  const steps = explain(state.result, state.sol, fmt);
  const title = $('#stepsTitle');
  title.textContent = state.result.solutions.length > 1 ? `Lời giải từng bước — Nghiệm ${state.sol + 1}` : 'Lời giải từng bước';
  steps.forEach((st, i) => {
    const sec = document.createElement('section');
    sec.className = 'step';
    const h = document.createElement('h3');
    h.innerHTML = `<span class="n">${i + 1}</span><span></span>`;
    h.lastChild.textContent = st.title;
    sec.appendChild(h);
    st.lines.forEach((line) => {
      const p = document.createElement('p');
      p.textContent = line;
      sec.appendChild(p);
    });
    body.appendChild(sec);
  });
}
$('#btnSteps').addEventListener('click', () => {
  renderSteps();
  if (typeof dialog.showModal === 'function') dialog.showModal();
  else dialog.setAttribute('open', '');
});
$('#btnCloseSteps').addEventListener('click', () => (dialog.close ? dialog.close() : dialog.removeAttribute('open')));
dialog.addEventListener('click', (e) => {
  if (e.target === dialog) dialog.close();
});

// ---------- Copy ----------
function resultText() {
  const r = state.result;
  const out = ['EUCLID — Kết quả giải tam giác', `Trường hợp: ${r.caseName}`];
  r.solutions.forEach((sol, n) => {
    out.push('');
    if (r.solutions.length > 1) out.push(`— Nghiệm ${n + 1} —`);
    out.push(`Phân loại: ${sol.classification.label}`);
    out.push(`Cạnh: a = ${fmt(sol.sides[0])}; b = ${fmt(sol.sides[1])}; c = ${fmt(sol.sides[2])}`);
    out.push(`Góc: ${ANGLES.map((k, i) => `${k} = ${fmt(sol.angles[i])}° (${toDMS(sol.angles[i])})`).join('; ')}`);
    out.push(`Diện tích S = ${fmt(sol.area)}`);
    out.push(`Chu vi P = ${fmt(sol.perimeter)}`);
    out.push(`Đường cao: ha = ${fmt(sol.heights[0])}; hb = ${fmt(sol.heights[1])}; hc = ${fmt(sol.heights[2])}`);
    out.push(`Kiểm tra độc lập: ${sol.verification.pass ? 'đạt' : 'KHÔNG đạt'} (sai số tương đối lớn nhất ${sol.verification.maxError.toExponential(1).replace(".", ",")})`);
  });
  return out.join('\n');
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
$('#btnCopy').addEventListener('click', async () => {
  if (!state.result) return;
  const ok = await copyText(resultText());
  toast(ok ? 'Đã sao chép kết quả.' : 'Không sao chép được — trình duyệt chặn quyền truy cập bộ nhớ tạm.');
});

let toastTimer = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- Viewer controls ----------
$('#modeSeg').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b || !viewer) return;
  viewer.setMode(b.dataset.mode);
  setActive($('#modeSeg'), 'mode', b.dataset.mode);
  $('#viewerHint').textContent = b.dataset.mode === '2d'
    ? 'Kéo để di chuyển · Cuộn/chụm để phóng to'
    : 'Kéo để xoay · Cuộn/chụm để phóng to · Chuột phải/hai ngón để di chuyển';
});
$('#btnZoomIn').addEventListener('click', () => viewer?.zoom(1.25));
$('#btnZoomOut').addEventListener('click', () => viewer?.zoom(0.8));
$('#btnResetView').addEventListener('click', () => viewer?.resetView());

function toggleChip(btn, fn) {
  const on = !btn.classList.contains('on');
  btn.classList.toggle('on', on);
  btn.setAttribute('aria-pressed', String(on));
  fn(on);
}
$('#btnHeights').addEventListener('click', (e) => toggleChip(e.currentTarget, (v) => viewer?.setShowHeights(v)));
$('#btnGrid').addEventListener('click', (e) => toggleChip(e.currentTarget, (v) => viewer?.setShowGrid(v)));

// Fullscreen: native API where available (desktop, Android, iPad); CSS overlay fallback (iPhone).
const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
function syncFs() {
  const on = fsElement() === viewerEl || viewerEl.classList.contains('pseudo-fs');
  viewerEl.classList.toggle('is-fs', on);
  document.body.style.overflow = viewerEl.classList.contains('pseudo-fs') ? 'hidden' : '';
  const b = $('#btnFullscreen');
  b.title = on ? 'Thoát toàn màn hình' : 'Toàn màn hình';
  b.setAttribute('aria-label', b.title);
  viewer?.resize();
}
$('#btnFullscreen').addEventListener('click', async () => {
  if (fsElement()) {
    await (document.exitFullscreen || document.webkitExitFullscreen).call(document);
  } else if (viewerEl.classList.contains('pseudo-fs')) {
    viewerEl.classList.remove('pseudo-fs');
  } else {
    const req = viewerEl.requestFullscreen || viewerEl.webkitRequestFullscreen;
    let ok = false;
    if (req) {
      try {
        await req.call(viewerEl);
        ok = true;
      } catch { /* fall back */ }
    }
    if (!ok) viewerEl.classList.add('pseudo-fs');
  }
  syncFs();
});
document.addEventListener('fullscreenchange', syncFs);
document.addEventListener('webkitfullscreenchange', syncFs);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && viewerEl.classList.contains('pseudo-fs')) {
    viewerEl.classList.remove('pseudo-fs');
    syncFs();
  }
});
viewerEl.addEventListener('pointerdown', () => ($('#viewerHint').style.opacity = '0'), { once: true });

// ---------- Init ----------
setType('any');
setPrecision(state.precision);
showNoResult();
$('#resultsEmpty').textContent = 'Kết quả sẽ hiển thị tại đây.';
loadSample(0, false);
