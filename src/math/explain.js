// Step-by-step solution (Vietnamese) for a solved triangle. Every number shown is a value the solver
// actually computed (or a display-only intermediate derived from them), formatted by `f`.
import { SIDES, ANGLES, TYPE_NAMES } from './triangle.js';
import { v, n, deg, op, mul, row, paren, frac, sqrt, sq, sub, idx, fn } from './formula.js';

const others = (i) => [0, 1, 2].filter((k) => k !== i);
const errText = (e) => (e === 0 ? '0' : e.toExponential(1).replace('.', ','));

/**
 * @param {object} result  successful result of solveTriangle
 * @param {number} index   solution index
 * @param {(x:number)=>string} f  number formatter honoring the chosen precision; f.rel(x) → '=' | '≈'
 * @returns {{title:string, note:string, math:object[], text:string[], wide?:boolean, lines:string[]}[]}
 *   result: the step's outcome as one formula node (absent when there is none);
 *   brief: sentences of `text` that are part of the short version of the step;
 *   math: formula nodes ({m: MathML, t: plain text}); lines: plain-text version of the whole step.
 */
export function explain(result, index, f) {
  const rel = f.rel || (() => '≈');
  const sol = result.solutions[index];
  const S = sol.sides;
  const G = sol.angles;
  const p = result.path;

  const N = (x) => n(f(x));
  const D = (x) => deg(f(x));
  const R = (x) => op(rel(x));
  const sv = (i) => v(SIDES[i]);
  const av = (i) => v(ANGLES[i]);
  const sinOf = (x) => fn('sin', x);
  const steps = [];
  const add = (title, note, math = [], text = [], extra = {}) =>
    steps.push({ title, note, math, text, ...extra, lines: [note, ...math.map((m) => m.t.trim()), ...text].filter(Boolean) });

  // ---- Data ----
  const data = [];
  result.given.sides.forEach((k, i) => k && k.source === 'given' && data.push(row(sv(i), R(k.value), N(k.value))));
  result.given.angles.forEach((k, i) => k && k.source === 'given' && data.push(row(av(i), R(k.value), D(k.value))));
  const dataRow = row(...data.flatMap((x, i) => (i ? [op(','), x] : [x])));
  const typeNote = result.type === 'any' ? '' : ` Đã chọn ${TYPE_NAMES[result.type].toLowerCase()}${result.type === 'equilateral' ? '' : ` tại ${result.vertex}`}.`;
  add('Dữ kiện', `Trường hợp ${result.caseName}.${typeNote}`, [dataRow], result.notes, { result: dataRow, brief: result.notes });

  // ---- Case-specific computation ----
  const angleByCos = (i) => {
    const [j, k] = others(i);
    // display-only cosine, written without cancellation (same idea as the solver)
    const c = ((S[j] - S[i]) * (S[j] + S[i]) + S[k] * S[k]) / (2 * S[j] * S[k]);
    add(`Tính góc ${ANGLES[i]}`, 'Áp dụng định lý cos.', [
      row(fn('cos', av(i)), op('='), frac(row(sq(sv(j)), op('+'), sq(sv(k)), op('−'), sq(sv(i))), row(n('2'), mul(), sv(j), mul(), sv(k)))),
      row(op('='), frac(row(sq(N(S[j])), op('+'), sq(N(S[k])), op('−'), sq(N(S[i]))), row(n('2'), mul(), N(S[j]), mul(), N(S[k]))), R(c), N(c)),
      row(op('⇒'), av(i), op('='), fn('arccos', N(c), true), R(G[i]), D(G[i])),
    ], [], { result: row(av(i), R(G[i]), D(G[i])) });
  };
  const sideBySin = (i, r, note = 'Áp dụng định lý sin.') =>
    add(`Tính cạnh ${SIDES[i]}`, note, [
      row(sv(i), op('='), frac(row(sv(r), mul(), sinOf(av(i))), sinOf(av(r)))),
      row(op('='), frac(row(N(S[r]), mul(), sinOf(D(G[i]))), sinOf(D(G[r]))), R(S[i]), N(S[i])),
    ], [], { result: row(sv(i), R(S[i]), N(S[i])) });
  const angleBySum = (m, j, k) =>
    add(`Tính góc ${ANGLES[m]}`, 'Tổng ba góc của tam giác bằng 180°.', [
      row(av(m), op('='), deg('180'), op('−'), av(j), op('−'), av(k)),
      row(op('='), deg('180'), op('−'), D(G[j]), op('−'), D(G[k]), R(G[m]), D(G[m])),
    ], [], { result: row(av(m), R(G[m]), D(G[m])) });

  if (p.caseId === 'SSS') {
    add(
      'Kiểm tra điều kiện tồn tại',
      'Mỗi cạnh nhỏ hơn tổng hai cạnh còn lại, nên ba cạnh tạo thành một tam giác.',
      [0, 1, 2].map((i) => {
        const [j, k] = others(i);
        return row(N(S[j]), op('+'), N(S[k]), op('>'), N(S[i]));
      }),
    );
    [0, 1, 2].forEach(angleByCos);
  } else if (p.caseId === 'SAS') {
    const i = p.angleIndex;
    const [j, k] = others(i);
    if (G[i] === 90) {
      const x2 = S[j] * S[j] + S[k] * S[k];
      add(`Tính cạnh huyền ${SIDES[i]}`, `Góc ${ANGLES[i]} = 90° nên áp dụng định lý Py-ta-go.`, [
        row(sv(i), op('='), sqrt(row(sq(sv(j)), op('+'), sq(sv(k))))),
        row(op('='), sqrt(row(sq(N(S[j])), op('+'), sq(N(S[k])))), R(x2), sqrt(N(x2)), R(S[i]), N(S[i])),
      ], [], { result: row(sv(i), R(S[i]), N(S[i])) });
      add(`Tính góc ${ANGLES[j]}`, 'Trong tam giác vuông, sin góc nhọn = cạnh đối ÷ cạnh huyền.', [
        row(av(j), op('='), fn('arcsin', frac(sv(j), sv(i)), true), op('='), fn('arcsin', frac(N(S[j]), N(S[i])), true), R(G[j]), D(G[j])),
      ], [], { result: row(av(j), R(G[j]), D(G[j])) });
      add(`Tính góc ${ANGLES[k]}`, 'Hai góc nhọn của tam giác vuông phụ nhau.', [
        row(av(k), op('='), deg('90'), op('−'), av(j), R(G[k]), D(G[k])),
      ], [], { result: row(av(k), R(G[k]), D(G[k])) });
    } else {
      const x2 = S[i] * S[i];
      add(`Tính cạnh ${SIDES[i]}`, `Áp dụng định lý cos với góc xen giữa ${ANGLES[i]}.`, [
        row(sq(sv(i)), op('='), sq(sv(j)), op('+'), sq(sv(k)), op('−'), n('2'), mul(), sv(j), mul(), sv(k), mul(), fn('cos', av(i))),
        row(op('='), sq(N(S[j])), op('+'), sq(N(S[k])), op('−'), n('2'), mul(), N(S[j]), mul(), N(S[k]), mul(), fn('cos', D(G[i])), R(x2), N(x2)),
        row(op('⇒'), sv(i), R(S[i]), N(S[i])),
      ], [], { result: row(sv(i), R(S[i]), N(S[i])) });
      angleByCos(j);
      angleByCos(k);
    }
  } else if (p.caseId === 'ASA' || p.caseId === 'AAS') {
    const m = p.derivedAngle;
    const [j, k] = others(m);
    angleBySum(m, j, k);
    const r = p.ref;
    add('Tỉ số định lý sin', 'Mỗi cạnh tỉ lệ với sin của góc đối diện.', [
      row(frac(v('a'), sinOf(v('A'))), op('='), frac(v('b'), sinOf(v('B'))), op('='), frac(v('c'), sinOf(v('C')))),
      row(frac(sv(r), sinOf(av(r))), op('='), frac(N(S[r]), sinOf(D(G[r]))), R(p.ratio), N(p.ratio)),
    ], [], { result: row(frac(sv(r), sinOf(av(r))), R(p.ratio), N(p.ratio)) });
    others(r).forEach((i) => sideBySin(i, r, ''));
  } else if (p.caseId === 'SSA') {
    const { ai, j, k } = p;
    add(`Tính sin ${ANGLES[j]}`, `Định lý sin với góc ${ANGLES[ai]} đã biết.`, [
      row(sinOf(av(j)), op('='), frac(row(sv(j), mul(), sinOf(av(ai))), sv(ai))),
      row(op('='), frac(row(N(S[j]), mul(), sinOf(D(G[ai]))), N(S[ai])), R(p.sinY), N(p.sinY)),
    ], [], { result: row(sinOf(av(j)), R(p.sinY), N(p.sinY)) });
    const Y = ANGLES[j];
    if (p.branches.length === 1) {
      add('Xét số nghiệm', `sin ${Y} = 1 nên ${Y} = 90°: bài toán có một nghiệm duy nhất.`, [
        row(sinOf(av(j)), op('='), n('1'), op('⇒'), av(j), op('='), deg('90')),
      ], [], { result: row(av(j), op('='), deg('90')) });
    } else {
      const [b1, b2] = p.branches;
      const verdict = (b, k2) => {
        const s = G[ai] + b.Y;
        return `${Y}${k2}: ${ANGLES[ai]} + ${Y}${k2} ${rel(s)} ${f(s)}° ${b.valid ? '< 180° ⇒ nhận' : '≥ 180° ⇒ loại'}.`;
      };
      const count = result.solutions.length;
      const conclusion = count === 2 ? `Kết luận: bài toán có HAI nghiệm. Đang xem nghiệm ${index + 1} (${Y} ${rel(G[j])} ${f(G[j])}°).` : 'Kết luận: bài toán có MỘT nghiệm.';
      add(
        'Xét số nghiệm',
        `sin ${Y} < 1 nên có hai khả năng cho góc ${Y}.`,
        [
          row(idx(Y, 1), op('='), fn('arcsin', N(p.sinY), true), R(b1.Y), D(b1.Y)),
          row(idx(Y, 2), op('='), deg('180'), op('−'), idx(Y, 1), R(b2.Y), D(b2.Y)),
        ],
        [
          verdict(b1, '₁'),
          verdict(b2, '₂'),
          conclusion,
        ],
        { brief: [conclusion] },
      );
    }
    angleBySum(k, ai, j);
    sideBySin(k, ai);
  }

  // ---- Perimeter, area, heights ----
  const [a, b, c] = S;
  add('Tính chu vi', 'Chu vi bằng tổng độ dài ba cạnh.', [
    row(v('P'), op('='), v('a'), op('+'), v('b'), op('+'), v('c')),
    row(op('='), N(a), op('+'), N(b), op('+'), N(c), R(sol.perimeter), N(sol.perimeter)),
  ], [], { result: row(v('P'), R(sol.perimeter), N(sol.perimeter)) });
  const areaResult = { result: row(v('S'), R(sol.area), N(sol.area)) };
  if (p.areaAngle == null) {
    // three sides given: Heron's formula (this is what the solver computed)
    const pp = (a + b + c) / 2;
    const hp = (x) => paren(row(v('p'), op('−'), v(x)));
    add('Tính diện tích', 'Công thức Heron, với p là nửa chu vi.', [
      row(v('p'), op('='), frac(v('P'), n('2')), R(pp), N(pp)),
      row(v('S'), op('='), sqrt(row(v('p'), hp('a'), hp('b'), hp('c')))),
      row(op('='), sqrt(row(N(pp), mul(), N(pp - a), mul(), N(pp - b), mul(), N(pp - c))), R(sol.area), N(sol.area)),
    ], [], areaResult);
  } else {
    // otherwise: two sides and the given angle between them
    const g = p.areaAngle;
    const [j, k] = others(g);
    add('Tính diện tích', `Nửa tích hai cạnh nhân sin góc xen giữa ${ANGLES[g]}.`, [
      row(v('S'), op('='), frac(n('1'), n('2')), mul(), sv(j), mul(), sv(k), mul(), sinOf(av(g))),
      row(op('='), frac(n('1'), n('2')), mul(), N(S[j]), mul(), N(S[k]), mul(), sinOf(D(G[g])), R(sol.area), N(sol.area)),
    ], [], areaResult);
  }
  add(
    'Tính ba đường cao',
    'Từ S = ½ · cạnh · đường cao tương ứng.',
    [0, 1, 2].map((i) =>
      row(sub('h', SIDES[i]), op('='), frac(row(n('2'), v('S')), sv(i)), op('='), frac(row(n('2'), mul(), N(sol.area)), N(S[i])), R(sol.heights[i]), N(sol.heights[i])),
    ),
    [],
    { result: row(...[0, 1, 2].flatMap((i) => [...(i ? [op(',')] : []), sub('h', SIDES[i]), R(sol.heights[i]), N(sol.heights[i])])) },
  );

  // ---- Conclusion ----
  add('Kết luận', `${sol.classification.label}.`, [
    row(...[0, 1, 2].flatMap((i) => [...(i ? [op(',')] : []), sv(i), R(S[i]), N(S[i])])),
    row(...[0, 1, 2].flatMap((i) => [...(i ? [op(',')] : []), av(i), R(G[i]), D(G[i])])),
    row(v('S'), R(sol.area), N(sol.area), op(','), v('P'), R(sol.perimeter), N(sol.perimeter)),
  ]);

  // ---- Independent verification ----
  const ver = sol.verification;
  add(
    'Kiểm tra độc lập',
    ver.pass
      ? 'Thay kết quả vào các hệ thức độc lập với cách tính ở trên: tất cả đều thỏa mãn.'
      : 'CẢNH BÁO: có hệ thức kiểm tra không đạt.',
    [],
    ver.checks.map((x) => `${x.pass ? '✓' : '✗'} ${x.name} — sai số tương đối ${errText(x.error)}`),
    { wide: true },
  );
  return steps;
}
