// Triangle solver. Pure functions, no DOM.
// Convention: side a is opposite vertex/angle A, b opposite B, c opposite C. Angles in degrees.

export const SIDES = ['a', 'b', 'c'];
export const ANGLES = ['A', 'B', 'C'];

const DEG = Math.PI / 180;
// For obtuse angles use sin(180° − d): 180 − d is exact in floating point for d in [90, 180],
// whereas sin(d·π/180) near π loses relative accuracy.
const sinD = (d) => Math.sin((d > 90 ? 180 - d : d) * DEG);
const cosD = (d) => Math.cos(d * DEG);

/** Tolerances. Redundant user data is accepted if it matches within these. */
export const TOL = {
  sideRel: 1e-3, // 0.1 % for a redundant side
  angleAbs: 0.01, // 0.01° for a redundant angle (or 0.1 % of it, whichever is larger)
  angleRel: 1e-3,
  exactRel: 1e-9, // below this a redundant value counts as exact (no warning)
  degenerateRel: 8 * Number.EPSILON, // b + c − a at or below this (relative) is degenerate in floating point
  nearDegenerateRel: 1e-10, // below this the triangle is valid but extremely thin: warn the user
  verifyRel: 1e-8, // independent verification must pass below this
  // Result labels (right/isosceles/equilateral). Tight on purpose: only exact-in-floating-point
  // shapes get the label; a 2.9e-8° deviation from 90° is a real, non-right triangle.
  classifyAngle: 1e-9, // degrees
  classifySideRel: 1e-10,
  // A triangle type the user selects is a hard constraint: only floating-point noise is tolerated,
  // never the rounding tolerance used for redundant data.
  typeAngle: 1e-9, // degrees
  typeSideRel: 1e-10,
};

const others = (i) => [0, 1, 2].filter((k) => k !== i);

/** Third angle 180° − p − q, subtracting the larger angle from 180 first (exact for it ≥ 90°). */
function thirdAngle(p, q) {
  const [hi, lo] = p >= q ? [p, q] : [q, p];
  return 180 - hi - lo;
}
/**
 * sin of the third angle r = 180° − p − q. When r is obtuse its stored value near 180° has an absolute
 * rounding of ~ulp(180°); sin(p + q) avoids that loss (p + q < 90° is then computed to full precision).
 */
function sinThird(p, q, r) {
  return r > 90 ? Math.sin((p + q) * DEG) : sinD(r);
}

/** Kahan's numerically stable Heron formula. Returns 0 for (near-)degenerate input. */
export function heronArea(a, b, c) {
  const [p, q, r] = [a, b, c].sort((x, y) => y - x);
  const f = (p + (q + r)) * (r - (p - q)) * (r + (p - q)) * (p + (q - r));
  return f <= 0 ? 0 : 0.25 * Math.sqrt(f);
}

/** r − (p − q) for sides sorted p ≥ q ≥ r; > 0 iff the triangle inequality holds strictly. */
function inequalityMargin(a, b, c) {
  const [p, q, r] = [a, b, c].sort((x, y) => y - x);
  return { margin: r - (p - q), longest: p };
}

/** Angle (degrees) opposite side x, given the other sides y, z. Stable for all shapes. */
export function angleOpposite(x, y, z) {
  const K = heronArea(x, y, z);
  // y² + z² − x², rewritten to avoid cancellation when x is close to y or to z.
  const num = Math.abs(y - x) < Math.abs(z - x) ? z * z + (y - x) * (y + x) : y * y + (z - x) * (z + x);
  return Math.atan2(4 * K, num) / DEG;
}

function err(code, message, details) {
  return { ok: false, error: { code, message, details } };
}

const CASE_NAMES = {
  SSS: 'Cạnh – Cạnh – Cạnh (SSS)',
  SAS: 'Cạnh – Góc – Cạnh (SAS)',
  ASA: 'Góc – Cạnh – Góc (ASA)',
  AAS: 'Góc – Góc – Cạnh (AAS)',
  SSA: 'Cạnh – Cạnh – Góc (SSA)',
};

export const TYPE_NAMES = {
  any: 'Tam giác bất kỳ',
  right: 'Tam giác vuông',
  isosceles: 'Tam giác cân',
  equilateral: 'Tam giác đều',
};

