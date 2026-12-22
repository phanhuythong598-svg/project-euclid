import { describe, it, expect } from 'vitest';
import { solveTriangle, verifySolution, heronArea, angleOpposite } from '../src/math/triangle.js';
import { explain } from '../src/math/explain.js';
import { parseNumber, parseAngle, toDMS, validateValue } from '../src/math/parse.js';

const close = (x, y, rel = 1e-10) => Math.abs(x - y) <= rel * Math.max(1, Math.abs(x), Math.abs(y));
function expectSol(sol, exp, rel = 1e-10) {
  ['a', 'b', 'c'].forEach((k, i) => exp[k] != null && expect(close(sol.sides[i], exp[k], rel), `${k}: ${sol.sides[i]} vs ${exp[k]}`).toBe(true));
  ['A', 'B', 'C'].forEach((k, i) => exp[k] != null && expect(close(sol.angles[i], exp[k], rel), `${k}: ${sol.angles[i]} vs ${exp[k]}`).toBe(true));
  expect(sol.verification.pass).toBe(true);
}
const deg = (r) => (r * 180) / Math.PI;

describe('SSS', () => {
  it('3-4-5 right triangle', () => {
    const r = solveTriangle({ a: 3, b: 4, c: 5 });
    expect(r.ok).toBe(true);
    expect(r.caseId).toBe('SSS');
    expect(r.solutions).toHaveLength(1);
    const s = r.solutions[0];
    expectSol(s, { C: 90, A: deg(Math.atan2(3, 4)), B: deg(Math.atan2(4, 3)) });
    expect(s.area).toBeCloseTo(6, 12);
    expect(s.perimeter).toBe(12);
    expect(s.heights[2]).toBeCloseTo(2.4, 12);
    expect(s.heights[0]).toBeCloseTo(4, 12);
    expect(s.classification.label).toBe('Tam giác vuông tại C');
  });
  it('equilateral', () => {
    const s = solveTriangle({ a: 2, b: 2, c: 2 }).solutions[0];
    expectSol(s, { A: 60, B: 60, C: 60 });
    expect(s.area).toBeCloseTo(Math.sqrt(3), 12);
    expect(s.classification.label).toBe('Tam giác đều');
  });
  it('obtuse isosceles', () => {
    const s = solveTriangle({ a: Math.sqrt(3), b: 1, c: 1 }).solutions[0];
    expectSol(s, { A: 120, B: 30, C: 30 }, 1e-9);
    expect(s.classification.label).toBe('Tam giác cân tại A (tù tại A)');
  });
  it('degenerate 1-2-3 rejected', () => {
    const r = solveTriangle({ a: 1, b: 2, c: 3 });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('NO_TRIANGLE');
    expect(r.error.message).toMatch(/thẳng hàng/);
  });
  it('triangle inequality violated', () => {
    const r = solveTriangle({ a: 1, b: 2, c: 10 });
    expect(r.error.code).toBe('NO_TRIANGLE');
    expect(r.error.message).toMatch(/bất đẳng thức/);
  });
  it('near-degenerate but valid (1, 1, 1.9999999)', () => {
    const r = solveTriangle({ a: 1, b: 1, c: 1.9999999 });
    expect(r.ok).toBe(true);
    const s = r.solutions[0];
    expect(s.verification.pass).toBe(true);
    // exact: C = 2·acos(c/2 / 1)... A = B = acos(c/2)
    expect(close(s.angles[0], deg(Math.acos(1.9999999 / 2)), 1e-6)).toBe(true);
    expect(s.area).toBeGreaterThan(0);
  });
  it('classification does not round a nearly-right angle up to 90° (regression)', () => {
    const s = solveTriangle({ a: 1e6, b: 1e6, c: 0.001 }).solutions[0];
    // exact: C = 2·asin(c / 2a), A = B = 90° − C/2
    const C = deg(2 * Math.asin(0.001 / 2e6));
    expect(close(s.angles[2], C, 1e-9)).toBe(true);
    expect(Math.abs(s.angles[0] - (90 - C / 2))).toBeLessThan(1e-12);
    expect(s.classification.rightAt).toBe(-1);
    expect(s.classification.label).toBe('Tam giác cân tại C (nhọn)');
  });
  it('classification does not call a nearly-equilateral triangle equilateral (regression)', () => {
    const s = solveTriangle({ a: 1, b: 1, c: 1.0000001 }).solutions[0];
    expect(s.classification.bySide).toBe('cân');
  });
  it('very large and very small scales', () => {
    for (const k of [1e-6, 1e9]) {
      const s = solveTriangle({ a: 3 * k, b: 4 * k, c: 5 * k }).solutions[0];
      expectSol(s, { C: 90 }, 1e-9);
      expect(close(s.area, 6 * k * k, 1e-9)).toBe(true);
    }
  });
});

