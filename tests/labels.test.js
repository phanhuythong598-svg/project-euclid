import { describe, it, expect } from 'vitest';
import { placeLabels, crossing } from '../src/labels.js';

const bounds = { left: 0, right: 1000, top: 0, bottom: 800 };
const all = { vertex: true, side: true, angle: true, height: true };
const box = (p) => ({ x0: p.x - p.label.w / 2, x1: p.x + p.label.w / 2, y0: p.y - p.label.h / 2, y1: p.y + p.label.h / 2 });
const hit = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.01;
const labels = () => ({
  vertex: 'ABC'.split('').map((n) => ({ n, w: 18, h: 30 })),
  side: 'abc'.split('').map((n) => ({ n, w: 90, h: 24 })),
  angle: 'ABC'.split('').map((n) => ({ n: 'angle ' + n, w: 104, h: 21 })),
  height: 'abc'.split('').map((n) => ({ n: 'h' + n, w: 20, h: 22 })),
});
function scene([A, B, C], show) {
  const points = [A, B, C].map(([x, y]) => ({ x, y }));
  const arcs = [];
  const feet = [];
  points.forEach((P, i) => {
    const Q = points[(i + 1) % 3];
    const R = points[(i + 2) % 3];
    const q = Math.hypot(Q.x - P.x, Q.y - P.y);
    const r = Math.hypot(R.x - P.x, R.y - P.y);
    const b = { x: (Q.x - P.x) / q + (R.x - P.x) / r, y: (Q.y - P.y) / q + (R.y - P.y) / r };
    const n = Math.hypot(b.x, b.y);
    const rad = 0.24 * Math.min(q, r);
    arcs.push({ x: P.x + (b.x / n) * rad, y: P.y + (b.y / n) * rad });
    const d = { x: R.x - Q.x, y: R.y - Q.y };
    const t = ((P.x - Q.x) * d.x + (P.y - Q.y) * d.y) / (d.x * d.x + d.y * d.y);
    feet.push({ x: Q.x + t * d.x, y: Q.y + t * d.y });
  });
  return { points, placed: placeLabels({ points, arcs, feet, labels: labels(), show, bounds }) };
}
const SHAPES = {
  'right 3-4-5': [[800, 650], [200, 200], [200, 650]],
  equilateral: [[780, 650], [500, 165], [220, 650]],
  obtuse: [[850, 500], [100, 300], [400, 500]],
  'narrow corner': [[900, 420], [120, 380], [100, 440]],
};

describe('placeLabels', () => {
  for (const [name, pts] of Object.entries(SHAPES)) {
    it(`${name}: labels touch neither each other nor the sides, and stay in bounds`, () => {
      const { points, placed } = scene(pts, { ...all, height: false });
      expect(placed).toHaveLength(9);
      const boxes = placed.map(box);
      boxes.forEach((b, i) => {
        boxes.slice(i + 1).forEach((c) => expect(hit(b, c)).toBe(false));
        [0, 1, 2].forEach((k) => expect(crossing(b, points[k], points[(k + 1) % 3])).toBeLessThan(0.01));
        expect(b.x0 >= bounds.left && b.x1 <= bounds.right && b.y0 >= bounds.top && b.y1 <= bounds.bottom).toBe(true);
      });
    });
  }
  it('altitude labels do not cover other labels', () => {
    const { placed } = scene(SHAPES.equilateral, all);
    expect(placed).toHaveLength(12);
    const boxes = placed.map(box);
    boxes.forEach((b, i) => boxes.slice(i + 1).forEach((c) => expect(hit(b, c)).toBe(false)));
  });
  it('an angle label is always nearer to its own vertex than to the others', () => {
    for (const pts of [...Object.values(SHAPES), [[900, 420], [70, 330], [60, 420]]]) {
      const { points, placed } = scene(pts, all);
      placed.filter((p) => p.label.n.startsWith('angle')).forEach((p) => {
        const d = points.map((v) => Math.hypot(v.x - p.x, v.y - p.y));
        expect(d.indexOf(Math.min(...d))).toBe('ABC'.indexOf(p.label.n.at(-1)));
      });
    }
  });
  it('places only the kinds that are shown', () => {
    expect(scene(SHAPES.obtuse, { vertex: true, side: false, angle: false, height: false }).placed.map((p) => p.label.n)).toEqual(['A', 'B', 'C']);
  });
});
describe('crossing', () => {
  const b = { x0: 0, x1: 10, y0: 0, y1: 10 };
  it('measures the part of a segment inside a box', () => {
    expect(crossing(b, { x: -5, y: 5 }, { x: 15, y: 5 })).toBeCloseTo(10);
    expect(crossing(b, { x: -5, y: 20 }, { x: 15, y: 20 })).toBe(0);
  });
});