/**
 * Solve a triangle.
 * @param {object} input { a,b,c,A,B,C: number|null, type: 'any'|'right'|'isosceles'|'equilateral', vertex: 'A'|'B'|'C' }
 */
export function solveTriangle(input) {
  const type = input.type || 'any';
  const v = ANGLES.indexOf(input.vertex || 'A');
  const sides = [null, null, null];
  const angles = [null, null, null];
  for (let i = 0; i < 3; i++) {
    const s = input[SIDES[i]];
    const g = input[ANGLES[i]];
    if (s != null) {
      if (!(s > 0) || !Number.isFinite(s)) return err('INVALID', `Cạnh ${SIDES[i]} phải là số dương.`);
      sides[i] = { value: s, source: 'given' };
    }
    if (g != null) {
      if (!(g > 0 && g < 180)) return err('INVALID', `Góc ${ANGLES[i]} phải nằm trong khoảng (0°; 180°).`);
      angles[i] = { value: g, source: 'given' };
    }
  }
  const givenCount = [...sides, ...angles].filter(Boolean).length;
  if (givenCount === 0) return err('EMPTY', 'Chưa có dữ kiện. Hãy nhập ít nhất ba dữ kiện, trong đó có ít nhất một cạnh.');

  // ---- 1. Constraints from the chosen triangle type (only what the user selected) ----
  const notes = [];
  const c = applyTypeConstraints(type, v, sides, angles, notes);
  if (c) return c;

  // ---- 2. Angle-sum feasibility ----
  const knownAngles = angles.filter(Boolean);
  if (knownAngles.length === 3) {
    const sum = knownAngles.reduce((s, x) => s + x.value, 0);
    if (Math.abs(sum - 180) > TOL.angleAbs * 2) {
      return err('CONTRADICTION', `Tổng ba góc là ${vn(sum)}°, không bằng 180°.`);
    }
  } else if (knownAngles.length === 2) {
    const sum = knownAngles[0].value + knownAngles[1].value;
    if (sum >= 180 - 1e-9) {
      return err('CONTRADICTION', `Tổng hai góc đã biết là ${vn(sum)}° ≥ 180°, không tồn tại tam giác.`);
    }
  }

  // ---- 3. Choose solving path ----
  const sCount = sides.filter(Boolean).length;
  const aCount = knownAngles.length;
  let path;
  if (sCount === 0) {
    return err('INSUFFICIENT', 'Thiếu dữ kiện: cần ít nhất một cạnh. Chỉ biết các góc thì có vô số tam giác đồng dạng.');
  } else if (sCount === 3) {
    path = solveSSS(sides);
  } else if (aCount >= 2) {
    path = solveAngles(sides, angles);
  } else if (sCount === 2 && aCount === 1) {
    const ai = angles.findIndex(Boolean);
    path = sides[ai] ? solveSSA(sides, angles, ai) : solveSAS(sides, angles, ai);
  } else {
    return err(
      'INSUFFICIENT',
      'Thiếu dữ kiện. Cần một trong các bộ: 3 cạnh; 2 cạnh + 1 góc; 1 cạnh + 2 góc ' +
        '(hoặc chọn đúng loại tam giác vuông/cân/đều để bổ sung ràng buộc).',
    );
  }
  if (!path.ok) return path;

  // ---- 4. Build full solutions, check them independently and against every known value ----
  const solutions = [];
  const rejected = [];
  const warnings = [...(path.warnings || [])];
  const unsound = [];
  for (const raw of path.candidates) {
    const sol = finalize(raw, path);
    // A solution is reported only if it passes independent verification (finite, positive values,
    // all identities hold). Otherwise the numbers cannot be trusted at double precision.
    if (!sol.verification.pass) {
      unsound.push(sol);
      continue;
    }
    const mism = checkAgainstKnowns(sol, sides, angles);
    const typeErr = checkType(sol, type, v);
    if (typeErr) mism.bad.push(typeErr);
    if (mism.bad.length) {
      rejected.push({ sol, reasons: mism.bad });
      continue;
    }
    sol.warnings = mism.warn;
    solutions.push(sol);
  }
  if (!solutions.length && !rejected.length) {
    return err(
      'NUMERIC',
      'Không thể tính chính xác với dữ kiện này: các giá trị quá lớn hoặc quá nhỏ so với khả năng biểu diễn số ' +
        'của máy tính, nên kết quả không vượt qua kiểm tra độc lập.',
      { unsound },
    );
  }
  if (unsound.length) warnings.push('Một nghiệm đã bị loại vì không vượt qua kiểm tra độc lập (giới hạn độ chính xác số máy).');
  if (!solutions.length) {
    const reasons = rejected.flatMap((r) => r.reasons);
    return err('CONTRADICTION', 'Dữ kiện mâu thuẫn: ' + [...new Set(reasons)].join(' '), { rejected });
  }
  for (const r of rejected) {
    warnings.push('Một nghiệm khác đã bị loại vì mâu thuẫn với dữ kiện: ' + r.reasons.join(' '));
  }
  solutions.forEach((s, idx) => (s.index = idx));
  return {
    ok: true,
    caseId: path.caseId,
    caseName: CASE_NAMES[path.caseId],
    type,
    vertex: ANGLES[v],
    notes,
    given: { sides: sides.map(cloneKnown), angles: angles.map(cloneKnown) },
    path,
    solutions,
    warnings,
  };
}