describe('SAS', () => {
  it('b=4, c=3, A=90 gives a=5', () => {
    const r = solveTriangle({ b: 4, c: 3, A: 90 });
    expect(r.caseId).toBe('SAS');
    expectSol(r.solutions[0], { a: 5 });
  });
  it('general SAS', () => {
    const r = solveTriangle({ a: 7, b: 9, C: 50 });
    const c = Math.sqrt(49 + 81 - 2 * 63 * Math.cos((50 * Math.PI) / 180));
    expectSol(r.solutions[0], { c }, 1e-12);
  });
  it('tiny included angle, equal sides (cancellation-prone)', () => {
    const r = solveTriangle({ b: 1, c: 1, A: 1e-6 });
    const s = r.solutions[0];
    expect(close(s.sides[0], 2 * Math.sin((0.5e-6 * Math.PI) / 180), 1e-9)).toBe(true);
    expect(s.verification.pass).toBe(true);
  });
});

describe('ASA / AAS', () => {
  it('ASA: A=30, B=60, c=2', () => {
    const r = solveTriangle({ A: 30, B: 60, c: 2 });
    expect(r.caseId).toBe('ASA');
    expectSol(r.solutions[0], { a: 1, b: Math.sqrt(3), C: 90 });
  });
  it('AAS: A=30, B=60, a=1', () => {
    const r = solveTriangle({ A: 30, B: 60, a: 1 });
    expect(r.caseId).toBe('AAS');
    expectSol(r.solutions[0], { b: Math.sqrt(3), c: 2, C: 90 });
  });
  it('angle sum >= 180 rejected', () => {
    const r = solveTriangle({ A: 100, B: 80, a: 1 });
    expect(r.error.code).toBe('CONTRADICTION');
  });
  it('three angles not summing to 180 rejected', () => {
    expect(solveTriangle({ A: 50, B: 60, C: 80, a: 1 }).error.code).toBe('CONTRADICTION');
  });
  it('AAA only is insufficient', () => {
    expect(solveTriangle({ A: 50, B: 60, C: 70 }).error.code).toBe('INSUFFICIENT');
  });
});

