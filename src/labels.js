// Screen-space placement of the triangle's labels. Pure geometry in pixels (y grows downwards), no DOM.
// Each label is a box { w, h }; it is pushed just far enough from the lines it belongs to that the box
// clears them, whatever the zoom, the text length or the shape of the triangle.

const GAP = 8; // pixels between a label box and the nearest line
const sub = (p, q) => ({ x: p.x - q.x, y: p.y - q.y });
const along = (p, d, t) => ({ x: p.x + d.x * t, y: p.y + d.y * t });
const dot = (p, q) => p.x * q.x + p.y * q.y;
const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
const unit = (p) => {
  const n = Math.hypot(p.x, p.y);
  return n > 1e-9 ? { x: p.x / n, y: p.y / n } : { x: 0, y: -1 };
};
/** Half size of the box measured along the unit direction d. */
const reach = (l, d) => (Math.abs(d.x) * l.w + Math.abs(d.y) * l.h) / 2;
/** Unit normal of line PQ pointing away from point `from`. */
const normalAway = (P, Q, from) => {
  const d = unit(sub(Q, P));
  const n = { x: -d.y, y: d.x };
  return dot(n, sub(from, P)) > 0 ? { x: -n.x, y: -n.y } : n;
};

const box = (l, c) => ({ x0: c.x - l.w / 2, x1: c.x + l.w / 2, y0: c.y - l.h / 2, y1: c.y + l.h / 2 });
const overlap = (a, b) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));

/** Length of segment PQ inside box b (Liang–Barsky clipping). */
export function crossing(b, P, Q) {
  const d = sub(Q, P);
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [[-d.x, P.x - b.x0], [d.x, b.x1 - P.x], [-d.y, P.y - b.y0], [d.y, b.y1 - P.y]]) {
    if (Math.abs(p) < 1e-12) {
      if (q < 0) return 0;
    } else if (p < 0) t0 = Math.max(t0, q / p);
    else t1 = Math.min(t1, q / p);
  }
  return t1 > t0 ? (t1 - t0) * Math.hypot(d.x, d.y) : 0;
}

/**
 * Position of an angle label at vertex P between the rays PQ and PR, short of the opposite side EF
 * (by default QR), or null when there is no room for it. `extra` moves it further from the vertex.
 */
export function insideAngle(l, P, Q, R, arcMid, E = Q, F = R, extra = 0) {
  const u = unit(sub(Q, P));
  const w = unit(sub(R, P));
  const bis = unit({ x: u.x + w.x, y: u.y + w.y });
  const half = Math.acos(Math.min(1, Math.max(-1, dot(u, w)))) / 2;
  const s = Math.sin(half);
  if (s < 1e-3) return null;
  const nQ = normalAway(P, Q, R);
  const nR = normalAway(P, R, Q);
  const d = Math.max(
    (reach(l, nQ) + GAP / 2) / s,
    (reach(l, nR) + GAP / 2) / s,
    Math.hypot(arcMid.x - P.x, arcMid.y - P.y) + reach(l, bis) + GAP / 2,
  ) + extra;
  const c = along(P, bis, d);
  // nearer to another corner it would read as that corner's angle
  const far = (V) => Math.hypot(c.x - V.x, c.y - V.y);
  if (far(P) > 0.9 * Math.min(far(E), far(F))) return null;
  const nOpp = normalAway(E, F, P);
  return dot(sub(E, c), nOpp) >= reach(l, nOpp) + GAP / 2 ? c : null;
}

/**
 * @param {object} o
 * @param {{x:number,y:number}[]} o.points  vertices A, B, C on screen
 * @param {{x:number,y:number}[]} o.arcs    middle of each angle arc
 * @param {{x:number,y:number}[]} o.feet    feet of the altitudes from A, B, C
 * @param {Record<'vertex'|'side'|'angle'|'height', {w:number,h:number}[]>} o.labels
 * @param {Record<'vertex'|'side'|'angle'|'height', boolean>} o.show
 * @param {{left:number,right:number,top:number,bottom:number}} o.bounds
 * @returns {{label:object, x:number, y:number}[]} centers of the visible labels
 */