const cloneKnown = (k) => (k ? { ...k } : null);
const round = (x) => Math.round(x * 1e6) / 1e6;
const vn = (x) => String(round(x)).replace(".", ",");
/** Full-precision Vietnamese number, for messages about values that differ only beyond 6 decimals. */
const vnp = (x) => String(+x.toPrecision(15)).replace('.', ',');

function applyTypeConstraints(type, v, sides, angles, notes) {
  const V = ANGLES[v];
  const set = (arr, names, i, value, note) => {
    if (!arr[i]) {
      arr[i] = { value, source: 'constraint', note };
      notes.push(note);
      return true;
    }
    return false;
  };
  if (type === 'right') {
    if (angles[v] && Math.abs(angles[v].value - 90) > TOL.typeAngle) {
      return err('CONTRADICTION', `Đã chọn tam giác vuông tại ${V} nhưng góc ${V} nhập vào là ${vnp(angles[v].value)}° (≠ 90°).`);
    }
    set(angles, ANGLES, v, 90, `Tam giác vuông tại ${V} ⇒ ${V} = 90°.`);
  }
  if (type === 'equilateral') {
    for (let i = 0; i < 3; i++) {
      if (angles[i] && Math.abs(angles[i].value - 60) > TOL.typeAngle) {
        return err('CONTRADICTION', `Tam giác đều có mọi góc bằng 60°, nhưng góc ${ANGLES[i]} = ${vnp(angles[i].value)}°.`);
      }
    }
    for (let i = 0; i < 3; i++) set(angles, ANGLES, i, 60, `Tam giác đều ⇒ ${ANGLES[i]} = 60°.`);
    const ref = sides.findIndex(Boolean);
    if (ref >= 0) {
      for (let i = 0; i < 3; i++) {
        set(sides, SIDES, i, sides[ref].value, `Tam giác đều ⇒ ${SIDES[i]} = ${SIDES[ref]}.`);
      }
    }
  }
  if (type === 'isosceles') {
    const [j, k] = others(v);
    const pre = `Tam giác cân tại ${V}`;
    // Propagate to a fixed point (at most a few rounds).
    for (let pass = 0; pass < 3; pass++) {
      if (sides[j] && !sides[k]) set(sides, SIDES, k, sides[j].value, `${pre} ⇒ ${SIDES[k]} = ${SIDES[j]}.`);
      if (sides[k] && !sides[j]) set(sides, SIDES, j, sides[k].value, `${pre} ⇒ ${SIDES[j]} = ${SIDES[k]}.`);
      if (angles[j] && !angles[k]) set(angles, ANGLES, k, angles[j].value, `${pre} ⇒ ${ANGLES[k]} = ${ANGLES[j]}.`);
      if (angles[k] && !angles[j]) set(angles, ANGLES, j, angles[k].value, `${pre} ⇒ ${ANGLES[j]} = ${ANGLES[k]}.`);
      if (angles[v] && !angles[j] && !angles[k]) {
        const base = (180 - angles[v].value) / 2;
        set(angles, ANGLES, j, base, `${pre} ⇒ ${ANGLES[j]} = ${ANGLES[k]} = (180° − ${V}) / 2.`);
        set(angles, ANGLES, k, base, `${pre} ⇒ ${ANGLES[k]} = ${ANGLES[j]}.`);
      }
      if (angles[j] && angles[k] && !angles[v]) {
        if (angles[j].value >= 90) {
          return err('CONTRADICTION', `${pre}: góc ở đáy ${ANGLES[j]} = ${vnp(angles[j].value)}° phải nhỏ hơn 90°.`);
        }
      }
    }
  }
  return null;
}