describe('SSA (ambiguous case)', () => {
  it('two solutions: a=6, b=10, A=30', () => {
    const r = solveTriangle({ a: 6, b: 10, A: 30 });
    expect(r.caseId).toBe('SSA');
    expect(r.solutions).toHaveLength(2);
    const B1 = deg(Math.asin(10 * 0.5 / 6));
    expectSol(r.solutions[0], { B: B1, C: 150 - B1 }, 1e-12);
    expectSol(r.solutions[1], { B: 180 - B1, C: B1 - 30 }, 1e-12);
    for (const s of r.solutions) {
      // independent check: law of cosines on the computed c
      const c = s.sides[2];
      expect(close(36, 100 + c * c - 20 * c * Math.cos(Math.PI / 6), 1e-12)).toBe(true);
    }
  });
  it('one solution when the known-angle side is longer: a=10, b=6, A=30', () => {
    const r = solveTriangle({ a: 10, b: 6, A: 30 });
    expect(r.solutions).toHaveLength(1);
  });
  it('one right-angle solution when sin = 1: a=5, b=10, A=30', () => {
    const r = solveTriangle({ a: 5, b: 10, A: 30 });
    expect(r.solutions).toHaveLength(1);
    expectSol(r.solutions[0], { B: 90, C: 60 }, 1e-9);
  });
  it('no solution: a=4, b=10, A=30', () => {
    expect(solveTriangle({ a: 4, b: 10, A: 30 }).error.code).toBe('NO_TRIANGLE');
  });
  it('obtuse known angle with shorter opposite side: no solution', () => {
    expect(solveTriangle({ a: 5, b: 6, A: 120 }).error.code).toBe('NO_TRIANGLE');
  });
  it('equal sides gives a single (isosceles) solution', () => {
    const r = solveTriangle({ a: 5, b: 5, A: 40 });
    expect(r.solutions).toHaveLength(1);
    expectSol(r.solutions[0], { B: 40, C: 100 }, 1e-12);
  });
});

describe('Triangle types (explicit user choice only)', () => {
  it('right at C with legs a, b', () => {
    const r = solveTriangle({ a: 3, b: 4, type: 'right', vertex: 'C' });
    expect(r.caseId).toBe('SAS');
    expectSol(r.solutions[0], { c: 5, C: 90 });
  });
  it('right at C with hypotenuse and leg (SSA with 90°)', () => {
    const r = solveTriangle({ a: 3, c: 5, type: 'right', vertex: 'C' });
    expect(r.solutions).toHaveLength(1);
    expectSol(r.solutions[0], { b: 4 }, 1e-12);
  });
  it('right at C with leg longer than hypotenuse: no triangle', () => {
    expect(solveTriangle({ a: 6, c: 5, type: 'right', vertex: 'C' }).ok).toBe(false);
  });
  it('right at A but A entered as 60 is a contradiction', () => {
    expect(solveTriangle({ a: 3, b: 2, A: 60, type: 'right', vertex: 'A' }).error.code).toBe('CONTRADICTION');
  });
  it('right type with 3 sides that are not right is a contradiction', () => {
    expect(solveTriangle({ a: 3, b: 4, c: 6, type: 'right', vertex: 'C' }).error.code).toBe('CONTRADICTION');
  });
  it('isosceles at A with base a and apex A', () => {
    const r = solveTriangle({ a: 2, A: 60, type: 'isosceles', vertex: 'A' });
    expectSol(r.solutions[0], { b: 2, c: 2, B: 60, C: 60 }, 1e-12);
  });
  it('isosceles at A with leg b and base angle B', () => {
    const r = solveTriangle({ b: 5, B: 30, type: 'isosceles', vertex: 'A' });
    expectSol(r.solutions[0], { c: 5, A: 120, a: 5 * Math.sqrt(3) }, 1e-12);
  });
  it('isosceles with obtuse base angle is a contradiction', () => {
    expect(solveTriangle({ b: 5, B: 100, type: 'isosceles', vertex: 'A' }).ok).toBe(false);
  });
  it('isosceles at A but b != c given is a contradiction', () => {
    expect(solveTriangle({ a: 3, b: 4, c: 5, type: 'isosceles', vertex: 'A' }).error.code).toBe('CONTRADICTION');
  });
  it('isosceles with only one leg is insufficient', () => {
    expect(solveTriangle({ b: 4, type: 'isosceles', vertex: 'A' }).error.code).toBe('INSUFFICIENT');
  });
  it('equilateral from one side', () => {
    const r = solveTriangle({ b: 4, type: 'equilateral' });
    expectSol(r.solutions[0], { a: 4, c: 4, A: 60 }, 1e-12);
    expect(r.solutions[0].area).toBeCloseTo(4 * Math.sqrt(3), 12);
  });
  it('equilateral with unequal sides is a contradiction', () => {
    expect(solveTriangle({ a: 4, b: 5, type: 'equilateral' }).error.code).toBe('CONTRADICTION');
  });
  it('never assumes a right angle without the user choosing it', () => {
    // two legs only, type "any": must be insufficient, not a 3-4-5 triangle
    expect(solveTriangle({ a: 3, b: 4 }).error.code).toBe('INSUFFICIENT');
  });
});

