// Step-by-step solution text (Vietnamese) for a solved triangle.
import { SIDES, ANGLES, TYPE_NAMES } from './triangle.js';

const DEG = Math.PI / 180;
const others = (i) => [0, 1, 2].filter((k) => k !== i);

/**
 * @param {object} result  successful result of solveTriangle
 * @param {number} index   solution index
 * @param {(x:number)=>string} f  number formatter honoring the chosen precision
 * @returns {{title:string, lines:string[]}[]}
 */
export function explain(result, index, f) {
  const sol = result.solutions[index];
  const S = sol.sides;
  const G = sol.angles;
  const d = (x) => `${f(x)}°`;
  const steps = [];

  // 1. Data
  const data = [];
  result.given.sides.forEach((k, i) => k && k.source === 'given' && data.push(`${SIDES[i]} = ${f(k.value)}`));
  result.given.angles.forEach((k, i) => k && k.source === 'given' && data.push(`${ANGLES[i]} = ${d(k.value)}`));
  const dataLines = [data.join(';  ')];
  if (result.type !== 'any') {
    dataLines.push(`Loại tam giác đã chọn: ${TYPE_NAMES[result.type]}${result.type === 'equilateral' ? '' : ` tại ${result.vertex}`}.`);
  }
  dataLines.push(...result.notes);
  steps.push({ title: 'Dữ kiện', lines: dataLines });

  // 2. Case
  const p = result.path;
  steps.push({ title: 'Nhận dạng bài toán', lines: [`Trường hợp ${result.caseName}.`] });

  // 3. Case-specific computation
  const lines = [];
  if (p.caseId === 'SSS') {
    lines.push('Kiểm tra bất đẳng thức tam giác: tổng hai cạnh bất kỳ lớn hơn cạnh còn lại ✓');
    for (let i = 0; i < 3; i++) lines.push(...cosLawAngle(i, S, G, f, d));
  } else if (p.caseId === 'ASA' || p.caseId === 'AAS') {
    const m = p.derivedAngle;
    const [j, k] = others(m);
    lines.push(`${ANGLES[m]} = 180° − ${ANGLES[j]} − ${ANGLES[k]} = 180° − ${d(G[j])} − ${d(G[k])} = ${d(G[m])}`);
    const r = p.ref;
    lines.push(`Định lý sin: ${SIDES[0]}/sin A = ${SIDES[1]}/sin B = ${SIDES[2]}/sin C = ${SIDES[r]}/sin ${ANGLES[r]} = ${f(S[r])}/sin ${d(G[r])} = ${f(p.ratio)}`);
    for (const i of others(r)) {
      lines.push(`${SIDES[i]} = ${SIDES[r]}·sin ${ANGLES[i]} / sin ${ANGLES[r]} = ${f(S[r])}·sin ${d(G[i])} / sin ${d(G[r])} = ${f(S[i])}`);
    }
  } else if (p.caseId === 'SAS') {
    const i = p.angleIndex;
    const [j, k] = others(i);
    const x2 = S[j] ** 2 + S[k] ** 2 - 2 * S[j] * S[k] * Math.cos(G[i] * DEG);
    lines.push(`Định lý cos: ${SIDES[i]}² = ${SIDES[j]}² + ${SIDES[k]}² − 2·${SIDES[j]}·${SIDES[k]}·cos ${ANGLES[i]}`);
    lines.push(`${SIDES[i]}² = ${f(S[j])}² + ${f(S[k])}² − 2·${f(S[j])}·${f(S[k])}·cos ${d(G[i])} = ${f(x2)}`);
    lines.push(`${SIDES[i]} = √${f(x2)} = ${f(S[i])}`);
    lines.push(...cosLawAngle(j, S, G, f, d));
    lines.push(...cosLawAngle(k, S, G, f, d));
  } else if (p.caseId === 'SSA') {
    const { ai, j, k } = p;
    lines.push(`Định lý sin: sin ${ANGLES[j]} = ${SIDES[j]}·sin ${ANGLES[ai]} / ${SIDES[ai]} = ${f(S[j])}·sin ${d(G[ai])} / ${f(S[ai])} = ${f(p.sinY)}`);
    if (p.branches.length === 1) {
      lines.push(`sin ${ANGLES[j]} = 1 ⇒ ${ANGLES[j]} = 90° (một nghiệm duy nhất).`);
    } else {
      const [b1, b2] = p.branches;
      lines.push(`sin ${ANGLES[j]} < 1 ⇒ hai khả năng: ${ANGLES[j]}₁ = arcsin(${f(p.sinY)}) = ${d(b1.Y)},  ${ANGLES[j]}₂ = 180° − ${ANGLES[j]}₁ = ${d(b2.Y)}`);
      for (const [n, b] of [[1, b1], [2, b2]]) {
        lines.push(
          b.valid
            ? `• ${ANGLES[j]}${n === 1 ? '₁' : '₂'}: ${ANGLES[ai]} + ${ANGLES[j]} = ${d(G[ai] + b.Y)} < 180° ⇒ hợp lệ.`
            : `• ${ANGLES[j]}${n === 1 ? '₁' : '₂'}: ${ANGLES[ai]} + ${ANGLES[j]} = ${d(G[ai] + b.Y)} ≥ 180° ⇒ loại.`,
        );
      }
      const valid = result.solutions.length;
      lines.push(valid === 2 ? 'Kết luận: bài toán có HAI nghiệm.' : 'Kết luận: bài toán có MỘT nghiệm.');
      if (valid === 2) lines.push(`Đang xem nghiệm ${index + 1} (${ANGLES[j]} = ${d(G[j])}).`);
    }
    lines.push(`${ANGLES[k]} = 180° − ${ANGLES[ai]} − ${ANGLES[j]} = 180° − ${d(G[ai])} − ${d(G[j])} = ${d(G[k])}`);
    lines.push(`${SIDES[k]} = ${SIDES[ai]}·sin ${ANGLES[k]} / sin ${ANGLES[ai]} = ${f(S[ai])}·sin ${d(G[k])} / sin ${d(G[ai])} = ${f(S[k])}`);
  }
  steps.push({ title: 'Tính cạnh và góc còn lại', lines });

  // 4. Area, perimeter, heights
  const [a, b, c] = S;
  const pp = (a + b + c) / 2;
  const areaLines = [`Chu vi P = a + b + c = ${f(a)} + ${f(b)} + ${f(c)} = ${f(sol.perimeter)}`];
  if (p.areaAngle == null) {
    // three sides given: Heron's formula (this is what the solver computed)
    areaLines.push(
      `Nửa chu vi p = P / 2 = ${f(pp)}`,
      `Công thức Heron: S = √[p(p − a)(p − b)(p − c)] = √[${f(pp)}·${f(pp - a)}·${f(pp - b)}·${f(pp - c)}] = ${f(sol.area)}`,
    );
  } else {
    // otherwise: two sides and the given angle between them
    const g = p.areaAngle;
    const [j, k] = others(g);
    areaLines.push(
      `S = ½·${SIDES[j]}·${SIDES[k]}·sin ${ANGLES[g]} = ½·${f(S[j])}·${f(S[k])}·sin ${d(G[g])} = ${f(sol.area)}`,
    );
  }
  steps.push({ title: 'Chu vi và diện tích', lines: areaLines });
  steps.push({
    title: 'Ba đường cao',
    lines: [0, 1, 2].map((i) => `h${SIDES[i]} = 2S / ${SIDES[i]} = 2·${f(sol.area)} / ${f(S[i])} = ${f(sol.heights[i])}`),
  });

  // 5. Verification
  const v = sol.verification;
  steps.push({
    title: 'Kiểm tra độc lập',
    lines: [
      ...v.checks.map((x) => `${x.pass ? '✓' : '✗'} ${x.name} — sai số tương đối ${x.error.toExponential(1).replace(".", ",")}`),
      v.pass ? 'Kết quả thỏa mãn mọi hệ thức kiểm tra.' : 'CẢNH BÁO: có hệ thức kiểm tra không đạt.',
    ],
  });
  return steps;
}

function cosLawAngle(i, S, G, f, d) {
  const [j, k] = others(i);
  const cos = (S[j] ** 2 + S[k] ** 2 - S[i] ** 2) / (2 * S[j] * S[k]);
  return [
    `cos ${ANGLES[i]} = (${SIDES[j]}² + ${SIDES[k]}² − ${SIDES[i]}²) / (2·${SIDES[j]}·${SIDES[k]}) = (${f(S[j])}² + ${f(S[k])}² − ${f(S[i])}²) / (2·${f(S[j])}·${f(S[k])}) = ${f(cos)} ⇒ ${ANGLES[i]} = ${d(G[i])}`,
  ];
}