/** Prefer user-given values over constraint-derived ones when picking a reference. */
function pickIndex(list, filter = () => true) {
  const idx = [0, 1, 2].filter((i) => list[i] && filter(i));
  return idx.find((i) => list[i].source === 'given') ?? idx[0];
}

function solveSSS(sides) {
  const s = sides.map((x) => x.value);
  const { margin, longest } = inequalityMargin(...s);
  if (margin <= TOL.degenerateRel * longest) {
    const why =
      Math.abs(margin) <= TOL.degenerateRel * longest
        ? 'Tổng hai cạnh bằng cạnh còn lại: ba đỉnh thẳng hàng (tam giác suy biến).'
        : 'Vi phạm bất đẳng thức tam giác: tổng hai cạnh nhỏ hơn cạnh còn lại.';
    return err('NO_TRIANGLE', why);
  }
  const ang = [angleOpposite(s[0], s[1], s[2]), angleOpposite(s[1], s[2], s[0]), angleOpposite(s[2], s[0], s[1])];
  const warnings = [];
  if (margin < TOL.nearDegenerateRel * longest) {
    warnings.push(
      'Tam giác rất gần suy biến (tổng hai cạnh chỉ lớn hơn cạnh còn lại một lượng cực nhỏ): ' +
        'các góc rất nhạy với sai số làm tròn của dữ kiện, hãy kiểm tra lại số liệu.',
    );
  }
  return { ok: true, caseId: 'SSS', warnings, candidates: [{ sides: s, angles: ang }] };
}

function solveAngles(sides, angles) {
  const ang = angles.map((x) => (x ? x.value : null));
  const missing = ang.findIndex((x) => x == null);
  let derivedAngle = -1;
  if (missing >= 0) {
    const [j, k] = others(missing);
    ang[missing] = thirdAngle(ang[j], ang[k]);
    derivedAngle = missing;
  } else {
    // All three known (within tolerance of 180°). Recompute the least trusted one so the sum is exact.
    const order = [0, 1, 2].sort((x, y) => (angles[x].source === 'constraint') - (angles[y].source === 'constraint'));
    const last = order[2];
    const [j, k] = others(last);
    ang[last] = thirdAngle(ang[j], ang[k]);
    derivedAngle = last;
  }
  const ref = pickIndex(sides);
  const sinOf = (i) => {
    if (i !== derivedAngle) return sinD(ang[i]);
    const [j, k] = others(i);
    return sinThird(ang[j], ang[k], ang[i]);
  };
  const ratio = sides[ref].value / sinOf(ref);
  const s = ang.map((g, i) => (i === ref ? sides[ref].value : ratio * sinOf(i)));
  // ASA if the reference side lies between the two originally known angles.
  const adj = others(ref);
  const caseId = adj.every((i) => i !== derivedAngle) ? 'ASA' : 'AAS';
  const areaAngle = [0, 1, 2].find((i) => i !== derivedAngle);
  return { ok: true, caseId, ref, derivedAngle, ratio, areaAngle, candidates: [{ sides: s, angles: ang }] };
}

function solveSAS(sides, angles, ai) {
  const [j, k] = others(ai);
  const y = sides[j].value;
  const z = sides[k].value;
  const X = angles[ai].value;
  // x² = (y − z)² + 4yz·sin²(X/2): algebraically equal to the law of cosines, without cancellation.
  const h = Math.sin((X * DEG) / 2);
  const x = Math.sqrt((y - z) * (y - z) + 4 * y * z * h * h);
  const s = [0, 0, 0];
  s[ai] = x;
  s[j] = y;
  s[k] = z;
  // Remaining angles straight from the data (well-conditioned even when X is close to 0° or 180°):
  // tan Y = y·sin X / (z − y·cos X), and z − y·cos X = (z − y) + 2y·sin²(X/2).
  const sx = sinD(X);
  const ang = [0, 0, 0];
  ang[ai] = X;
  ang[j] = Math.atan2(y * sx, z - y + 2 * y * h * h) / DEG;
  ang[k] = Math.atan2(z * sx, y - z + 2 * z * h * h) / DEG;
  return { ok: true, caseId: 'SAS', angleIndex: ai, areaAngle: ai, candidates: [{ sides: s, angles: ang }] };
}