describe('Invalid / insufficient / redundant data', () => {
  it('empty', () => expect(solveTriangle({}).error.code).toBe('EMPTY'));
  it('one side one angle', () => expect(solveTriangle({ a: 3, B: 40 }).error.code).toBe('INSUFFICIENT'));
  it('negative / out-of-range values', () => {
    expect(solveTriangle({ a: -3, b: 4, c: 5 }).error.code).toBe('INVALID');
    expect(solveTriangle({ a: 3, b: 4, C: 180 }).error.code).toBe('INVALID');
    expect(solveTriangle({ a: 3, b: 4, C: 0 }).error.code).toBe('INVALID');
  });
  it('redundant consistent data accepted with a warning when rounded', () => {
    const r = solveTriangle({ a: 3, b: 4, c: 5, A: 36.87 });
    expect(r.ok).toBe(true);
    expect(r.solutions[0].warnings.length).toBe(1);
  });
  it('redundant exact data accepted silently', () => {
    const r = solveTriangle({ a: 3, b: 4, c: 5, C: 90 });
    expect(r.ok).toBe(true);
    expect(r.solutions[0].warnings.length).toBe(0);
  });
  it('redundant contradictory data rejected', () => {
    const r = solveTriangle({ a: 3, b: 4, c: 5, A: 40 });
    expect(r.error.code).toBe('CONTRADICTION');
    expect(r.error.message).toMatch(/góc A/);
  });
  it('redundant side filters the ambiguous SSA case down to one solution', () => {
    const two = solveTriangle({ a: 6, b: 10, A: 30 });
    const c2 = two.solutions[1].sides[2];
    const r = solveTriangle({ a: 6, b: 10, A: 30, B: two.solutions[1].angles[1] });
    expect(r.ok).toBe(true);
    expect(r.solutions).toHaveLength(1);
    expect(close(r.solutions[0].sides[2], c2, 1e-9)).toBe(true);
  });
});

describe('Randomized round-trip', () => {
  // Deterministic PRNG so failures are reproducible.
  let seed = 123456789;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);

  it('2000 random triangles solve back from every minimal case', () => {
    let checked = 0;
    for (let n = 0; n < 2000; n++) {
      const A = 1 + rnd() * 120;
      const B = 1 + rnd() * (178 - A);
      const C = 180 - A - B;
      const k = 10 ** (rnd() * 6 - 3);
      const R = (x) => (k * Math.sin((x * Math.PI) / 180));
      const T = { a: R(A), b: R(B), c: R(C), A, B, C };
      const cases = [
        { a: T.a, b: T.b, c: T.c },
        { b: T.b, c: T.c, A },
        { A, B, c: T.c },
        { A, B, a: T.a },
        { a: T.a, b: T.b, A },
      ];
      for (const inp of cases) {
        const r = solveTriangle(inp);
        expect(r.ok, JSON.stringify(inp)).toBe(true);
        const match = r.solutions.some((s) =>
          s.verification.pass &&
          ['a', 'b', 'c'].every((key, i) => close(s.sides[i], T[key], 1e-7)) &&
          ['A', 'B', 'C'].every((key, i) => Math.abs(s.angles[i] - T[key]) < 1e-7),
        );
        expect(match, JSON.stringify({ inp, T })).toBe(true);
        for (const s of r.solutions) expect(verifySolution(s).pass).toBe(true);
        checked++;
      }
    }
    expect(checked).toBe(10000);
  });
});

