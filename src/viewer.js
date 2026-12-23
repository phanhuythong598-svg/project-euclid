// Three.js viewer: a flat triangle lying on the ground plane (XZ), true proportions.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { placeLabels } from './labels.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';

const WORLD = 10; // longest side is drawn this long (uniform scale: shape is unchanged)
/** The figure's colours live in style.css (--fig-*), next to the rest of the palette. */
function readColors() {
  const css = getComputedStyle(document.documentElement);
  const v = (name) => css.getPropertyValue(`--${name}`).trim();
  return {
    bg: v('canvas'), edge: v('fig-edge'), angle: v('fig-angle'), sector: Number(v('fig-angle-fill')),
    face: [v('fig-face-far'), v('fig-face-near')], // the plate's top
    wall: [v('fig-wall-lit'), v('fig-wall-shade')], // the plate's sides
    height: v('fig-height'), grid: v('fig-grid'), gridMajor: v('fig-grid-major'), axis: v('fig-axis'),
    dot: v('fig-dot'), shadow: v('fig-shadow'), shadowOpacity: Number(v('fig-shadow-alpha')),
  };
}
const PLATE = 0.6; // thickness of the plate below the plane of the triangle
// orientation gizmo: x right, y into the drawing plane, z up (right-handed, math convention)
const AXES = [
  { name: 'x', dir: [1, 0, 0] },
  { name: 'y', dir: [0, 0, -1] },
  { name: 'z', dir: [0, 1, 0] },
];
const GIZMO = { size: 84, margin: 10, minWidth: 560, minHeight: 340 };
const ARC_SEGMENTS = 72;
const toWorld = (p, y = 0, out = new THREE.Vector3()) => out.set(p.x, y, -p.y);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Plane coordinates (normalized, centered) for a triangle given its sides and angles. */
// Side b (CA) is the horizontal base with B above it, as in the usual textbook drawing.
export function layoutTriangle(sides, angles) {
  const [a, b] = sides;
  const C = (angles[2] * Math.PI) / 180;
  const raw = [
    { x: b, y: 0 }, // A
    { x: a * Math.cos(C), y: a * Math.sin(C) }, // B
    { x: 0, y: 0 }, // C
  ];
  const k = WORLD / Math.max(...sides);
  const xs = raw.map((p) => p.x * k);
  const ys = raw.map((p) => p.y * k);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return { pts: raw.map((p, i) => new THREE.Vector2(xs[i] - cx, ys[i] - cy)), scale: k };
}

/** Foot of the altitude from P to line QR (may lie outside the segment). */
function altitudeFoot(P, Q, R) {
  const d = R.clone().sub(Q);
  return Q.clone().addScaledVector(d, P.clone().sub(Q).dot(d) / d.lengthSq());
}