function solveSSA(sides, angles, ai) {
  // Known: angle X (index ai), its opposite side x, and another side y (index j). Unknown: side index k.
  // The number of solutions is decided by exact comparisons of the data where possible (x vs y), and the
  // tangent case (sin Y = 1) by a rigorous rounding bound on the computed sin Y — never by a wide band
  // that could merge two real solutions or invent one that does not exist.
  const j = others(ai).find((i) => sides[i]);
  const k = 3 - ai - j;
  const x = sides[ai].value;
  const y = sides[j].value;
  const X = angles[ai].value;
  const sinY = (y * sinD(X)) / x;
  const info = { ok: true, caseId: 'SSA', ai, j, k, sinY, areaAngle: ai, branches: [] };
  const asinDeg = (s) => Math.asin(Math.min(1, s)) / DEG;
  const tooShort = () =>
    err('NO_TRIANGLE', `Không tồn tại tam giác: sin ${ANGLES[j]} = ${SIDES[j]}·sin ${ANGLES[ai]} / ${SIDES[ai]} ≈ ${round(sinY) > 1 ? vn(sinY) : vnp(sinY)} > 1 (cạnh ${SIDES[ai]} quá ngắn).`);
  let branches; // [{ Y, valid }]
  if (X >= 90) {
    // A right or obtuse X needs the opposite side to be the longest: then exactly one (acute) Y.
    if (!(x > y)) {
      return err('NO_TRIANGLE', `Không tồn tại tam giác: góc ${ANGLES[ai]} = ${vn(X)}° không nhọn nên cạnh ${SIDES[ai]} phải dài hơn cạnh ${SIDES[j]}.`);
    }
    const Y1 = asinDeg(sinY);
    branches = [{ Y: Y1, valid: true }, { Y: 180 - Y1, Z: Y1 - X, valid: false }];
  } else {
    // Relative rounding error of sinY = y·sin(X·π/180)/x: the degree→radian conversion contributes
    // about |θ·cot θ| ulp to sin, plus a few ulp for sin, ×, ÷. 8ε·(1 + |θ·cot θ|) bounds it safely.
    const t = X * DEG;
    const e = 8 * Number.EPSILON * (1 + Math.abs(t / Math.tan(t)));
    if (sinY > 1 + e) return tooShort();
    if (sinY >= 1 - e) {
      branches = [{ Y: 90, valid: true }]; // tangent: x equals the height y·sin X
    } else if (x >= y) {
      // x = y: isosceles, Y = X exactly; x > y: the obtuse alternative would exceed 180°.
      const Y1 = x === y ? X : asinDeg(sinY);
      branches = [{ Y: Y1, valid: true }, { Y: 180 - Y1, Z: Y1 - X, valid: false }];
    } else {
      const Y1 = asinDeg(sinY);
      // second branch: Z = 180 − X − (180 − Y1) = Y1 − X, computed directly (no rounding near 180°)
      branches = [{ Y: Y1, valid: true }, { Y: 180 - Y1, Z: Y1 - X, valid: true }];
    }
  }
  info.candidates = [];
  for (const b of branches) {
    const Z = b.Z ?? thirdAngle(X, b.Y);
    // Z > 0 follows from the case analysis; this only guards against a branch that cannot be
    // represented in floating point (e.g. y one ulp longer than x).
    const valid = b.valid && Z > 0;
    info.branches.push({ Y: b.Y, Z, valid });
    if (!valid) continue;
    const s = [0, 0, 0];
    const ang = [0, 0, 0];
    s[ai] = x;
    s[j] = y;
    s[k] = (x * (b.Z != null ? sinD(Z) : sinThird(X, b.Y, Z))) / sinD(X);
    ang[ai] = X;
    ang[j] = b.Y;
    ang[k] = Z;
    info.candidates.push({ sides: s, angles: ang, branch: info.branches.length - 1 });
  }
  if (!info.candidates.length) return tooShort();
  return info;
}

