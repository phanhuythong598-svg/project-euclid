// Three.js viewer: a flat triangle lying on the ground plane (XZ), true proportions.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';

const WORLD = 10; // longest side is drawn this long (uniform scale: shape is unchanged)
const COLORS = {
  bg: 0x05080f,
  edge: 0x5ea2ff,
  glow: 0x2f7bff,
  face: 0x2f7bff,
  arc: 0x9cc3ff,
  height: 0x2dd4bf,
  grid: 0x1d2a44,
  gridMajor: 0x2b3d61,
};
const toWorld = (p, y = 0) => new THREE.Vector3(p.x, y, -p.y);
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/** Plane coordinates (normalized, centered) for a triangle given its sides and angles. */
export function layoutTriangle(sides, angles) {
  const [a, , c] = sides;
  const B = (angles[1] * Math.PI) / 180;
  const raw = [
    { x: c * Math.cos(B), y: c * Math.sin(B) }, // A
    { x: 0, y: 0 }, // B
    { x: a, y: 0 }, // C
  ];
  const k = WORLD / Math.max(...sides);
  const xs = raw.map((p) => p.x * k);
  const ys = raw.map((p) => p.y * k);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cy = (Math.min(...ys) + Math.max(...ys)) / 2;
  return { pts: raw.map((p, i) => new THREE.Vector2(xs[i] - cx, ys[i] - cy)), scale: k };
}