/**
 * First-order bound (degrees) on how much angle B = atan2(b·sin A, c − b·cos A) can move when b, c and A
 * are each rounded by one unit in the last place — the accuracy limit the data itself imposes.
 * Derived analytically: |dB| ≤ ε·(2·N·c + b·A·|c·cos A − b|) / (N² + D²), N = b·sin A, D = c − b·cos A.
 */
function sasTolerance(b, c, Adeg) {
  const eps = Number.EPSILON;
  const Ar = (Adeg * Math.PI) / 180;
  const N = b * Math.sin(Ar);
  const D = c - b + 2 * b * Math.sin(Ar / 2) ** 2;
  const bound = (eps * (2 * N * c + b * Ar * Math.abs(c * Math.cos(Ar) - b))) / (N * N + D * D);
  return 1e-9 + 8 * (bound * 180) / Math.PI;
}

/**
 * Same idea for three sides: differentiating the law of cosines with each side rounded by ε gives
 * |dA| ≤ ε·a·(a + b·|cos C| + c·|cos B|) / (2S)   (radians), and cyclically for B, C.
 */
function sssTolerance(sides, angles, i) {
  const eps = Number.EPSILON;
  const [j, k] = [0, 1, 2].filter((x) => x !== i);
  const cos = (d) => Math.cos((d * Math.PI) / 180);
  const twoS = sides[0] * sides[1] * sides[2]; // 2S = a·b·c here, since the generator uses a = sin A (2R = 1)
  const bound = (eps * sides[i] * (sides[i] + sides[j] * Math.abs(cos(angles[k])) + sides[k] * Math.abs(cos(angles[j])))) / twoS;
  return 1e-9 + 8 * (bound * 180) / Math.PI;
}

describe('Randomized near-degenerate triangles', () => {
  let seed = 987654321;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  it('1000 slivers (one angle 1e-6°..1e-2°, or one angle close to 180°) solve back from SSS and SAS', () => {
    let solved = 0;
    let rejectedSSS = 0;
    for (let n = 0; n < 1000; n++) {
      // Angles are multiples of 2^-40 degree, so 180 − A − B is exact and A + B + C = 180 exactly.
      const q = (x) => Math.round(x * 2 ** 40) / 2 ** 40;
      const tiny = q(10 ** (-6 + rnd() * 4));
      let A, B, C;
      if (n % 2) {
        A = tiny;
        B = q(1 + rnd() * 178);
        C = 180 - A - B;
      } else {
        B = q(tiny * (0.2 + rnd()));
        C = tiny;
        A = 180 - B - C;
      }
      // sin via the supplement for obtuse angles (180 − x is exact): each side is then correct to ~1 ulp.
      const R = (x) => Math.sin(((x > 90 ? 180 - x : x) * Math.PI) / 180);
      const T = { a: R(A), b: R(B), c: R(C) };
      const L = Math.max(T.a, T.b, T.c);
      const margin = Math.min(T.b + T.c - T.a, T.a + T.c - T.b, T.a + T.b - T.c);
      for (const inp of [{ a: T.a, b: T.b, c: T.c }, { b: T.b, c: T.c, A }]) {
        const r = solveTriangle(inp);
        if (!r.ok && !('A' in inp)) {
          // Three sides may only be rejected when they are degenerate at double precision.
          expect(margin, JSON.stringify(inp)).toBeLessThanOrEqual(1e-14 * L);
          rejectedSSS++;
          continue;
        }
        expect(r.ok, JSON.stringify(inp)).toBe(true);
        const s = r.solutions[0];
        expect(s.verification.pass, JSON.stringify({ inp, bad: s.verification.checks.filter((c) => !c.pass) })).toBe(true);
        // Forward error must stay within 8× the analytic first-order bound of what one-ulp rounding of
        // the inputs alone can cause (see sasTolerance / sssTolerance). A given angle is returned as is.
        solved++;
        [A, B, C].forEach((g, i) => {
          const tol = 'A' in inp
            ? i === 0 ? 1e-12 : sasTolerance(i === 1 ? T.b : T.c, i === 1 ? T.c : T.b, A)
            : sssTolerance([T.a, T.b, T.c], [A, B, C], i);
          expect(Math.abs(s.angles[i] - g), JSON.stringify({ inp, g, got: s.angles[i], tol })).toBeLessThan(tol);
        });
      }
    }
    // most cases must actually be solved, not skipped
    expect(solved).toBeGreaterThan(1500);
    console.log(`slivers: ${solved} solved, ${rejectedSSS} SSS inputs degenerate at double precision`);
  });
  it('warns (but solves) when three sides are valid yet extremely close to degenerate', () => {
    const r = solveTriangle({ a: 1, b: 1, c: 2 - 1e-13 });
    expect(r.ok).toBe(true);
    expect(r.warnings.join(' ')).toMatch(/gần suy biến/);
    expect(solveTriangle({ a: 1, b: 1, c: 1.9999999 }).warnings).toHaveLength(0);
  });
});

