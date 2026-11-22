import * as THREE from "../vendor/three.module.js";
import { EffectComposer } from "../vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/addons/postprocessing/OutputPass.js";
import { OrbitControls } from "../vendor/addons/controls/OrbitControls.js";
import { layoutPositions } from "./layout.js";

export const COLORS = {
  red: new THREE.Color("#FF5A47"),
  yellow: new THREE.Color("#FFB547"),
  green: new THREE.Color("#5BE38A"),
  term: new THREE.Color("#B9C6FF"),
  branch: new THREE.Color("#8CAAFF"),
  space: new THREE.Color("#070A16"),
};
const GLOW = 1.6;
const BLOOM_STRENGTH = 1.1;
const DRIFT_RAD_PER_S = 0.02;
const SPLIT_MS = 600;
const GROW_MS = 800;
const PULSE_MS = 700;
const MOVE_MS = 600;
const FLY_MS = 1000;
const FPS_WINDOW_MS = 2000;
const FPS_MIN = 30;
export const SIZES = { term: 0.55, piece: 0.32, branch: 0.2 };

const LABEL_CSS = `
.map3d-labels {
  --map-label-text: #F3ECE3; --map-label-bg: rgba(7, 10, 22, 0.55); --map-label-edge: rgba(255, 255, 255, 0.18);
  --map-label-focus: rgba(140, 170, 255, 0.9); --map-label-pad-y: 3px; --map-label-pad-x: 8px;
  --map-label-radius: 999px; --map-label-blur: 8px;
  position: absolute; border-radius: inherit; pointer-events: none; overflow: hidden; }
.map3d-label {
  position: absolute; left: 0; top: 0; padding: var(--map-label-pad-y) var(--map-label-pad-x); border-radius: var(--map-label-radius);
  font: 500 11px/1.3 "Inter", system-ui, sans-serif; color: var(--map-label-text); white-space: nowrap;
  background: var(--map-label-bg); border: 1px solid var(--map-label-edge);
  backdrop-filter: blur(var(--map-label-blur)); -webkit-backdrop-filter: blur(var(--map-label-blur));
  opacity: 0; transition: opacity 200ms ease; will-change: transform;
}
.map3d-label.is-visible { opacity: 1; }
.map3d-label:focus-visible { opacity: 1; outline: 2px solid var(--map-label-focus); outline-offset: 2px; }
.map3d-label.is-term { font-weight: 600; font-size: 12px; }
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

function haloTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.35)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function starfield() {
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const count = 1400;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 40 + rand() * 60;
    const u = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * s * r, u * r, Math.sin(a) * s * r], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0x9fb0e0, size: 0.18, transparent: true, opacity: 0.55, depthWrite: false });
  return new THREE.Points(geo, mat);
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
  scene.fog = new THREE.FogExp2(COLORS.space, 0.018);
  const camera = new THREE.PerspectiveCamera(compact ? 50 : 45, 1, 0.1, 300);
  camera.position.set(0, compact ? 11 : 9, compact ? 17 : 19);

  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.enablePan = false;
  controls.minDistance = compact ? 6 : 3;
  controls.maxDistance = 40;

  const stars = starfield();
  scene.add(stars);
  const root = new THREE.Group();
  scene.add(root);

  const edgeMat = new THREE.LineBasicMaterial({ color: 0x8caaff, transparent: true, opacity: 0.25, depthWrite: false });
  const edgeGeo = new THREE.BufferGeometry();
  let edgeCapacity = 0;
  const edges = new THREE.LineSegments(edgeGeo, edgeMat);
  root.add(edges);

  const sphere = new THREE.SphereGeometry(1, 32, 16);
  const halo = haloTexture();

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_STRENGTH, 0.55, 0.12);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let bloomOn = true;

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
    composer.setSize(w, h);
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

  function makeNode(id, kind, label, color, from, now) {
    const mat = new THREE.MeshBasicMaterial({ color: color.clone().multiplyScalar(GLOW), toneMapped: false });
    const mesh = new THREE.Mesh(sphere, mat);
    mesh.userData.id = id;
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: halo, color, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    sprite.scale.setScalar(5);
    mesh.add(sprite);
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
      id, kind, mesh, el, sprite,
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
        node = makeNode(id, kind, label, color, origin, now);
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
      seen.add(id);
    }
    for (const [id, node] of nodes) {
      if (seen.has(id)) continue;
      root.remove(node.mesh);
      node.mesh.material.dispose();
      node.sprite.material.dispose();
      node.el.remove();
      nodes.delete(id);
    }
  }

  function stepNode(node, now) {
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
    node.mesh.material.color.copy(node.color).multiplyScalar(GLOW);
    node.sprite.material.color.copy(node.color);
    const pt = reduced ? 1 : (now - node.pulseAt) / PULSE_MS;
    const pulse = pt >= 0 && pt < 1 ? Math.sin(pt * Math.PI) * 0.7 : 0;
    node.mesh.scale.setScalar(SIZES[node.kind] * easeOut(sp) * (1 + pulse));
    node.sprite.material.opacity = 0.45 + pulse * 0.5;
  }

  function writeEdges() {
    const pairs = [];
    for (const node of nodes.values()) {
      const parent = node.parent && nodes.get(node.parent);
      if (parent) pairs.push(parent.mesh.position, node.mesh.position);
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

  let frames = 0;
  let windowStart = performance.now();
  let windowsSeen = 0;
  let slowWindows = 0;
  function checkFps(now) {
    if (!compact || !bloomOn) return;
    frames++;
    if (now - windowStart < FPS_WINDOW_MS) return;
    // The first window includes shader compile and startup jank, so it never counts.
    if (windowsSeen++ > 0) {
      slowWindows = (frames * 1000) / (now - windowStart) < FPS_MIN ? slowWindows + 1 : 0;
      if (slowWindows >= 2) bloomOn = false;
    }
    frames = 0;
    windowStart = now;
  }

  let last = performance.now();
  let raf = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (document.hidden || canvas.offsetParent === null) {
      last = now;
      windowStart = now;
      frames = 0;
      return;
    }
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (drift && !reduced && !flight && !pinned) root.rotation.y += DRIFT_RAD_PER_S * dt;
    stars.rotation.y += reduced ? 0 : DRIFT_RAD_PER_S * 0.3 * dt;
    for (const node of nodes.values()) stepNode(node, now);
    stepFlight(now);
    if (compact && !flight && !pinned && now - userAt > 4000) autoFrame(dt);
    if (flight) camera.lookAt(controls.target);
    else controls.update();
    writeEdges();
    if (bloomOn) composer.render();
    else renderer.render(scene, camera);
    writeLabels();
    checkFps(now);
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
      node.sprite.material.dispose();
    }
    nodes.clear();
    sphere.dispose();
    halo.dispose();
    edgeGeo.dispose();
    edgeMat.dispose();
    stars.geometry.dispose();
    stars.material.dispose();
    bloom.dispose();
    composer.dispose();
    renderer.dispose();
    overlay.remove();
  }

  return { update, flyTo, setCameraPath, glideTo, pickAt, dispose };
}