function finalize(raw, path) {
  const [a, b, c] = raw.sides;
  // Area from the best-conditioned formula for the data at hand: Heron when the data are the three
  // sides; otherwise ½·(two sides)·sin(the given angle between them), stable even for slivers.
  const gi = path.areaAngle;
  let area;
  if (gi == null) area = heronArea(a, b, c);
  else {
    const [j, k] = others(gi);
    area = 0.5 * raw.sides[j] * raw.sides[k] * sinD(raw.angles[gi]);
  }
  const sol = {
    sides: raw.sides.slice(),
    angles: raw.angles.slice(),
    branch: raw.branch,
    area,
    perimeter: a + b + c,
    heights: raw.sides.map((s) => (2 * area) / s),
  };
  sol.classification = classify(sol);
  sol.verification = verifySolution(sol);
  return sol;
}

export function classify(sol) {
  const { sides: s, angles: g } = sol;
  const near = (x, y) => Math.abs(x - y) <= TOL.classifySideRel * Math.max(Math.abs(x), Math.abs(y));
  const rightAt = g.findIndex((x) => Math.abs(x - 90) <= TOL.classifyAngle);
  const obtuseAt = g.findIndex((x) => x > 90 + TOL.classifyAngle);
  const byAngle = rightAt >= 0 ? 'vuông' : obtuseAt >= 0 ? 'tù' : 'nhọn';
  const eq = near(s[0], s[1]) && near(s[1], s[2]);
  let isoAt = -1;
  if (!eq) {
    if (near(s[1], s[2])) isoAt = 0;
    else if (near(s[0], s[2])) isoAt = 1;
    else if (near(s[0], s[1])) isoAt = 2;
  }
  const bySide = eq ? 'đều' : isoAt >= 0 ? 'cân' : 'thường';
  let label;
  if (eq) label = 'Tam giác đều';
  else if (rightAt >= 0 && isoAt === rightAt) label = `Tam giác vuông cân tại ${ANGLES[rightAt]}`;
  else if (rightAt >= 0) label = `Tam giác vuông tại ${ANGLES[rightAt]}`;
  else if (isoAt >= 0) label = `Tam giác cân tại ${ANGLES[isoAt]} (${byAngle}${obtuseAt >= 0 ? ` tại ${ANGLES[obtuseAt]}` : ''})`;
  else label = `Tam giác ${byAngle}${obtuseAt >= 0 ? ` tại ${ANGLES[obtuseAt]}` : ''}`;
  return { byAngle, bySide, rightAt, obtuseAt, isoAt, label };
}

/**
 * Independent verification of a finished solution using relations the solver did not
 * rely on exclusively: angle sum, law of cosines (×3), law of sines, two area formulas.
 */
export function verifySolution(sol) {
  const [a, b, c] = sol.sides;
  const [A, B, C] = sol.angles;
  const L = Math.max(a, b, c);
  const checks = [];
  const add = (name, error, tol = TOL.verifyRel) => checks.push({ name, error, pass: error <= tol });
  // Condition number of side-only formulas (Heron): rounding the sides by ε moves the area by ≈ ε·κ.
  const { margin } = inequalityMargin(a, b, c);
  // Computed sides carry a few ulp of rounding, so the true margin may be smaller by ~4ε·L: use the
  // conservative margin (an unknowable margin means Heron cannot confirm anything at this precision).
  const kappa = L / Math.max(margin - 4 * Number.EPSILON * L, Number.MIN_VALUE);
  add('Tổng ba góc = 180°', Math.abs(A + B + C - 180) / 180);
  const cosLaw = (x, y, z, X) => Math.abs(x * x - (y * y + z * z - 2 * y * z * cosD(X))) / (L * L);
  add('Định lý cos cho a', cosLaw(a, b, c, A));
  add('Định lý cos cho b', cosLaw(b, c, a, B));
  add('Định lý cos cho c', cosLaw(c, a, b, C));
  // An angle stored in degrees is exact only to 1 ulp; near 0° or 180° that moves its sine by up to
  // ε·|t·cot t| relative (t in radians). Sine-based identities are checked within that limit.
  const sinRep = Math.max(...[A, B, C].map((g) => Number.EPSILON * Math.abs((g * DEG) / Math.tan(g * DEG))));
  const sinTol = TOL.verifyRel + 8 * sinRep;
  const r = [a / sinD(A), b / sinD(B), c / sinD(C)];
  add('Định lý sin: a/sin A = b/sin B = c/sin C', (Math.max(...r) - Math.min(...r)) / Math.max(...r), sinTol);
  const rel = (x, y) => Math.abs(x - y) / Math.max(x, y, Number.MIN_VALUE);
  const sinAreas = [0.5 * b * c * sinD(A), 0.5 * c * a * sinD(B), 0.5 * a * b * sinD(C)];
  add('Diện tích: ½·b·c·sin A = ½·c·a·sin B = ½·a·b·sin C', Math.max(...sinAreas.map((x) => rel(x, sol.area))), sinTol);
  add('Diện tích: công thức Heron', rel(heronArea(a, b, c), sol.area), TOL.verifyRel + 8 * Number.EPSILON * kappa);
  const positive = [a, b, c, A, B, C, sol.area, sol.perimeter, ...sol.heights].every((x) => Number.isFinite(x) && x > 0);
  checks.push({ name: 'Các cạnh, góc, diện tích, đường cao hữu hạn và dương', error: positive ? 0 : 1, pass: positive });
  const maxError = Math.max(...checks.map((x) => (Number.isNaN(x.error) ? Infinity : x.error)));
  return { pass: checks.every((x) => x.pass), maxError, checks };
}