function niceStep(x) {
  const p = 10 ** Math.floor(Math.log10(x));
  const m = x / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function createViewer(container, { onGridStep, insets } = {}) {
  let colors = readColors();
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
  } catch (e) {
    return null;
  }
  renderer.setClearColor(colors.bg, 1);
  container.appendChild(renderer.domElement);
  // the browser may take the graphics context away (phone switching apps) and give it back empty:
  // set the background again, upload the grid again and redraw
  renderer.domElement.addEventListener('webglcontextrestored', () => {
    resize();
    updateColors();
  });

  const labelLayer = document.createElement('div');
  labelLayer.className = 'label-layer';
  container.appendChild(labelLayer);

  const scene = new THREE.Scene();

  const persp = new THREE.PerspectiveCamera(24, 1, 0.1, 500); // narrow lens: right angles still look right in 3D
  const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 500);
  ortho.up.set(0, 0, -1); // top-down view: plane "up" (−Z) is screen up. Must be set before OrbitControls.
  let mode = '3d';
  let camera = persp;
  let controls = null;

  // ---------- Scene objects ----------
  const root = new THREE.Group();
  scene.add(root);
  const mats = [];
  const lineMat = (color, width, extra = {}) => {
    const m = new LineMaterial({ color, linewidth: width, transparent: true, ...extra });
    mats.push(m);
    return m;
  };
  const mkLine = (mat) => {
    const l = new Line2(new LineGeometry(), mat);
    l.geometry.setPositions([0, 0, 0, 0, 0, 0]);
    root.add(l);
    return l;
  };
  const setLine = (line, points) => {
    // The renderer keeps the segment count a Line2 geometry was first drawn with, so a line that
    // needs a different number of points gets a fresh geometry (else the extra segments are dropped).
    if (line.geometry.attributes.instanceStart?.count !== points.length - 1) {
      line.geometry.dispose();
      line.geometry = new LineGeometry();
    }
    line.geometry.setPositions(points.flatMap((p) => [p.x, p.y, p.z]));
    if (line.material.dashed) line.computeLineDistances();
  };

  const faceGeo = new THREE.BufferGeometry();
  faceGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  const flat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false });
  faceGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(9), 3));
  const face = new THREE.Mesh(faceGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
  root.add(face);

  // the plate's three side walls and its shadow on the grid (3D only: from above there is nothing to see)
  const solid = new THREE.Group();
  root.add(solid);
  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(54), 3));
  wallGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(54), 3));
  const walls = new THREE.Mesh(wallGeo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  walls.frustumCulled = false;
  solid.add(walls);
  const SHADOW = { px: 256, world: WORLD * 1.7 };
  const shadowCanvas = Object.assign(document.createElement('canvas'), { width: SHADOW.px, height: SHADOW.px });
  const shadowCtx = shadowCanvas.getContext('2d');
  const shadowTex = new THREE.CanvasTexture(shadowCanvas);
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(SHADOW.world, SHADOW.world),
    new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, color: colors.shadow, opacity: colors.shadowOpacity }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.set(0.1, -PLATE + 0.002, 0.38); // light from the upper left, behind
  shadow.renderOrder = -1;
  solid.add(shadow);
  /** Blurred triangle, painted white and tinted by the material. The blur is a canvas shadow cast by a shape drawn off the canvas (works in every browser). */
  function paintShadow(pts) {
    const k = SHADOW.px / SHADOW.world;
    const c = SHADOW.px / 2;
    const away = SHADOW.px * 4;
    shadowCtx.clearRect(0, 0, SHADOW.px, SHADOW.px);
    shadowCtx.shadowOffsetX = away;
    for (const [blur, alpha] of [[26, 0.55], [9, 0.45]]) {
      shadowCtx.shadowBlur = blur;
      shadowCtx.shadowColor = `rgba(255, 255, 255, ${alpha})`;
      shadowCtx.beginPath();
      pts.forEach((p) => shadowCtx.lineTo(c + p.x * k - away, c - p.y * k));
      shadowCtx.closePath();
      shadowCtx.fill();
    }
    shadowTex.needsUpdate = true;
  }
  const paint = (attr, i, hex) => {
    const c = new THREE.Color(hex);
    attr.setXYZ(i, c.r, c.g, c.b);
  };
  function buildPlate(pts) {
    const ys = pts.map((p) => p.y);
    const [y0, y1] = [Math.min(...ys), Math.max(...ys)];
    const far = new THREE.Color(colors.face[0]);
    const near = new THREE.Color(colors.face[1]);
    const fc = faceGeo.attributes.color;
    pts.forEach((p, i) => paint(fc, i, near.clone().lerp(far, (p.y - y0) / (y1 - y0 || 1))));
    fc.needsUpdate = true;
    const wp = wallGeo.attributes.position;
    const wc = wallGeo.attributes.color;
    const lit = new THREE.Color(colors.wall[0]);
    const dark = new THREE.Color(colors.wall[1]);
    for (let i = 0; i < 3; i++) {
      const P = pts[i];
      const Q = pts[(i + 1) % 3];
      const n = new THREE.Vector2(Q.y - P.y, P.x - Q.x).normalize(); // outward or inward: the shade only needs its axis
      const shade = dark.clone().lerp(lit, Math.abs(n.x) * 0.75);
      [[P, 0], [Q, 0], [Q, -PLATE], [P, 0], [Q, -PLATE], [P, -PLATE]].forEach(([p, y], k) => {
        wp.setXYZ(i * 6 + k, p.x, y, -p.y);
        paint(wc, i * 6 + k, shade);
      });
    }
    wp.needsUpdate = true;
    wc.needsUpdate = true;
    paintShadow(pts);
  }

  // filled angle sectors: a fan from the vertex through the points of its arc
  const sectors = [0, 1, 2].map(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((ARC_SEGMENTS + 2) * 3), 3));
    g.setIndex(Array.from({ length: ARC_SEGMENTS }, (_, k) => [0, k + 1, k + 2]).flat());
    const m = new THREE.Mesh(g, flat(colors.angle, colors.sector));
    m.frustumCulled = false;
    m.renderOrder = 1;
    root.add(m);
    return m;
  });
  const arcs = [0, 1, 2].map(() => mkLine(lineMat(colors.angle, 1.5)));
  const edges = [0, 1, 2].map(() => mkLine(lineMat(colors.edge, 2.6)));
  const heightGroup = new THREE.Group();
  root.add(heightGroup);
  const heights = [0, 1, 2].map(() => {
    const main = new Line2(new LineGeometry(), lineMat(colors.height, 1.5, { dashed: true, dashSize: 0.24, gapSize: 0.15 }));
    const ext = new Line2(new LineGeometry(), lineMat(colors.height, 1.3, { dashed: true, dashSize: 0.1, gapSize: 0.14, opacity: 0.6 }));
    const mark = new Line2(new LineGeometry(), lineMat(colors.height, 1.3));
    [main, ext, mark].forEach((l) => { l.geometry.setPositions([0, 0, 0, 0, 0, 0]); heightGroup.add(l); });
    return { main, ext, mark };
  });

  const dotGeo = new THREE.SphereGeometry(1, 20, 14);
  const dotMat = new THREE.MeshBasicMaterial({ color: colors.edge, depthTest: false });
  const coreMat = new THREE.MeshBasicMaterial({ color: colors.dot, depthTest: false });
  // a ring: blue disc with a light core
  const dots = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(dotGeo, dotMat);
    const core = new THREE.Mesh(dotGeo, coreMat);
    core.scale.setScalar(0.52);
    core.renderOrder = 5;
    m.renderOrder = 4;
    m.add(core);
    root.add(m);
    return m;
  });

  // Labels are HTML, positioned in screen pixels by placeLabels() so they never sit on the lines they name.
  const mkLabel = (kind) => {
    const el = document.createElement('div');
    el.className = `lbl lbl-${kind}`;
    labelLayer.appendChild(el);
    return { el, w: 0, h: 0 };
  };
  const labels = {
    vertex: ['A', 'B', 'C'].map((n) => {
      const l = mkLabel('vertex');
      l.el.textContent = n;
      return l;
    }),
    side: [0, 1, 2].map(() => mkLabel('side')),
    angle: [0, 1, 2].map(() => mkLabel('angle')),
    height: [0, 1, 2].map(() => mkLabel('height')),
  };
  const allLabels = Object.values(labels).flat();
  /** Read label sizes (after a change of text, font or visibility; never during animation). */
  function measureLabels() {
    const shown = allLabels.map((l) => l.el.style.display);
    allLabels.forEach((l) => (l.el.style.display = ''));
    allLabels.forEach((l) => {
      l.w = l.el.offsetWidth;
      l.h = l.el.offsetHeight;
    });
    allLabels.forEach((l, i) => (l.el.style.display = shown[i]));
  }
  /** Vertex dots keep the same size on screen at any zoom. */
  function scaleDots() {
    const { w, h } = size();
    const r = w < 600 ? 5 : 6.5;
    dots.forEach((d) => {
      const unitsPerPx = mode === '2d'
        ? (ortho.top - ortho.bottom) / ortho.zoom / h
        : (2 * d.position.distanceTo(camera.position) * Math.tan((persp.fov * Math.PI) / 360)) / persp.view.fullHeight;
      d.scale.setScalar(r * unitsPerPx);
    });
  }
  const projected = new THREE.Vector3();
  function layoutLabels() {
    const show = { vertex: state.has, side: state.has && state.showSides, angle: state.has && state.showAngles, height: state.has && state.showHeights };
    allLabels.forEach((l) => (l.el.style.display = 'none'));
    if (!state.has || !state.geo) return;
    const { w, h } = size();
    const px = (p) => {
      toWorld(p, 0, projected).project(camera);
      return { x: ((projected.x + 1) / 2) * w, y: ((1 - projected.y) / 2) * h };
    };
    const { top, bottom } = insets?.() ?? { top: 0, bottom: 0 };
    const placed = placeLabels({
      points: state.geo.pts.map(px),
      arcs: state.geo.arcMid.map(px),
      feet: state.geo.feet.map(px),
      labels,
      show,
      // keep labels off the toolbar while the figure is framed; a user-chosen view may go anywhere
      bounds: { left: 6, right: w - 6, top: state.userMoved ? 6 : top, bottom: h - (state.userMoved ? 6 : bottom) },
    });
    for (const { label, x, y } of placed) {
      label.el.style.display = '';
      label.el.style.transform = `translate(${(x - label.w / 2).toFixed(1)}px, ${(y - label.h / 2).toFixed(1)}px)`;
    }
  }

  // ---------- Axes gizmo (bottom-left corner, follows the camera's orientation) ----------
  const gScene = new THREE.Scene();
  const gCam = new THREE.OrthographicCamera(-1.2, 1.2, 1.2, -1.2, 0.1, 10);
  const gLabels = document.createElement('div');
  gLabels.className = 'gizmo';
  container.appendChild(gLabels);
  const yUp = new THREE.Vector3(0, 1, 0);
  const axisMat = new THREE.MeshBasicMaterial({ color: colors.axis });
  const gAxes = AXES.map((ax) => {
    const dir = new THREE.Vector3(...ax.dir);
    const mat = axisMat;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.78, 10), mat);
    shaft.position.copy(dir).multiplyScalar(0.39);
    shaft.quaternion.setFromUnitVectors(yUp, dir);
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.3, 14), mat);
    head.position.copy(dir).multiplyScalar(0.93);
    head.quaternion.setFromUnitVectors(yUp, dir);
    gScene.add(shaft, head);
    const el = document.createElement('span');
    el.textContent = ax.name;
    gLabels.appendChild(el);
    return { dir, el };
  });
  const gOrigin = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), axisMat);
  gScene.add(gOrigin);
  function gizmoFits() {
    const { w, h } = size();
    return w >= GIZMO.minWidth && h >= GIZMO.minHeight;
  }
  function gizmoVisible() {
    return state.has && gizmoFits();
  }
  function renderGizmo() {
    const on = gizmoVisible();
    gLabels.hidden = !on;
    if (!on) return;
    const { w, h } = size();
    const { size: gs, margin } = GIZMO;
    gCam.quaternion.copy(camera.quaternion);
    gCam.position.set(0, 0, 4).applyQuaternion(camera.quaternion);
    gCam.updateMatrixWorld();
    renderer.autoClear = false;
    renderer.setScissorTest(true);
    renderer.setScissor(margin, margin, gs, gs);
    renderer.setViewport(margin, margin, gs, gs);
    renderer.clearDepth();
    renderer.render(gScene, gCam);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, w, h);
    renderer.autoClear = true;
    const o = new THREE.Vector3().project(gCam);
    const tips = gAxes.map(({ dir }) => dir.clone().multiplyScalar(1.24).project(gCam));
    const reach = tips.map((p) => Math.hypot(p.x - o.x, p.y - o.y));
    gAxes.forEach(({ el }, i) => {
      const p = tips[i];
      el.style.left = `${margin + ((p.x + 1) / 2) * gs}px`;
      el.style.bottom = `${margin + ((p.y + 1) / 2) * gs}px`;
      // an axis pointing towards the viewer is too short to carry a letter
      el.style.opacity = reach[i] < 0.5 * Math.max(...reach) ? '0' : '1';
    });
  }

  // Grid (custom so its cell size is a "nice" number of real units).
  let grid = null;
  let gridStep = 1;
  /** In 3D the grid is the ground under the plate; seen from above (2D) it is in the plane of the triangle. */
  function placeGround() {
    if (grid) grid.position.y = mode === '3d' ? -PLATE : -0.02;
    solid.visible = mode === '3d';
  }
  function buildGrid(stepWorld) {
    gridStep = stepWorld;
    if (grid) {
      grid.geometry.dispose();
      grid.material.dispose();
      scene.remove(grid);
    }
    const extent = WORLD * 1.4;
    const n = Math.ceil(extent / stepWorld);
    const pos = [];
    const col = [];
    const bg = new THREE.Color(colors.bg);
    const push = (x1, z1, x2, z2, major) => {
      const c = new THREE.Color(major ? colors.gridMajor : colors.grid);
      for (const [x, z] of [[x1, z1], [x2, z2]]) {
        pos.push(x, 0, z);
        const f = THREE.MathUtils.smoothstep(Math.hypot(x, z), WORLD * 0.45, WORLD * 1.35);
        const cc = c.clone().lerp(bg, f);
        col.push(cc.r, cc.g, cc.b);
      }
    };
    for (let i = -n; i <= n; i++) {
      const t = i * stepWorld;
      const major = i % 5 === 0;
      // split each line in segments so the radial fade works
      for (let j = -n; j < n; j++) {
        push(t, j * stepWorld, t, (j + 1) * stepWorld, major);
        push(j * stepWorld, t, (j + 1) * stepWorld, t, major);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    grid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    grid.visible = state.showGrid;
    grid.renderOrder = -2;
    placeGround();
    scene.add(grid);
  }

  // ---------- State ----------
  const state = {
    showGrid: true,
    showHeights: false,
    showAngles: true,
    showSides: true,
    geo: null, // what the labels need: vertices, arc midpoints, altitude feet (plane points)
    pts: null, // current plane points (Vector2 ×3)
    data: null, // { sides, angles, heights }
    anim: null,
    camAnim: null,
    has: false,
    userMoved: false, // true once the user rotates, pans or zooms; cleared by every automatic fit
  };
  root.visible = false;
  buildGrid(1);

  // ---------- Geometry update ----------
  function arcPoints(P, Q, R, angleDeg, r) {
    const u = Q.clone().sub(P).normalize();
    const w = R.clone().sub(P).normalize();
    if (Math.abs(angleDeg - 90) < 1e-6) {
      const s = r * 0.62;
      return [P.clone().addScaledVector(u, s), P.clone().addScaledVector(u, s).addScaledVector(w, s), P.clone().addScaledVector(w, s)];
    }
    const a0 = Math.atan2(u.y, u.x);
    let d = Math.atan2(w.y, w.x) - a0;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    const n = ARC_SEGMENTS; // fixed count: no geometry swap while the triangle animates
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = a0 + (d * i) / n;
      out.push(new THREE.Vector2(P.x + r * Math.cos(t), P.y + r * Math.sin(t)));
    }
    return out;
  }

  function applyGeometry(pts, angles) {
    const geo = { pts, arcMid: [], feet: [] };
    const W = pts.map((p) => toWorld(p, 0.004));
    const fp = faceGeo.attributes.position;
    W.forEach((v, i) => fp.setXYZ(i, v.x, v.y, v.z));
    fp.needsUpdate = true;
    faceGeo.computeBoundingSphere();
    buildPlate(pts);
    W.forEach((v, i) => dots[i].position.copy(v));

    for (let i = 0; i < 3; i++) {
      const P = pts[i];
      const Q = pts[(i + 1) % 3];
      const R = pts[(i + 2) % 3];
      const lenMin = Math.min(P.distanceTo(Q), P.distanceTo(R));
      const r = Math.min(0.24 * lenMin, 1.5);
      const ap = arcPoints(P, Q, R, angles[i], r);
      const aw = ap.map((p) => toWorld(p, 0.006));
      setLine(arcs[i], aw);
      const sp = sectors[i].geometry.attributes.position;
      [toWorld(P, 0.005), ...aw].forEach((p, k) => sp.setXYZ(k, p.x, p.y, p.z));
      sp.needsUpdate = true;
      sectors[i].geometry.setDrawRange(0, (ap.length - 1) * 3);
      geo.arcMid.push(ap[Math.floor(ap.length / 2)]);
      // side i is opposite vertex i: between Q and R
      setLine(edges[i], [W[(i + 1) % 3], W[(i + 2) % 3]]);
      const dir = R.clone().sub(Q);

      // altitude from P to line QR
      const t = P.clone().sub(Q).dot(dir) / dir.lengthSq();
      const F = Q.clone().addScaledVector(dir, t);
      const h = heights[i];
      setLine(h.main, [toWorld(P, 0.01), toWorld(F, 0.01)]);
      h.ext.visible = t < 0 || t > 1;
      if (h.ext.visible) setLine(h.ext, [toWorld(t < 0 ? Q : R, 0.01), toWorld(F, 0.01)]);
      const ud = dir.clone().normalize().multiplyScalar(t > 0.5 ? -1 : 1);
      const up = P.clone().sub(F);
      const hl = up.length();
      up.normalize();
      const m = Math.min(0.32, 0.3 * hl, 0.3 * dir.length());
      h.mark.visible = hl > 1e-6;
      setLine(h.mark, [
        toWorld(F.clone().addScaledVector(ud, m), 0.01),
        toWorld(F.clone().addScaledVector(ud, m).addScaledVector(up, m), 0.01),
        toWorld(F.clone().addScaledVector(up, m), 0.01),
      ]);
      geo.feet.push(F);
    }
    state.geo = geo;
  }

  /** Label "<i>name</i> = value": "≈" when the shown value is rounded. fmt(x) → { text, approx }. */
  const setMathLabel = (el, name, x, fmt, unit = '') => {
    const p = fmt(x);
    const v = document.createElement('i');
    v.textContent = name;
    el.replaceChildren(v, ` ${p.approx ? '≈' : '='} ${p.text}${unit}`);
  };
  function updateLabels(fmt) {
    if (!state.data) return;
    const { sides, angles } = state.data;
    for (let i = 0; i < 3; i++) {
      setMathLabel(labels.side[i].el, 'abc'[i], sides[i], fmt);
      setMathLabel(labels.angle[i].el, 'ABC'[i], angles[i], fmt, '°');
      labels.height[i].el.innerHTML = `<i>h</i><sub><i>${'abc'[i]}</i></sub>`;
    }
    measureLabels();
    requestRender();
  }

  // ---------- Camera ----------
  /** Screen pixels kept free on each side of the triangle: toolbars plus room for the labels outside it. */
  function pads() {
    const r = insets?.() ?? { top: 0, bottom: 0 };
    const v = labels.vertex[0].h + 14;
    const s = state.showSides ? Math.max(...labels.side.map((l) => l.w)) + 18 : 0;
    const { w } = size();
    const air = w >= GIZMO.minWidth ? w * 0.1 : 0;
    // the axes sit in the bottom left corner: keep the figure above them
    const low = gizmoFits() ? Math.max(r.bottom + v, GIZMO.size + GIZMO.margin + v) : r.bottom + v;
    return { top: r.top + v, bottom: low, x: Math.max(air, Math.min(Math.max(s, labels.vertex[0].w + 20), w * 0.18)) };
  }
  /** Shift the perspective camera's principal point to the middle of the free area. */
  function applyViewOffset(cam, w, h) {
    const { top, bottom } = pads();
    const d = Math.round(bottom - top);
    const full = h + Math.abs(d);
    cam.aspect = w / full;
    cam.setViewOffset(w, full, 0, d > 0 ? d : 0, w, h);
    cam.updateProjectionMatrix();
  }
  /** Points to frame: the triangle (centered on its bounding box) and the feet of its visible altitudes, or a default area when there is none. */
  function framePoints() {
    const pts = state.target || state.pts;
    if (pts) return state.showHeights ? [...pts, ...pts.map((P, i) => altitudeFoot(P, pts[(i + 1) % 3], pts[(i + 2) % 3]))] : pts;
    return [new THREE.Vector2(WORLD / 2, WORLD / 3), new THREE.Vector2(-WORLD / 2, -WORLD / 3)];
  }
  const viewDir = new THREE.Vector3(0, 2.2, 1).normalize(); // from the front, ~66° above the plane: the plate shows its thickness, the shape stays close to true
  let fitDir = viewDir; // direction kept by automatic fits (window resized, sidebar opened…)

  function size() {
    return { w: Math.max(1, container.clientWidth), h: Math.max(1, container.clientHeight) };
  }

  function updateOrthoFrustum() {
    const { w, h } = size();
    const pts = framePoints();
    const { top, bottom, x } = pads();
    // world units per pixel so the triangle fits inside the free area
    const k = Math.max(
      (2 * Math.max(...pts.map((p) => Math.abs(p.x)))) / Math.max(w - 2 * x, 80),
      (2 * Math.max(...pts.map((p) => Math.abs(p.y)))) / Math.max(h - top - bottom, 80),
    );
    const yc = (h + top - bottom) / 2; // screen y (from the top) of the free area's centre
    ortho.left = (-k * w) / 2;
    ortho.right = (k * w) / 2;
    ortho.top = k * yc;
    ortho.bottom = -k * (h - yc);
    ortho.updateProjectionMatrix();
  }

  function fitPose(dir = fitDir) {
    if (mode === '2d') return { pos: new THREE.Vector3(0, 60, 0), target: new THREE.Vector3(), zoom: 1 };
    const { w, h } = size();
    // Project the vertices and binary-search the closest distance at which they fit.
    const corners = framePoints().map((p) => toWorld(p));
    const { top, bottom, x } = pads();
    const limX = Math.max(w - 2 * x, 80) / w;
    // NDC band of the free area (the principal point sits in its middle, see applyViewOffset)
    const yMax = 1 - (2 * top) / h;
    const yMin = -1 + (2 * bottom) / h;
    const cam = persp.clone();
    applyViewOffset(cam, w, h);
    const fits = (d) => {
      cam.position.copy(dir).multiplyScalar(d);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      return corners.every((c) => {
        const p = c.clone().project(cam);
        return Math.abs(p.x) <= limX && p.y <= yMax && p.y >= yMin && p.z < 1;
      });
    };
    let lo = 1;
    let hi = 400;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return { pos: dir.clone().multiplyScalar(hi), target: new THREE.Vector3(), zoom: 1 };
  }

  function makeControls() {
    if (controls) controls.dispose();
    controls = new OrbitControls(camera, labelLayer);
    controls.enableDamping = true;
    controls.dampingFactor = 0.12;
    controls.screenSpacePanning = true;
    controls.enableRotate = mode === '3d';
    if (mode === '3d') controls.maxPolarAngle = Math.PI * 0.49;
    controls.minDistance = 2;
    controls.maxDistance = 200;
    controls.minZoom = 0.15;
    controls.maxZoom = 20;
    controls.touches = mode === '3d'
      ? { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }
      : { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_PAN };
    controls.mouseButtons = mode === '3d'
      ? { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN }
      : { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.PAN };
    controls.addEventListener('change', requestRender);
    controls.addEventListener('start', () => {
      state.camAnim = null;
      state.userMoved = true;
    });
  }

  function setCameraPose(pose, animate) {
    state.userMoved = false;
    // use up what is left of a drag's inertia, or it would turn the camera away from the new pose
    controls.enableDamping = false;
    controls.update();
    controls.enableDamping = true;
    if (mode === '2d') updateOrthoFrustum();
    if (!animate || reducedMotion.matches) {
      state.camAnim = null;
      camera.position.copy(pose.pos);
      controls.target.copy(pose.target);
      if (mode === '2d') {
        ortho.zoom = 1;
        ortho.updateProjectionMatrix();
      }
      camera.lookAt(pose.target);
      controls.update();
      requestRender();
      return;
    }
    state.camAnim = {
      t0: performance.now(),
      dur: 650,
      fromPos: camera.position.clone(),
      toPos: pose.pos,
      fromTarget: controls.target.clone(),
      toTarget: pose.target,
      fromZoom: camera.zoom,
      toZoom: 1,
    };
    requestRender();
  }

  // ---------- Render loop (on demand: idle costs nothing on low-end devices) ----------
  let raf = 0;
  function requestRender() {
    if (!raf) raf = requestAnimationFrame(frame);
  }
  function frame(now) {
    raf = 0;
    let again = false;
    if (state.anim) {
      const a = state.anim;
      const t = Math.min(1, (now - a.t0) / a.dur);
      const e = ease(t);
      const pts = a.from.map((p, i) => p.clone().lerp(a.to[i], e));
      const ang = a.fromAng.map((g, i) => g + (a.toAng[i] - g) * e);
      applyGeometry(pts, t >= 1 ? a.toAng : ang);
      state.pts = pts;
      if (t >= 1) {
        state.anim = null;
        state.target = null;
      } else again = true;
    }
    if (state.camAnim) {
      const c = state.camAnim;
      const t = Math.min(1, (now - c.t0) / c.dur);
      const e = ease(t);
      if (t >= 1) {
        // land exactly on the fitted pose (lerp at 1 can be off by a few ulps)
        camera.position.copy(c.toPos);
        controls.target.copy(c.toTarget);
      } else {
        camera.position.lerpVectors(c.fromPos, c.toPos, e);
        controls.target.lerpVectors(c.fromTarget, c.toTarget, e);
      }
      if (mode === '2d') {
        ortho.zoom = c.fromZoom + (c.toZoom - c.fromZoom) * e;
        ortho.updateProjectionMatrix();
      }
      if (t >= 1) state.camAnim = null;
      else again = true;
    }
    if (controls.update()) again = true;
    scaleDots();
    renderer.render(scene, camera);
    renderGizmo();
    layoutLabels();
    if (again) requestRender();
  }

  function resize() {
    const { w, h } = size();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); // changes with the browser zoom
    renderer.setSize(w, h);
    measureLabels(); // label fonts depend on the screen width
    applyViewOffset(persp, w, h);
    updateOrthoFrustum();
    mats.forEach((m) => m.resolution.set(w, h));
    // New aspect ratio (rotation, fullscreen, window resize): keep the triangle framed unless the
    // user has chosen their own view.
    if (controls && !state.userMoved && !state.camAnim) setCameraPose(fitPose(), false);
    requestRender();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);

  makeControls();
  resize();
  setCameraPose(fitPose(), false);
  document.fonts?.ready.then(resize); // label sizes change once the web fonts arrive

  /** Call after the page's theme changed. */
  function updateColors() {
    colors = readColors();
    renderer.setClearColor(colors.bg, 1);
    shadow.material.color.set(colors.shadow);
    shadow.material.opacity = colors.shadowOpacity;
    coreMat.color.set(colors.dot);
    if (state.pts) buildPlate(state.pts);
    dotMat.color.set(colors.edge);
    axisMat.color.set(colors.axis);
    for (let i = 0; i < 3; i++) {
      sectors[i].material.opacity = colors.sector;
      edges[i].material.color.set(colors.edge);
      [sectors[i], arcs[i]].forEach((o) => o.material.color.set(colors.angle));
      Object.values(heights[i]).forEach((o) => o.material.color.set(colors.height));
    }
    buildGrid(gridStep);
    requestRender();
  }

  // ---------- Public API ----------
  return {
    setTriangle(data, fmt) {
      fitDir = viewDir;
      const { pts, scale } = layoutTriangle(data.sides, data.angles);
      const prevAng = state.data ? state.data.angles : data.angles;
      state.data = data;
      updateLabels(fmt);
      const step = niceStep(Math.max(...data.sides) / 8);
      buildGrid(step * scale);
      onGridStep?.(step);
      const first = !state.has;
      state.has = true;
      root.visible = true;
      heightGroup.visible = state.showHeights;
      state.target = pts;
      if (first || !state.pts || reducedMotion.matches) {
        state.anim = null;
        state.pts = pts;
        applyGeometry(pts, data.angles);
        state.target = null;
        setCameraPose(fitPose(), false);
      } else {
        state.anim = { t0: performance.now(), dur: 700, from: state.pts.map((p) => p.clone()), to: pts, fromAng: prevAng.slice(), toAng: data.angles.slice() };
        setCameraPose(fitPose(), true);
      }
      requestRender();
    },
    updateLabels,
    clear() {
      state.has = false;
      state.data = null;
      state.pts = null;
      state.geo = null;
      state.anim = null;
      state.target = null;
      root.visible = false;
      requestRender();
    },
    get mode() {
      return mode;
    },
    setMode(m) {
      if (m === mode) return;
      mode = m;
      fitDir = viewDir;
      camera = m === '2d' ? ortho : persp;
      placeGround();
      makeControls();
      setCameraPose(fitPose(), false);
    },
    zoom(factor) {
      state.camAnim = null;
      state.userMoved = true;
      if (mode === '2d') {
        ortho.zoom = THREE.MathUtils.clamp(ortho.zoom * factor, controls.minZoom, controls.maxZoom);
        ortho.updateProjectionMatrix();
      } else {
        const off = camera.position.clone().sub(controls.target);
        const d = THREE.MathUtils.clamp(off.length() / factor, controls.minDistance, controls.maxDistance);
        camera.position.copy(controls.target).addScaledVector(off.normalize(), d);
      }
      controls.update();
      requestRender();
    },
    resetView() {
      fitDir = viewDir;
      setCameraPose(fitPose(), true);
    },
    /** Frame the whole triangle again, keeping the current viewing direction (3D). */
    fitView() {
      fitDir = viewDir;
      if (mode === '3d') {
        const d = camera.position.clone().sub(controls.target);
        // looking from below the plane or straight along it: fall back to the default direction
        if (d.lengthSq() > 1e-9 && d.normalize().y > 0.05) fitDir = d;
      }
      setCameraPose(fitPose(), true);
    },
    setShowHeights(v) {
      state.showHeights = v;
      heightGroup.visible = v;
      if (!state.userMoved) setCameraPose(fitPose(), true); // altitudes of an obtuse triangle reach outside it
      requestRender();
    },
    /** Angle arcs, sectors and values. */
    setShowAngles(v) {
      state.showAngles = v;
      [...arcs, ...sectors].forEach((o) => (o.visible = v));
      requestRender();
    },
    /** Side lengths (the sides themselves always stay). */
    setShowSides(v) {
      state.showSides = v;
      requestRender();
    },
    updateColors,
    setShowGrid(v) {
      state.showGrid = v;
      if (grid) grid.visible = v;
      requestRender();
    },
    resize,
    /** Camera state, for automated tests. */
    cameraState() {
      return { pos: camera.position.toArray(), target: controls.target.toArray(), zoom: camera.zoom, mode };
    },
    /** Vertices A, B, C in viewer pixels (automated tests). */
    screenPoints() {
      const { w, h } = size();
      return dots.map((d) => {
        const p = d.position.clone().project(camera);
        return { x: ((p.x + 1) / 2) * w, y: ((1 - p.y) / 2) * h };
      });
    },
    /** Angle arcs: segments stored vs segments the renderer draws (automated tests). */
    arcState() {
      return arcs.map((l) => ({ segments: l.geometry.attributes.instanceStart.count, drawn: Math.min(l.geometry.instanceCount, l.geometry._maxInstanceCount ?? Infinity) }));
    },
  };
}