export function placeLabels({ points, arcs, feet, labels, show, bounds }) {
  const placed = [];
  const clamp = (l, c) => ({
    x: Math.min(Math.max(c.x, bounds.left + l.w / 2), Math.max(bounds.right - l.w / 2, bounds.left + l.w / 2)),
    y: Math.min(Math.max(c.y, bounds.top + l.h / 2), Math.max(bounds.bottom - l.h / 2, bounds.top + l.h / 2)),
  });
  const lines = [0, 1, 2].map((i) => [points[(i + 1) % 3], points[(i + 2) % 3]]);
  if (show.height) [0, 1, 2].forEach((i) => lines.push([points[i], feet[i]]));
  /** Take the first candidate that hits no other label and no line, else the one that hits least. */
  const put = (label, candidates, keepInside = true) => {
    let best = null;
    for (const raw of candidates) {
      const c = keepInside ? clamp(label, raw) : raw;
      const b = box(label, c);
      const cost = placed.reduce((sum, p) => sum + overlap(b, p.box), 0) + lines.reduce((sum, [p, q]) => sum + 4 * crossing(b, p, q), 0) + Math.hypot(c.x - raw.x, c.y - raw.y);
      if (!best || cost < best.cost - 1e-6) best = { c, b, cost };
      if (cost === 0) break;
    }
    placed.push({ label, x: best.c.x, y: best.c.y, box: best.b });
  };
  const idx = [0, 1, 2];
  const next = (i) => [points[(i + 1) % 3], points[(i + 2) % 3]];
  // a vertex dragged off screen takes its letter with it, so only labels of visible vertices are kept inside
  const onScreen = (p) => p.x > bounds.left && p.x < bounds.right && p.y > bounds.top && p.y < bounds.bottom;
  const outward = idx.map((i) => {
    const [Q, R] = next(i);
    const u = unit(sub(Q, points[i]));
    const w = unit(sub(R, points[i]));
    return unit({ x: -u.x - w.x, y: -u.y - w.y });
  });

  if (show.vertex) {
    idx.forEach((i) => {
      const l = labels.vertex[i];
      put(l, [along(points[i], outward[i], reach(l, outward[i]) + GAP)], onScreen(points[i]));
    });
  }
  if (show.side) {
    idx.forEach((i) => {
      const [Q, R] = next(i);
      const l = labels.side[i];
      const n = normalAway(Q, R, points[i]);
      put(l, [0.5, 0.42, 0.58, 0.34, 0.66, 0.25, 0.75].map((t) => along(lerp(Q, R, t), n, reach(l, n) + GAP)), onScreen(lerp(Q, R, 0.5)));
    });
  }
  if (show.angle) {
    idx.forEach((i) => {
      const [Q, R] = next(i);
      const l = labels.angle[i];
      const fits = (q, r, extra) => insideAngle(l, points[i], q, r, arcs[i], Q, R, extra);
      // with the altitudes shown, prefer the room on either side of the one drawn from this vertex
      const F = feet[i];
      const footInside = show.height && dot(sub(F, Q), sub(F, R)) < 0;
      const inside = [...(footInside ? [fits(Q, F), fits(F, R)] : []), ...[0, 10, 20, 32].map((extra) => fits(Q, R, extra))].filter(Boolean);
      // no room inside a narrow or crowded corner: sit outside, just beyond the vertex letter
      const v = labels.vertex[i];
      const o = outward[i];
      const vc = along(points[i], o, reach(v, o) + GAP);
      const outside = [
        along(vc, o, reach(v, o) + reach(l, o) + 2),
        { x: vc.x, y: vc.y - (v.h + l.h) / 2 },
        { x: vc.x, y: vc.y + (v.h + l.h) / 2 },
        { x: vc.x + (v.w + l.w) / 2 + 4, y: vc.y },
        { x: vc.x - (v.w + l.w) / 2 - 4, y: vc.y },
      ];
      put(l, [...inside, ...outside], onScreen(points[i]));
    });
  }
  if (show.height) {
    idx.forEach((i) => {
      const P = points[i];
      const F = feet[i];
      const l = labels.height[i];
      const d = unit(sub(F, P));
      const n = { x: -d.y, y: d.x };
      const off = reach(l, n) + GAP / 2;
      const spots = [0, 14, 28].flatMap((extra) =>
        [0.5, 0.62, 0.38, 0.74, 0.26, 0.86].flatMap((t) => [along(lerp(P, F, t), n, off + extra), along(lerp(P, F, t), n, -off - extra)]));
      put(l, spots, onScreen(lerp(P, F, 0.5)));
    });
  }
  return placed;
}
