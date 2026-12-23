import { describe, it, expect } from 'vitest';
import { formatNumber, makeFormatter } from '../src/format.js';
import { solveTriangle } from '../src/math/triangle.js';
import { explain } from '../src/math/explain.js';
import { frac, sqrt, sq, v, n, op, row, fn } from '../src/math/formula.js';

describe('formatNumber', () => {
  it('drops redundant trailing zeros and uses a decimal comma', () => {
    expect(formatNumber(5, 4)).toEqual({ text: '5', approx: false });
    expect(formatNumber(2.5, 4)).toEqual({ text: '2,5', approx: false });
    expect(formatNumber(36.86989764584402, 4)).toEqual({ text: '36,8699', approx: true });
    expect(formatNumber(36.86989764584402, 0)).toEqual({ text: '37', approx: true });
  });
  it('treats floating-point noise of an exact value as exact, real rounding as approximate', () => {
    expect(formatNumber(4.999999999999999, 4).approx).toBe(false);
    expect(formatNumber(5.00001, 4)).toEqual({ text: '5', approx: true });
    expect(formatNumber(0.1 + 0.2, 10)).toEqual({ text: '0,3', approx: false });
  });
  it('uses scientific notation for tiny and huge values, never shows −0', () => {
    expect(formatNumber(1.5e-8, 4)).toEqual({ text: '1,5·10⁻⁸', approx: false });
    expect(formatNumber(1.23456e-8, 2).text).toBe('1,23·10⁻⁸');
    expect(formatNumber(2e16, 4).text).toBe('2·10¹⁶');
    expect(formatNumber(-0.00001, 2).text).toBe('−1·10⁻⁵');
    expect(formatNumber(-0.25, 4).text).toBe('−0,25');
    expect(formatNumber(Infinity, 4).text).toBe('—');
  });
  it('makeFormatter exposes text and relation sign', () => {
    const f = makeFormatter(4);
    expect(f(Math.SQRT2)).toBe('1,4142');
    expect(f.rel(Math.SQRT2)).toBe('≈');
    expect(f.rel(3)).toBe('=');
  });
});

describe('formula builder', () => {
  it('produces MathML and a readable text twin', () => {
    const x = row(v('c'), op('='), sqrt(row(sq(n('3')), op('+'), sq(n('4')))));
    expect(x.t).toBe('c = √(3² + 4²)');
    expect(x.m).toContain('<msqrt>');
    expect(fn('arcsin', frac(n('3'), n('5'))).t).toBe('arcsin(3/5)');
    expect(fn('sin', v('A')).t).toBe('sin A');
    expect(row(v('a'), op('<'), n('1')).m).toContain('&lt;');
  });
});

describe('rounding sign at high precision', () => {
  it('√39 shown with 10 decimals is rounded, floating-point noise around 5 is not', () => {
    expect(formatNumber(Math.sqrt(39), 10)).toEqual({ text: '6,2449979984', approx: true });
    expect(formatNumber(4.999999999999999, 10)).toEqual({ text: '5', approx: false });
  });
});

describe('explain (structured steps)', () => {
  const f = makeFormatter(4);
  const all = (steps) => steps.flatMap((s) => s.lines).join('\n');
  it('right triangle from two legs uses Pythagoras and matches the solver', () => {
    const r = solveTriangle({ a: 3, b: 4, type: 'right', vertex: 'C' });
    const t = all(explain(r, 0, f));
    expect(t).toContain('c = √(a² + b²)');
    expect(t).toContain('= √(3² + 4²) = √25 = 5');
    expect(t).toContain('A = arcsin(a/c) = arcsin(3/5) ≈ 36,8699°');
    expect(t).toContain('B = 90° − A ≈ 53,1301°');
    expect(t).toContain('S = 6, P = 12');
  });
  it('every formula is valid MathML-ish markup and every case explains without NaN', () => {
    for (const inp of [{ a: 3, b: 4, c: 5 }, { b: 7, c: 5, A: 60 }, { A: 45, B: 75, c: 10 }, { A: 40, B: 65, a: 8 }, { a: 6, b: 10, A: 30 }, { a: 5, b: 10, A: 30 }, { a: 5, type: 'equilateral' }, { a: 11, b: 6, c: 7 }]) {
      const r = solveTriangle(inp);
      r.solutions.forEach((_, i) => {
        const steps = explain(r, i, f);
        expect(steps.at(-2).title).toBe('Kết luận');
        expect(all(steps)).not.toMatch(/undefined|NaN|null/);
        // the short version: every computing step carries its result, and it is the one the formulas end with
        steps.filter((s) => /^Tính/.test(s.title)).forEach((s) => expect(s.result?.t).toBeTruthy());
        steps.filter((s) => /^Tính (góc|cạnh|chu vi|diện tích)/.test(s.title)).forEach((s) => expect(s.math.at(-1).t.endsWith(s.result.t.split(/ [=≈] /).at(-1))).toBe(true));
        steps.flatMap((s) => [...s.math, ...(s.result ? [s.result] : [])]).forEach((m) => {
          expect(m.m.match(/<m[a-z]+[ >]/g).length).toBe(m.m.match(/<\/m[a-z]+>/g).length);
        });
      });
    }
  });
  it('SSA explains both branches and which solution is shown', () => {
    const r = solveTriangle({ a: 6, b: 10, A: 30 });
    const t = all(explain(r, 1, f));
    expect(t).toContain('hai khả năng');
    expect(t).toContain('Đang xem nghiệm 2');
  });
});

import { parseImportText } from '../src/importer.js';
describe('parseImportText', () => {
  it('reads an exported data line, keeping decimal commas', () => {
    const r = parseImportText('EUCLID — Kết quả\nDữ kiện: a = 3,5; B = 36°52\'; loại = vuông tại C\nCạnh: a = 3,5; b ≈ 4\n');
    expect(r).toEqual({ ok: true, values: { a: '3,5', B: "36°52'" }, type: 'right', vertex: 'C' });
  });
  it('reads a hand-written list and ignores other text', () => {
    expect(parseImportText('Bài 3:\na = 5\nb = 12\nC = 90')).toEqual({ ok: true, values: { a: '5', b: '12', C: '90' }, type: 'any', vertex: undefined });
  });
  it('rejects invalid, duplicate or missing data with a message', () => {
    expect(parseImportText('a = abc').ok).toBe(false);
    expect(parseImportText('a = 3\na = 4').error).toContain('hai lần');
    expect(parseImportText('A = 200').error).toContain('Góc A');
    expect(parseImportText('loại = cân\na = 3').error).toContain('Thiếu đỉnh');
    expect(parseImportText('xin chào').error).toContain('Không tìm thấy');
  });
});