function checkAgainstKnowns(sol, sides, angles) {
  const bad = [];
  const warn = [];
  for (let i = 0; i < 3; i++) {
    if (sides[i]) {
      const g = sides[i].value;
      const got = sol.sides[i];
      const rel = Math.abs(g - got) / Math.max(g, got);
      if (rel > TOL.sideRel) {
        bad.push(`cạnh ${SIDES[i]} tính được ≈ ${vn(got)} nhưng ${sides[i].source === 'given' ? 'dữ kiện' : 'ràng buộc'} là ${vn(g)}.`);
      } else if (rel > TOL.exactRel) {
        warn.push(`Cạnh ${SIDES[i]} nhập ${vn(g)} lệch ${(rel * 100).toPrecision(2).replace(".", ",")}% so với giá trị tính được ${vn(got)} (trong dung sai, dùng giá trị tính được).`);
      }
    }
    if (angles[i]) {
      const g = angles[i].value;
      const got = sol.angles[i];
      const d = Math.abs(g - got);
      const tol = Math.max(TOL.angleAbs, TOL.angleRel * g);
      if (d > tol) {
        bad.push(`góc ${ANGLES[i]} tính được ≈ ${vn(got)}° nhưng ${angles[i].source === 'given' ? 'dữ kiện' : 'ràng buộc'} là ${vn(g)}°.`);
      } else if (d > TOL.exactRel * 180) {
        warn.push(`Góc ${ANGLES[i]} nhập ${vn(g)}° lệch ${vn(d)}° so với giá trị tính được ${vn(got)}° (trong dung sai, dùng giá trị tính được).`);
      }
    }
  }
  return { bad, warn };
}

function checkType(sol, type, v) {
  const { sides: s, angles: g } = sol;
  const sameSide = (p, q) => Math.abs(p - q) <= TOL.typeSideRel * Math.max(p, q);
  const sameAngle = (p, q) => Math.abs(p - q) <= TOL.typeAngle;
  if (type === 'right' && !sameAngle(g[v], 90)) {
    return `đã chọn tam giác vuông tại ${ANGLES[v]} nhưng theo dữ kiện góc ${ANGLES[v]} ≈ ${vnp(g[v])}° (≠ 90°).`;
  }
  if (type === 'isosceles') {
    const [j, k] = others(v);
    if (!sameSide(s[j], s[k]) || !sameAngle(g[j], g[k])) {
      return `đã chọn tam giác cân tại ${ANGLES[v]} nhưng theo dữ kiện ${SIDES[j]} ≈ ${vnp(s[j])} ≠ ${SIDES[k]} ≈ ${vnp(s[k])}.`;
    }
  }
  if (type === 'equilateral') {
    if (!sameSide(s[0], s[1]) || !sameSide(s[1], s[2]) || !g.every((x) => sameAngle(x, 60))) {
      return 'đã chọn tam giác đều nhưng theo dữ kiện các cạnh không bằng nhau.';
    }
  }
  return null;
}
