import * as THREE from "../vendor/three.module.js";
import { OrbitControls } from "../vendor/addons/controls/OrbitControls.js";
import { layoutPositions } from "./layout.js";
import { fogTarget, stepFog, foggiestId, sourceLinks } from "./fog.js";

export const COLORS = {
  red: new THREE.Color("#F0505A"),
  yellow: new THREE.Color("#F2B33D"),
  green: new THREE.Color("#4FD08A"),
  term: new THREE.Color("#F4F1EC"),
  branch: new THREE.Color("#C9CED6"),
  source: new THREE.Color("#FFFFFF"),
  space: new THREE.Color("#232323"),
};
const ROUGHNESS = 0.45;
const MIST_COUNT = 230;
const MIST_OPACITY = 0.22;
const MIST_FALLOFF = 6;
const NEAR_PIECES = 4.2;
const SOURCE_SIZE = 0.09;
const DRIFT_RAD_PER_S = 0.02;
const SPLIT_MS = 600;
const GROW_MS = 800;
const PULSE_MS = 700;
const MOVE_MS = 600;
const FLY_MS = 1000;
export const SIZES = { term: 0.55, piece: 0.32, branch: 0.2 };

const LABEL_CSS = `
.map3d-labels {
  --map-label-text: #D8D8D8; --map-label-bg: #0B0B0B; --map-label-fog-bg: #F2C230; --map-label-fog-text: #111111;
  --map-label-focus: #F4F1EC; --map-label-pad-y: 2px; --map-label-pad-x: 6px; --map-label-radius: 2px;
  position: absolute; border-radius: inherit; pointer-events: none; overflow: hidden; }
.map3d-label {
  position: absolute; left: 0; top: 0; padding: var(--map-label-pad-y) var(--map-label-pad-x); border-radius: var(--map-label-radius);
  font: 500 10px/1.3 "JetBrains Mono", ui-monospace, SFMono-Regular, Consolas, monospace; letter-spacing: 0.04em;
  text-transform: uppercase; color: var(--map-label-text); background: var(--map-label-bg); white-space: nowrap;
  opacity: 0; transition: opacity 200ms ease; will-change: transform;
}
.map3d-label.is-visible { opacity: 1; }
.map3d-label:focus-visible { opacity: 1; outline: 2px solid var(--map-label-focus); outline-offset: 2px; }
.map3d-label.is-term { font-weight: 600; }
.map3d-label.is-foggiest { background: var(--map-label-fog-bg); color: var(--map-label-fog-text); font-weight: 600; }
@media (prefers-reduced-motion: reduce) { .map3d-label { transition: none; } }
`;

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function injectCss() {
  if (document.getElementById("map3d-css")) return;
  const style = document.createElement("style");
  style.id = "map3d-css";
  style.textContent = LABEL_CSS;
  document.head.append(style);
}

function puffTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(200,210,235,0.55)");
  grad.addColorStop(0.5, "rgba(170,180,210,0.2)");
  grad.addColorStop(1, "rgba(150,160,200,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function webglAvailable() {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

export function createMap(canvas, opts = {}) {
  const compact = !!opts.compact;
  const drift = opts.drift !== false;
  if (!webglAvailable()) throw new Error("WebGL unavailable");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  injectCss();

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(COLORS.space, 1);

  const scene = new THREE.Scene();
  scene.add(new THREE.HemisphereLight(0xffffff, 0x303030, 1.4));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(5, 10, 7);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(compact ? 50 : 45, 1, 0.1, 300);
  camera.position.set(0, compact ? 11 : 9, compact ? 17 : 19);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = compact ? 6 : 3;
  controls.maxDistance = 40;

  const root = new THREE.Group();
  scene.add(root);

  const edgeMat = new THREE.LineBasicMaterial({ color: 0xe8707a, transparent: true, opacity: 0.45, depthWrite: false });
  const edgeGeo = new THREE.BufferGeometry();
  let edgeCapacity = 0;
  const edges = new THREE.LineSegments(edgeGeo, edgeMat);
  root.add(edges);

  const faintMat = new THREE.LineBasicMaterial({ color: 0xc9ced6, transparent: true, opacity: 0.14, depthWrite: false });
  const faintGeo = new THREE.BufferGeometry();
  let faintCapacity = 0;
  root.add(new THREE.LineSegments(faintGeo, faintMat));

  const sphere = new THREE.SphereGeometry(1, 32, 16);
  const sourceMat = new THREE.MeshStandardMaterial({ color: COLORS.source, roughness: 0.6 });
  const sources = new Map();

  const ringMat = new THREE.MeshBasicMaterial({ color: COLORS.red, side: THREE.DoubleSide, transparent: true });
  const ring = new THREE.Mesh(new THREE.RingGeometry(1.5, 1.75, 48), ringMat);
  ring.visible = false;
  let foggiest = null;

  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const puff = puffTexture();
  const mist = [];
  const mistCenter = new THREE.Vector3();
  const mistSize = new THREE.Vector3(18, 8, 12);
  for (let i = 0; i < MIST_COUNT; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0xb8bec8, transparent: true, depthWrite: false, opacity: 0 }));
    s.scale.setScalar(3 + rand() * 4);
    s.userData = { u: [rand() - 0.5, rand() - 0.5, rand() - 0.5], ph: rand() * Math.PI * 2, sp: 0.1 + rand() * 0.15 };
    root.add(s);
    mist.push(s);
  }

  const overlay = document.createElement("div");
  overlay.className = "map3d-labels";
  const host = canvas.parentElement;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  host.append(overlay);

  const nodes = new Map();
  let lastChanged = null;
  let hovered = null;
  let focused = null;
  let pinned = null;
  let flight = null;

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    placeOverlay();
  }
  function placeOverlay() {
    const c = canvas.getBoundingClientRect();
    const hr = host.getBoundingClientRect();
    Object.assign(overlay.style, {
      left: `${c.left - hr.left - host.clientLeft + host.scrollLeft}px`,
      top: `${c.top - hr.top - host.clientTop + host.scrollTop}px`,
      width: `${c.width}px`,
      height: `${c.height}px`,
    });
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  const hostObserver = new ResizeObserver(placeOverlay);
  hostObserver.observe(host);
  resize();

  function makeNode(id, kind, label, color, from, now, fog) {
    const mat = new THREE.MeshStandardMaterial({ color, roughness: ROUGHNESS, transparent: true });
    const mesh = new THREE.Mesh(sphere, mat);
    mesh.userData.id = id;
    mesh.position.fromArray(from);
    root.add(mesh);
    const el = document.createElement("div");
    el.className = `map3d-label${kind === "term" ? " is-term" : ""}`;
    el.textContent = label;
    if (kind !== "term") {
      el.tabIndex = 0;
      el.addEventListener("focus", () => (focused = id));
      el.addEventListener("blur", () => focused === id && (focused = null));
      el.addEventListener("keydown", (e) => e.key === "Enter" && opts.onSelect?.(id));
    }
    overlay.append(el);
    return {
      id, kind, mesh, el, fog, fogTo: fog,
      color: color.clone(), fromColor: color.clone(), toColor: color.clone(), colorAt: now,
      from: from.slice(), to: from.slice(), moveAt: now, moveMs: 0,
      spawnAt: now, spawnMs: kind === "branch" ? GROW_MS : SPLIT_MS,
      pulseAt: -Infinity, parent: null,
    };
  }

  function retarget(node, to, ms, now) {
    if (node.to.every((v, i) => Math.abs(v - to[i]) < 1e-6)) return;
    node.from = node.mesh.position.toArray();
    node.to = to.slice();
    node.moveAt = now;
    node.moveMs = reduced ? 0 : ms;
  }

  function update(next) {
    const now = performance.now();
    const pos = layoutPositions(next);
    const seen = new Set();
    const termLabel = new Map((next.terms ?? []).map((t) => [t.id, t.term]));

    for (const [id, p] of pos) {
      const piece = next.pieces?.find((x) => x.id === id);
      const branch = !piece && next.branches?.find((x) => x.id === id);
      const kind = piece ? "piece" : branch ? "branch" : "term";
      const parentId = piece ? piece.termId : branch ? branch.targetPieceId : null;
      const color = piece ? COLORS[piece.state] ?? COLORS.red : kind === "term" ? COLORS.term : COLORS.branch;
      let node = nodes.get(id);
      if (!node) {
        const origin = parentId && nodes.get(parentId) ? nodes.get(parentId).mesh.position.toArray() : p;
        const label = piece ? piece.label : branch ? branch.title : termLabel.get(id) ?? "";
        node = makeNode(id, kind, label, color, origin, now, piece ? fogTarget(piece.state) : 0);
        nodes.set(id, node);
        retarget(node, p, node.spawnMs, now);
        if (reduced) node.spawnMs = 0;
        if (kind === "piece") lastChanged = id;
      } else {
        retarget(node, p, MOVE_MS, now);
        if (!node.toColor.equals(color)) {
          node.fromColor.copy(node.color);
          node.toColor.copy(color);
          node.colorAt = now;
          node.pulseAt = now;
          lastChanged = id;
        }
      }
      node.parent = parentId;
      node.fogTo = piece ? fogTarget(piece.state) : 0;
      seen.add(id);
    }
    for (const [id, node] of nodes) {
      if (seen.has(id)) continue;
      root.remove(node.mesh);
      node.mesh.material.dispose();
      node.el.remove();
      nodes.delete(id);
    }

    if (foggiest) nodes.get(foggiest)?.el.classList.remove("is-foggiest");
    foggiest = foggiestId(next);
    const fn = foggiest && nodes.get(foggiest);
    ring.removeFromParent();
    ring.visible = !!fn;
    if (fn) {
      fn.mesh.add(ring);
      fn.el.classList.add("is-foggiest");
    }

    const links = new Map();
    for (const { sourceId, pieceId } of sourceLinks(next)) {
      if (!nodes.has(pieceId)) continue;
      if (!links.has(sourceId)) links.set(sourceId, new Set());
      links.get(sourceId).add(pieceId);
    }
    for (const [id, src] of sources) {
      if (links.has(id)) continue;
      root.remove(src.mesh);
      sources.delete(id);
    }
    for (const [id, pieceIds] of links) {
      let src = sources.get(id);
      if (!src) {
        const mesh = new THREE.Mesh(sphere, sourceMat);
        mesh.scale.setScalar(SOURCE_SIZE);
        root.add(mesh);
        src = { mesh, offset: sourceOffset(id) };
        sources.set(id, src);
      }
      src.pieceIds = [...pieceIds];
    }

    const box = new THREE.Box3();
    for (const p of pos.values()) box.expandByPoint(new THREE.Vector3(...p));
    if (!box.isEmpty()) {
      box.getCenter(mistCenter);
      box.getSize(mistSize).addScalar(6);
    }
  }

  // Sources have no layout of their own, so a stable hash keeps each dot in the same spot beside its pieces.
  function sourceOffset(id) {
    let h = 0;
    for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const a = (h % 360) * (Math.PI / 180);
    const e = (((h >>> 9) % 100) / 100 - 0.5) * 1.6;
    return new THREE.Vector3(Math.cos(a) * 1.6, e, Math.sin(a) * 1.6);
  }

  function stepNode(node, now, dtMs) {
    const sp = node.spawnMs ? Math.min((now - node.spawnAt) / node.spawnMs, 1) : 1;
    const mv = node.moveMs ? Math.min((now - node.moveAt) / node.moveMs, 1) : 1;
    const k = easeOut(mv);
    node.mesh.position.set(
      node.from[0] + (node.to[0] - node.from[0]) * k,
      node.from[1] + (node.to[1] - node.from[1]) * k,
      node.from[2] + (node.to[2] - node.from[2]) * k,
    );
    const ct = reduced ? 1 : Math.min((now - node.colorAt) / PULSE_MS, 1);
    node.color.copy(node.fromColor).lerp(node.toColor, ct);
    node.mesh.material.color.copy(node.color);
    node.fog = stepFog(node.fog, node.fogTo, dtMs, reduced);
    node.mesh.material.opacity = 1 - node.fog * 0.55;
    node.el.style.filter = node.fog > 0.005 ? `blur(${(node.fog * 2.2).toFixed(2)}px)` : "";
    const pt = reduced ? 1 : (now - node.pulseAt) / PULSE_MS;
    const pulse = pt >= 0 && pt < 1 ? Math.sin(pt * Math.PI) * 0.7 : 0;
    node.mesh.scale.setScalar(SIZES[node.kind] * easeOut(sp) * (1 + pulse));
  }

  const pieceNodes = () => [...nodes.values()].filter((n) => n.kind === "piece");

  function writeEdges() {
    const pairs = [];
    for (const node of nodes.values()) {
      const parent = node.parent && nodes.get(node.parent);
      if (parent) pairs.push(parent.mesh.position, node.mesh.position);
    }
    const pieces = pieceNodes();
    for (let i = 0; i < pieces.length; i++) {
      for (let j = i + 1; j < pieces.length; j++) {
        const a = pieces[i].mesh.position;
        const b = pieces[j].mesh.position;
        if (a.distanceTo(b) < NEAR_PIECES) pairs.push(a, b);
      }
    }
    if (pairs.length > edgeCapacity) {
      edgeCapacity = Math.max(pairs.length * 2, 64);
      edgeGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(edgeCapacity * 3), 3));
    }
    const attr = edgeGeo.getAttribute("position");
    if (!attr) return;
    pairs.forEach((v, i) => attr.setXYZ(i, v.x, v.y, v.z));
    attr.needsUpdate = true;
    edgeGeo.setDrawRange(0, pairs.length);
    edgeGeo.computeBoundingSphere();
  }

  function writeSources() {
    const pairs = [];
    for (const src of sources.values()) {
      const ends = src.pieceIds.map((id) => nodes.get(id)?.mesh.position).filter(Boolean);
      src.mesh.position.set(0, 0, 0);
      for (const p of ends) src.mesh.position.add(p);
      if (ends.length) src.mesh.position.divideScalar(ends.length);
      src.mesh.position.add(src.offset);
      for (const p of ends) pairs.push(src.mesh.position, p);
    }
    if (pairs.length > faintCapacity) {
      faintCapacity = Math.max(pairs.length * 2, 64);
      faintGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(faintCapacity * 3), 3));
    }
    const attr = faintGeo.getAttribute("position");
    if (!attr) return;
    pairs.forEach((p, i) => attr.setXYZ(i, p.x, p.y, p.z));
    attr.needsUpdate = true;
    faintGeo.setDrawRange(0, pairs.length);
    faintGeo.computeBoundingSphere();
  }

  function writeMist(t) {
    const pieces = pieceNodes();
    const wob = reduced ? 0 : 1;
    for (const s of mist) {
      const { u, ph, sp } = s.userData;
      s.position.set(
        mistCenter.x + u[0] * mistSize.x + wob * Math.sin(t * sp + ph) * 1.2,
        mistCenter.y + u[1] * mistSize.y + wob * Math.sin(t * sp * 0.7 + ph) * 0.4,
        mistCenter.z + u[2] * mistSize.z + wob * Math.cos(t * sp + ph) * 1.2,
      );
      let sum = 0;
      let fog = 0;
      for (const n of pieces) {
        const w = Math.exp(-s.position.distanceToSquared(n.mesh.position) / MIST_FALLOFF);
        sum += w;
        fog += w * n.fog;
      }
      s.material.opacity = sum > 1e-6 ? (fog / sum) * Math.min(1, sum) * MIST_OPACITY : 0;
    }
  }

  function writeRing(t) {
    if (!ring.visible) return;
    ring.lookAt(camera.position);
    ringMat.opacity = reduced ? 1 : 0.5 + 0.5 * Math.sin(t * 4);
  }

  function fogCleared() {
    const pieces = pieceNodes();
    if (!pieces.length) return 0;
    return Math.round((pieces.reduce((a, n) => a + 1 - n.fog, 0) / pieces.length) * 100);
  }

  const v = new THREE.Vector3();
  function writeLabels() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    for (const node of nodes.values()) {
      const show = node.kind === "term" || !compact || node.id === hovered || node.id === focused || node.id === lastChanged;
      node.mesh.getWorldPosition(v).project(camera);
      const onScreen = v.z < 1 && Math.abs(v.x) <= 1.1 && Math.abs(v.y) <= 1.1;
      node.el.classList.toggle("is-visible", show && onScreen && node.mesh.scale.x > 0.05);
      if (!onScreen) continue;
      const x = ((v.x + 1) / 2) * w;
      const y = ((1 - v.y) / 2) * h;
      const lift = node.kind === "term" ? 26 : 18;
      node.el.style.transform = `translate(-50%, -100%) translate(${x.toFixed(1)}px, ${(y - lift).toFixed(1)}px)`;
    }
  }

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  function onPointerMove(e) {
    const r = canvas.getBoundingClientRect();
    pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects([...nodes.values()].map((n) => n.mesh), false)[0];
    hovered = hit ? hit.object.userData.id : null;
    canvas.style.cursor = hovered ? "pointer" : "";
  }
  function onPointerLeave() {
    hovered = null;
  }
  function pickAt(ndcX, ndcY) {
    pointer.set(ndcX, ndcY);
    raycaster.setFromCamera(pointer, camera);
    const hit = raycaster.intersectObjects([...nodes.values()].map((n) => n.mesh), false)[0];
    return hit ? hit.object.userData.id : null;
  }
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerleave", onPointerLeave);
  let downAt = null;
  canvas.addEventListener("pointerdown", (e) => (downAt = [e.clientX, e.clientY]));
  canvas.addEventListener("click", (e) => {
    const moved = downAt ? Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) : 0;
    if (moved <= 5 && hovered) opts.onSelect?.(hovered);
  });

  function stepFlight(now) {
    if (!flight) return;
    const t = flight.ms ? Math.min((now - flight.at) / flight.ms, 1) : 1;
    const k = easeInOut(t);
    if (flight.curve) {
      camera.position.copy(flight.curve.getPoint(k));
    } else {
      camera.position.lerpVectors(flight.fromPos, flight.toPos, k);
      controls.target.lerpVectors(flight.fromTarget, flight.toTarget, k);
    }
    if (t >= 1) flight = null;
  }

  function flyTo(id) {
    const node = nodes.get(id);
    if (!node) return;
    const target = node.mesh.getWorldPosition(new THREE.Vector3());
    const dir = camera.position.clone().sub(controls.target).normalize();
    flight = {
      at: performance.now(),
      ms: reduced ? 0 : FLY_MS,
      fromPos: camera.position.clone(),
      toPos: target.clone().addScaledVector(dir, node.kind === "term" ? 9 : 6),
      fromTarget: controls.target.clone(),
      toTarget: target,
    };
    pinned = id;
  }
  let userAt = -Infinity;
  controls.addEventListener("start", () => {
    pinned = null;
    userAt = performance.now();
  });

  const center = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  function autoFrame(dt) {
    if (!nodes.size) return;
    center.set(0, 0, 0);
    for (const node of nodes.values()) center.add(node.mesh.getWorldPosition(tmp));
    center.divideScalar(nodes.size);
    let radius = 0;
    for (const node of nodes.values()) radius = Math.max(radius, node.mesh.getWorldPosition(tmp).distanceTo(center));
    const k = Math.min(1, dt * 3);
    const shift = center.clone().sub(controls.target).multiplyScalar(k);
    controls.target.add(shift);
    camera.position.add(shift);
    const dir = camera.position.clone().sub(controls.target);
    const want = Math.max(9, radius * 2.6 + 5);
    dir.setLength(dir.length() + (want - dir.length()) * k);
    camera.position.copy(controls.target).add(dir);
  }

  function setCameraPath(points, durationMs) {
    if (!points?.length) return;
    const pts = points.map((p) => (Array.isArray(p) ? new THREE.Vector3(...p) : new THREE.Vector3(p.x, p.y, p.z)));
    if (pts.length === 1) pts.unshift(camera.position.clone());
    pinned = null;
    flight = { at: performance.now(), ms: reduced ? 0 : durationMs, curve: new THREE.CatmullRomCurve3(pts) };
  }

  function glideTo(from, target, ms) {
    pinned = "glide";
    flight = {
      at: performance.now(),
      ms: reduced ? 0 : ms,
      fromPos: camera.position.clone(),
      toPos: new THREE.Vector3(...from),
      fromTarget: controls.target.clone(),
      toTarget: new THREE.Vector3(...target),
    };
  }

  let last = performance.now();
  let raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (document.hidden || canvas.offsetParent === null) {
      last = now;
      return;
    }
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (drift && !reduced && !flight && !pinned) root.rotation.y += DRIFT_RAD_PER_S * dt;
    for (const node of nodes.values()) stepNode(node, now, dt * 1000);
    stepFlight(now);
    if (compact && !flight && !pinned && now - userAt > 4000) autoFrame(dt);
    if (flight) camera.lookAt(controls.target);
    else controls.update();
    writeEdges();
    writeSources();
    const t = now / 1000;
    writeMist(t);
    writeRing(t);
    renderer.render(scene, camera);
    writeLabels();
  }
  raf = requestAnimationFrame(frame);

  function dispose() {
    cancelAnimationFrame(raf);
    observer.disconnect();
    hostObserver.disconnect();
    canvas.removeEventListener("pointermove", onPointerMove);
    canvas.removeEventListener("pointerleave", onPointerLeave);
    controls.dispose();
    for (const node of nodes.values()) {
      node.mesh.material.dispose();
    }
    nodes.clear();
    sources.clear();
    for (const s of mist) s.material.dispose();
    sphere.dispose();
    sourceMat.dispose();
    ring.geometry.dispose();
    ringMat.dispose();
    puff.dispose();
    edgeGeo.dispose();
    edgeMat.dispose();
    faintGeo.dispose();
    faintMat.dispose();
    renderer.forceContextLoss();
    renderer.dispose();
    overlay.remove();
  }

  return { update, flyTo, setCameraPath, glideTo, pickAt, fogCleared, dispose };
}