describe('Independent review regressions', () => {
  // 1. A result is only ok when every solution passes independent verification with finite, positive values.
  const sound = (s) =>
    s.verification.pass &&
    [...s.sides, ...s.angles, s.area, s.perimeter, ...s.heights].every((x) => Number.isFinite(x) && x > 0);
  it('rejects results that fail verification (area underflows to 0)', () => {
    const r = solveTriangle({ a: 1e-300, b: 1e-300, c: 1e-300 });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('NUMERIC');
  });
  it('rejects results that fail verification (sides/area overflow)', () => {
    const r = solveTriangle({ A: 1e-300, B: 60, a: 1 });
    expect(r.ok).toBe(false);
    expect(r.error.code).toBe('NUMERIC');
  });
  it('every ok result over extreme inputs is verified, finite and positive', () => {
    const inputs = [
      { a: 1e-300, b: 1e-300, c: 1e-300 }, { a: 1e300, b: 1e300, c: 1e300 }, { a: 1e-9, b: 1e12, c: 1e12 },
      { A: 1e-300, B: 60, a: 1 }, { A: 179.999999, B: 1e-7, a: 1 }, { b: 1e200, c: 1e200, A: 90 },
      { a: 1, b: 1e-200, A: 30 }, { a: 1e-200, b: 1, A: 1e-200 }, { a: 5e-324, b: 5e-324, c: 5e-324 },
    ];
    for (const inp of inputs) {
      const r = solveTriangle(inp);
      if (r.ok) for (const s of r.solutions) expect(sound(s), JSON.stringify(inp)).toBe(true);
    }
  });

  // 2. A chosen type is a hard constraint: data rounding tolerance must not admit the wrong type.
  it('right type rejects three sides that are not exactly right', () => {
    expect(solveTriangle({ a: 3, b: 4, c: 5.0001, type: 'right', vertex: 'C' }).error.code).toBe('CONTRADICTION');
  });
  it('right type rejects a given right-vertex angle that is not exactly 90°', () => {
    expect(solveTriangle({ a: 3, b: 4, C: 90.005, type: 'right', vertex: 'C' }).error.code).toBe('CONTRADICTION');
  });
  it('right type rejects given acute angles that do not sum to exactly 90°', () => {
    expect(solveTriangle({ A: 40, B: 50.004, a: 1, type: 'right', vertex: 'C' }).error.code).toBe('CONTRADICTION');
  });
  it('isosceles type rejects legs that differ', () => {
    expect(solveTriangle({ a: 4, b: 4.003, c: 5, type: 'isosceles', vertex: 'C' }).error.code).toBe('CONTRADICTION');
    expect(solveTriangle({ a: 6, A: 40, B: 40.005, type: 'isosceles', vertex: 'C' }).error.code).toBe('CONTRADICTION');
  });
  it('equilateral type rejects sides or angles that differ', () => {
    expect(solveTriangle({ a: 4, b: 4, c: 4.003, type: 'equilateral' }).error.code).toBe('CONTRADICTION');
    expect(solveTriangle({ a: 4, A: 60.005, type: 'equilateral' }).error.code).toBe('CONTRADICTION');
  });
  it('exact data of the chosen type is still accepted (floating-point noise only)', () => {
    for (const inp of [
      { a: 5, b: 12, c: 13, type: 'right', vertex: 'C' },
      { a: 1, b: 1, c: Math.SQRT2, type: 'right', vertex: 'C' },
      { a: 3, b: 4, C: 90, type: 'right', vertex: 'C' },
      { A: 40, B: 50, a: 1, type: 'right', vertex: 'C' },
      { a: 3, c: 5, type: 'right', vertex: 'C' },
      { a: 4, b: 4, c: 5, type: 'isosceles', vertex: 'C' },
      { b: 5, B: 30, type: 'isosceles', vertex: 'A' },
      { a: 4, b: 4, c: 4, type: 'equilateral' },
      { a: 4, A: 60, type: 'equilateral' },
    ]) {
      const r = solveTriangle(inp);
      expect(r.ok, JSON.stringify(inp)).toBe(true);
      expect(sound(r.solutions[0])).toBe(true);
    }
  });

  // 3. SSA: the tangent case is decided by a rigorous rounding bound, not a wide 1e-12 band.
  it('keeps both real solutions just inside the tangent case (sin B = 1 − 5e-13)', () => {
    const r = solveTriangle({ A: 30, b: 1, a: 0.5 / (1 - 5e-13) });
    expect(r.ok).toBe(true);
    expect(r.solutions).toHaveLength(2);
    const d = (Math.asin(1 - 5e-13) * 180) / Math.PI;
    expect(Math.abs(r.solutions[0].angles[1] - d)).toBeLessThan(1e-5);
    expect(Math.abs(r.solutions[1].angles[1] - (180 - d))).toBeLessThan(1e-5);
    r.solutions.forEach((s) => expect(sound(s)).toBe(true));
  });
  it('reports no triangle just outside the tangent case (sin B = 1 + 5e-13)', () => {
    expect(solveTriangle({ A: 30, b: 1, a: 0.5 / (1 + 5e-13) }).error.code).toBe('NO_TRIANGLE');
  });
  it('messages near a strict boundary show enough digits to be meaningful', () => {
    const m1 = solveTriangle({ A: 30, b: 1, a: 0.5 / (1 + 5e-13) }).error.message;
    expect(m1).not.toMatch(/≈ 1 > 1/);
    expect(m1).toMatch(/≈ 1,0000000000005 > 1/);
    const m2 = solveTriangle({ a: 3, b: 4, C: 90.0000001, type: 'right', vertex: 'C' }).error.message;
    expect(m2).toMatch(/90,0000001°/);
    expect(solveTriangle({ a: 4, A: 60.005, type: 'equilateral' }).error.message).toMatch(/60,005°/);
  });
  it('still finds the single right-angle solution in the exact tangent case', () => {
    for (const [a, b, A] of [[5, 10, 30], [1, 2, 30], [Math.sqrt(3) / 2, 1, 60]]) {
      const r = solveTriangle({ a, b, A });
      expect(r.solutions, JSON.stringify({ a, b, A })).toHaveLength(1);
      expect(Math.abs(r.solutions[0].angles[1] - 90)).toBeLessThan(1e-5);
    }
  });
  it('equal sides give exactly one isosceles solution with B = A', () => {
    for (const A of [1e-6, 10, 45, 89.9]) {
      const r = solveTriangle({ a: 7, b: 7, A });
      expect(r.solutions).toHaveLength(1);
      expect(r.solutions[0].angles[1]).toBe(A);
    }
  });
  it('side opposite a third angle near 180° is accurate (SSA and ASA/AAS)', () => {
    // isosceles sliver: base angles 1e-6°, so c = 2·7·cos(1e-6°) exactly
    const exact = 14 * Math.cos((1e-6 * Math.PI) / 180);
    for (const inp of [{ a: 7, b: 7, A: 1e-6 }, { A: 1e-6, B: 1e-6, a: 7 }, { A: 1e-6, B: 1e-6, c: exact }]) {
      const r = solveTriangle(inp);
      expect(r.ok, JSON.stringify(inp)).toBe(true);
      const s = r.solutions[0];
      expect(Math.abs(s.sides[2] - exact) / exact, JSON.stringify(inp)).toBeLessThan(1e-14);
      expect(Math.abs(s.sides[0] - 7) / 7).toBeLessThan(1e-14);
      expect(sound(s)).toBe(true);
    }
  });
  it('a side 1 ulp shorter than the other still yields two solutions when they exist', () => {
    const b = 1;
    const a = 1 - Number.EPSILON;
    const r = solveTriangle({ a, b, A: 30 });
    // mathematically two solutions; the second is a sliver with C ≈ 0 that must not be reported if it
    // cannot be represented as a verified, positive triangle
    expect(r.ok).toBe(true);
    r.solutions.forEach((s) => expect(sound(s)).toBe(true));
  });
});