function niceStep(x) {
  const p = 10 ** Math.floor(Math.log10(x));
  const m = x / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

export function createViewer(container, { onGridStep } = {}) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'default' });
  } catch (e) {
    return null;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearColor(COLORS.bg, 1);
  container.appendChild(renderer.domElement);

  const labelRenderer = new CSS2DRenderer();
  labelRenderer.domElement.className = 'label-layer';
  container.appendChild(labelRenderer.domElement);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 0.7));
  const sun = new THREE.DirectionalLight(0xffffff, 1.2);
  sun.position.set(6, 14, 8);
  scene.add(sun);

  const persp = new THREE.PerspectiveCamera(40, 1, 0.1, 500);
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
    line.geometry.setPositions(points.flatMap((p) => [p.x, p.y, p.z]));
    if (line.material.dashed) line.computeLineDistances();
  };

  const faceGeo = new THREE.BufferGeometry();
  faceGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
  faceGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
  const face = new THREE.Mesh(
    faceGeo,
    new THREE.MeshStandardMaterial({
      color: COLORS.face, transparent: true, opacity: 0.16, side: THREE.DoubleSide,
      depthWrite: false, roughness: 0.6, metalness: 0.1, emissive: COLORS.face, emissiveIntensity: 0.12,
    }),
  );
  root.add(face);

  const glow = mkLine(lineMat(COLORS.glow, 9, { opacity: 0.16, depthWrite: false }));
  const edges = mkLine(lineMat(COLORS.edge, 2.6));
  const arcs = [0, 1, 2].map(() => mkLine(lineMat(COLORS.arc, 1.6, { opacity: 0.95 })));
  const heightGroup = new THREE.Group();
  root.add(heightGroup);
  const hMat = lineMat(COLORS.height, 1.6, { dashed: true, dashSize: 0.28, gapSize: 0.18, opacity: 0.95 });
  const hExtMat = lineMat(COLORS.height, 1.2, { dashed: true, dashSize: 0.12, gapSize: 0.16, opacity: 0.5 });
  const hMarkMat = lineMat(COLORS.height, 1.3, { opacity: 0.9 });
  const heights = [0, 1, 2].map(() => {
    const main = new Line2(new LineGeometry(), hMat);
    const ext = new Line2(new LineGeometry(), hExtMat);
    const mark = new Line2(new LineGeometry(), hMarkMat);
    [main, ext, mark].forEach((l) => { l.geometry.setPositions([0, 0, 0, 0, 0, 0]); heightGroup.add(l); });
    return { main, ext, mark };
  });

  const dotGeo = new THREE.SphereGeometry(0.13, 20, 14);
  const dotMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: COLORS.edge, emissiveIntensity: 0.6, roughness: 0.3 });
  const dots = [0, 1, 2].map(() => {
    const m = new THREE.Mesh(dotGeo, dotMat);
    root.add(m);
    return m;
  });

  const mkLabel = (cls) => {
    const el = document.createElement('div');
    el.className = `lbl ${cls}`;
    const o = new CSS2DObject(el);
    root.add(o);
    return o;
  };
  const vLabels = ['A', 'B', 'C'].map((n) => {
    const l = mkLabel('lbl-vertex');
    l.element.textContent = n;
    return l;
  });
  const sLabels = [0, 1, 2].map(() => mkLabel('lbl-side'));
  const aLabels = [0, 1, 2].map(() => mkLabel('lbl-angle'));
  const hLabels = [0, 1, 2].map(() => {
    const l = mkLabel('lbl-height');
    l.removeFromParent();
    heightGroup.add(l);
    return l;
  });

  // Grid (custom so its cell size is a "nice" number of real units).
  let grid = null;
  function buildGrid(stepWorld) {
    if (grid) {
      grid.geometry.dispose();
      scene.remove(grid);
    }
    const extent = WORLD * 2.2;
    const n = Math.ceil(extent / stepWorld);
    const pos = [];
    const col = [];
    const bg = new THREE.Color(COLORS.bg);
    const push = (x1, z1, x2, z2, major) => {
      const c = new THREE.Color(major ? COLORS.gridMajor : COLORS.grid);
      for (const [x, z] of [[x1, z1], [x2, z2]]) {
        pos.push(x, -0.002, z);
        const f = Math.min(1, Math.hypot(x, z) / (extent * 1.05)) ** 1.6;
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
    scene.add(grid);
  }

  // ---------- State ----------
  const state = {
    showGrid: true,
    showHeights: false,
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
    const n = Math.max(8, Math.ceil(Math.abs(d) * 24));
    const out = [];
    for (let i = 0; i <= n; i++) {
      const t = a0 + (d * i) / n;
      out.push(new THREE.Vector2(P.x + r * Math.cos(t), P.y + r * Math.sin(t)));
    }
    return out;
  }

  function applyGeometry(pts, angles) {
    const [A, B, C] = pts;
    const centroid = A.clone().add(B).add(C).divideScalar(3);
    const W = pts.map((p) => toWorld(p, 0.004));
    const fp = faceGeo.attributes.position;
    W.forEach((v, i) => fp.setXYZ(i, v.x, v.y, v.z));
    fp.needsUpdate = true;
    faceGeo.computeBoundingSphere();
    setLine(edges, [...W, W[0]]);
    setLine(glow, [...W, W[0]]);
    W.forEach((v, i) => dots[i].position.copy(v));

    for (let i = 0; i < 3; i++) {
      const P = pts[i];
      const Q = pts[(i + 1) % 3];
      const R = pts[(i + 2) % 3];
      const lenMin = Math.min(P.distanceTo(Q), P.distanceTo(R));
      const r = Math.min(0.24 * lenMin, 1.5);
      const ap = arcPoints(P, Q, R, angles[i], r);
      setLine(arcs[i], ap.map((p) => toWorld(p, 0.006)));
      // angle label along the bisector
      const bis = Q.clone().sub(P).normalize().add(R.clone().sub(P).normalize());
      if (bis.lengthSq() < 1e-12) bis.set(-(Q.y - P.y), Q.x - P.x);
      bis.normalize();
      // keep the label well inside the triangle: cap by the bisector's length to the opposite side
      const y = P.distanceTo(Q);
      const z = P.distanceTo(R);
      const bisLen = (2 * y * z * Math.cos((angles[i] * Math.PI) / 360)) / (y + z);
      aLabels[i].position.copy(toWorld(P.clone().addScaledVector(bis, Math.min(r + 0.75, Math.max(0.5 * bisLen, r * 1.1)))));
      // vertex label outward
      const out = P.clone().sub(centroid).normalize();
      vLabels[i].position.copy(toWorld(P.clone().addScaledVector(out, 0.7)));
      // side label (side i is opposite vertex i: between Q and R)
      const mid = Q.clone().add(R).multiplyScalar(0.5);
      const dir = R.clone().sub(Q);
      const nrm = new THREE.Vector2(-dir.y, dir.x).normalize();
      if (nrm.dot(mid.clone().sub(centroid)) < 0) nrm.negate();
      sLabels[i].position.copy(toWorld(mid.clone().addScaledVector(nrm, 0.6)));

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
      hLabels[i].position.copy(toWorld(P.clone().lerp(F, 0.6).addScaledVector(ud, 0.38)));
    }
  }

  function updateLabels(fmt) {
    if (!state.data) return;
    const { sides, angles, heights: hs } = state.data;
    for (let i = 0; i < 3; i++) {
      sLabels[i].element.textContent = `${'abc'[i]} = ${fmt(sides[i])}`;
      aLabels[i].element.textContent = `${fmt(angles[i])}°`;
      hLabels[i].element.innerHTML = `h<sub>${'abc'[i]}</sub>`;
      hLabels[i].element.title = `h${'abc'[i]} = ${fmt(hs[i])}`;
    }
    requestRender();
  }

  // ---------- Camera ----------
  const LABEL_MARGIN = 1.3; // world units kept around the triangle for vertex/side labels
  const PAD = { x: 24, y: 64 }; // screen pixels kept free for the overlay toolbars
  /** Half extents of the triangle's bounding box (points are centered on it). */
  function extents() {
    const pts = state.target || state.pts;
    if (!pts) return { hw: WORLD / 2, hh: WORLD / 3 };
    return { hw: Math.max(...pts.map((p) => Math.abs(p.x))), hh: Math.max(...pts.map((p) => Math.abs(p.y))) };
  }
  const viewDir = new THREE.Vector3(0.28, 1, 0.95).normalize();

  function size() {
    return { w: Math.max(1, container.clientWidth), h: Math.max(1, container.clientHeight) };
  }

  function updateOrthoFrustum() {
    const { w, h } = size();
    const { hw, hh } = extents();
    // world units per pixel so the labelled bounding box fits inside the free area
    const k = Math.max((2 * (hw + LABEL_MARGIN)) / Math.max(w - 2 * PAD.x, 80), (2 * (hh + LABEL_MARGIN)) / Math.max(h - 2 * PAD.y, 80));
    ortho.left = (-k * w) / 2;
    ortho.right = (k * w) / 2;
    ortho.top = (k * h) / 2;
    ortho.bottom = (-k * h) / 2;
    ortho.updateProjectionMatrix();
  }

  function fitPose() {
    if (mode === '2d') return { pos: new THREE.Vector3(0, 60, 0), target: new THREE.Vector3(), zoom: 1 };
    const { w, h } = size();
    const { hw, hh } = extents();
    // Project the labelled bounding box and binary-search the closest distance at which it fits.
    const ex = hw + LABEL_MARGIN;
    const ey = hh + LABEL_MARGIN;
    const corners = [[ex, ey], [-ex, ey], [ex, -ey], [-ex, -ey]].map(([x, y]) => new THREE.Vector3(x, 0, -y));
    const limX = Math.max(w - 2 * PAD.x, 80) / w;
    const limY = Math.max(h - 2 * PAD.y, 80) / h;
    const cam = persp.clone();
    cam.aspect = w / h;
    cam.updateProjectionMatrix();
    const fits = (d) => {
      cam.position.copy(viewDir).multiplyScalar(d);
      cam.lookAt(0, 0, 0);
      cam.updateMatrixWorld();
      return corners.every((c) => {
        const p = c.clone().project(cam);
        return Math.abs(p.x) <= limX && Math.abs(p.y) <= limY && p.z < 1;
      });
    };
    let lo = 1;
    let hi = 400;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    return { pos: viewDir.clone().multiplyScalar(hi), target: new THREE.Vector3(), zoom: 1 };
  }

  function makeControls() {
    if (controls) controls.dispose();
    controls = new OrbitControls(camera, labelRenderer.domElement);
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
    if (mode === '2d') updateOrthoFrustum();
    if (!animate) {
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
    renderer.render(scene, camera);
    labelRenderer.render(scene, camera);
    if (again) requestRender();
  }

  function resize() {
    const { w, h } = size();
    renderer.setSize(w, h);
    labelRenderer.setSize(w, h);
    persp.aspect = w / h;
    persp.updateProjectionMatrix();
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

  // ---------- Public API ----------
  return {
    setTriangle(data, fmt) {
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
      if (first || !state.pts) {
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
      state.anim = null;
      root.visible = false;
      requestRender();
    },
    get mode() {
      return mode;
    },
    setMode(m) {
      if (m === mode) return;
      mode = m;
      camera = m === '2d' ? ortho : persp;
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
      setCameraPose(fitPose(), true);
    },
    setShowHeights(v) {
      state.showHeights = v;
      heightGroup.visible = v;
      requestRender();
    },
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
  };
}