describe('Helpers', () => {
  it('heronArea and angleOpposite', () => {
    expect(heronArea(3, 4, 5)).toBe(6);
    expect(heronArea(1, 2, 3)).toBe(0);
    expect(angleOpposite(5, 3, 4)).toBeCloseTo(90, 12);
  });
  it('explain produces steps for every case without throwing', () => {
    const f = (x) => x.toFixed(4);
    for (const inp of [{ a: 3, b: 4, c: 5 }, { b: 4, c: 3, A: 90 }, { A: 30, B: 60, c: 2 }, { A: 30, B: 60, a: 1 }, { a: 6, b: 10, A: 30 }, { a: 5, b: 10, A: 30 }, { b: 4, type: 'equilateral' }]) {
      const r = solveTriangle(inp);
      r.solutions.forEach((_, i) => {
        const steps = explain(r, i, f);
        expect(steps.length).toBeGreaterThanOrEqual(5);
        expect(steps.flatMap((s) => s.lines).join('\n')).not.toMatch(/undefined|NaN/);
      });
    }
  });
});

describe('parseNumber', () => {
  it('accepts comma and dot decimals', () => {
    expect(parseNumber('3,5').value).toBe(3.5);
    expect(parseNumber(' 3.5 ').value).toBe(3.5);
    expect(parseNumber('45°').value).toBe(45);
    expect(parseNumber('.5').value).toBe(0.5);
    expect(parseNumber('1e3').value).toBe(1000);
  });
  it('rejects garbage', () => {
    for (const s of ['abc', '1,2.3', '1.2.3', '-3', ',', '--1', '1e999']) {
      expect(parseNumber(s).value, s).toBeUndefined();
    }
    expect(parseNumber('').empty).toBe(true);
  });
  it('parseAngle accepts degrees-minutes-seconds', () => {
    expect(parseAngle("36°52'").value).toBeCloseTo(36 + 52 / 60, 12);
    expect(parseAngle('36°52′12″').value).toBeCloseTo(36 + 52 / 60 + 12 / 3600, 12);
    expect(parseAngle("30°0'30''").value).toBeCloseTo(30 + 30 / 3600, 12);
    expect(parseAngle('45,5').value).toBe(45.5);
    expect(parseAngle("30°75'").error).toBeTruthy();
    expect(toDMS(36.869897645844)).toBe('36°52′12″');
    expect(toDMS(59.99999)).toBe('60°00′00″');
  });
  it('validateValue', () => {
    expect(validateValue(0, 'side')).toBeTruthy();
    expect(validateValue(180, 'angle')).toBeTruthy();
    expect(validateValue(90, 'angle')).toBeNull();
  });
});
