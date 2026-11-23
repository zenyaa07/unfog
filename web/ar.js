import * as THREE from "./vendor/three.module.js";
import { buildEngine } from "./lib/engine3d.js";
import { PARTS, partFor } from "./lib/engine_parts.js";
import { lastClearedAt, returnedFog, nowFor, recallSteps } from "./lib/fog_return.js";
import { loadDemoBundle } from "./demo_session.js";

// Set either to false first if the tablet drops below about 30 fps.
const USE_ENV = true;
const USE_SHADOW = true;

const ENGINE_SCALE = 0.075;
const LIFT = 0.08;
const SLIDE_M = 0.25;
const SLIDE_MS = 450;
const PAUSE_MS = 3000;
const FOG_MS = 700;
const FAN_SPEED = 0.15;
const RING_RADIUS = 0.75;
const OPEN_MS = 250;
const SHOW_MS = 4000;
const CLOSE_MS = 250;
const CARD_W = 0.24;
const CARD_LIFT = 0.12;

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const enterBtn = $("enter");
const overlay = $("overlay");
const caption = $("caption");

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 20);

const reticle = new THREE.Mesh(
  new THREE.RingGeometry(0.04, 0.05, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xffffff }),
);
reticle.matrixAutoUpdate = false;
reticle.visible = false;
scene.add(reticle);

const anchor = new THREE.Group();
anchor.visible = false;
scene.add(anchor);

const engine = buildEngine(THREE, { envMap: USE_ENV ? studioEnv() : null });
engine.group.scale.setScalar(ENGINE_SCALE);
engine.group.position.y = LIFT;
engine.setFanSpeed(FAN_SPEED);
anchor.add(engine.group);
scene.add(...engine.lights);
if (USE_SHADOW) anchor.add(softShadow());

const raycaster = new THREE.Raycaster();
const rayMatrix = new THREE.Matrix4();
const controller = renderer.xr.getController(0);
scene.add(controller);

const fog = new Map(PARTS.map((p) => [p, 1]));
const pieceFor = new Map();
const tweens = [];
let session = null;
let audio = {};
let hitTestSource = null;
let card = null;
let busy = false;
let last = 0;

function studioEnv() {
  const room = new THREE.Scene();
  room.background = new THREE.Color(0x30343c);
  const panel = (w, h, x, y, z, v) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(6, 2, 0, 5, 0, 4);
  panel(3, 3, 5, 1, 2, 2);
  panel(3, 3, -5, 1, -2, 1.2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(room, 0.04).texture;
  pmrem.dispose();
  return env;
}

function softShadow() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(0,0,0,0.45)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(0.42, 0.16).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  plane.position.y = 0.002;
  return plane;
}

function tween(ms, fn) {
  return new Promise((resolve) => tweens.push({ start: performance.now(), ms, fn, resolve }));
}

function runTweens(now) {
  for (let i = tweens.length - 1; i >= 0; i--) {
    const tw = tweens[i];
    const t = Math.min(1, (now - tw.start) / tw.ms);
    tw.fn(t * t * (3 - 2 * t), t);
    if (t >= 1) {
      tweens.splice(i, 1);
      tw.resolve();
    }
  }
}

function textTexture(text) {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 320;
  const g = c.getContext("2d");
  g.fillStyle = "rgba(7, 10, 22, 0.85)";
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = "#F3ECE3";
  g.font = "500 44px Inter, system-ui, sans-serif";
  const lines = [];
  let line = "";
  for (const w of text.split(/\s+/)) {
    const next = line ? `${line} ${w}` : w;
    if (line && g.measureText(next).width > c.width - 80) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  if (lines.length > 3) lines.splice(2, lines.length, `${lines[2]}...`);
  lines.forEach((l, i) => g.fillText(l, 40, 90 + i * 80));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: c.width / c.height };
}

function openCard(part, text) {
  if (card || !text) return;
  const loaded = textTexture(text);
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(CARD_W, CARD_W / loaded.aspect),
    new THREE.MeshBasicMaterial({ map: loaded.tex, transparent: true, side: THREE.DoubleSide }),
  );
  plane.position.copy(engine.parts.get(part).getWorldPosition(new THREE.Vector3())).y += CARD_LIFT;
  plane.scale.setScalar(0.001);
  scene.add(plane);
  card = { plane, start: performance.now() };
}

function updateCard(now, viewer) {
  if (!card) return;
  const t = now - card.start;
  const s = t < OPEN_MS ? t / OPEN_MS : t < OPEN_MS + SHOW_MS ? 1 : 1 - (t - OPEN_MS - SHOW_MS) / CLOSE_MS;
  card.plane.scale.setScalar(Math.max(0.001, s));
  card.plane.lookAt(viewer.position);
  if (t >= OPEN_MS + SHOW_MS + CLOSE_MS) {
    scene.remove(card.plane);
    card.plane.geometry.dispose();
    card.plane.material.map.dispose();
    card.plane.material.dispose();
    card = null;
  }
}

function playClip(url) {
  if (!url) return Promise.resolve();
  return new Promise((resolve) => {
    const clip = new Audio(url);
    clip.addEventListener("ended", resolve, { once: true });
    clip.addEventListener("error", resolve, { once: true });
    clip.play().catch(resolve);
  });
}

async function recall(part) {
  busy = true;
  const node = engine.parts.get(part);
  const home = node.position.x;
  const out = (PARTS.indexOf(part) < (PARTS.length - 1) / 2 ? -1 : 1) * (SLIDE_M / ENGINE_SCALE);
  await tween(SLIDE_MS, (e) => (node.position.x = home + out * e));

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(RING_RADIUS, 0.02, 8, 64).rotateY(Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true }),
  );
  node.add(ring);
  await tween(PAUSE_MS, (_, t) => {
    const pulse = 0.5 + 0.5 * Math.sin(t * PAUSE_MS * 0.004);
    ring.scale.setScalar(1 + 0.08 * pulse);
    ring.material.opacity = 0.35 + 0.45 * pulse;
  });
  node.remove(ring);
  ring.geometry.dispose();
  ring.material.dispose();

  const piece = pieceFor.get(part);
  if (piece) await playClip(audio[recallSteps(piece, session).audioKey]);

  const from = fog.get(part);
  await tween(FOG_MS, (e) => engine.setFog(part, from * (1 - e)));
  fog.set(part, 0);
  await tween(SLIDE_MS, (e) => (node.position.x = home + out * (1 - e)));
  busy = false;
}

function partHit() {
  rayMatrix.identity().extractRotation(controller.matrixWorld);
  raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
  raycaster.ray.direction.set(0, 0, -1).applyMatrix4(rayMatrix);
  const roots = new Map([...engine.parts].map(([part, g]) => [g, part]));
  for (const hit of raycaster.intersectObjects([...roots.keys()], true)) {
    for (let o = hit.object; o; o = o.parent) if (roots.has(o)) return roots.get(o);
  }
  return null;
}

function onSelect() {
  if (!anchor.visible) {
    if (!reticle.visible) return;
    anchor.position.setFromMatrixPosition(reticle.matrix);
    anchor.visible = true;
    reticle.visible = false;
    caption.textContent = "Tap a part to bring it back.";
    return;
  }
  if (busy) return;
  const part = partHit();
  if (!part) return;
  if (fog.get(part) > 0) recall(part);
  else openCard(part, pieceFor.has(part) ? recallSteps(pieceFor.get(part), session).sentence : null);
}

function onFrame(now, frame) {
  const viewer = renderer.xr.getCamera();
  if (hitTestSource && !anchor.visible) {
    const hit = frame.getHitTestResults(hitTestSource)[0];
    reticle.visible = !!hit;
    if (hit) reticle.matrix.fromArray(hit.getPose(renderer.xr.getReferenceSpace()).transform.matrix);
  }
  if (anchor.visible) engine.tick(last ? Math.min(100, now - last) : 0);
  last = now;
  runTweens(performance.now());
  updateCard(now, viewer);
  renderer.render(scene, camera);
}

async function enterAr() {
  const xrSession = await navigator.xr.requestSession("immersive-ar", {
    requiredFeatures: ["hit-test"],
    optionalFeatures: ["dom-overlay", "depth-sensing"],
    domOverlay: { root: overlay },
    depthSensing: { usagePreference: ["gpu-optimized", "cpu-optimized"], dataFormatPreference: ["luminance-alpha", "float32"] },
  });
  renderer.xr.setReferenceSpaceType("local");
  await renderer.xr.setSession(xrSession);
  overlay.hidden = false;
  // three r170 occludes on its own when gpu-optimized depth is active.
  if (!renderer.xr.hasDepthSensing()) console.debug("[unfog]", "depth sensing inactive, no occlusion");
  const viewerSpace = await xrSession.requestReferenceSpace("viewer");
  hitTestSource = await xrSession.requestHitTestSource({ space: viewerSpace });
  xrSession.addEventListener("select", onSelect);
  xrSession.addEventListener("end", () => {
    overlay.hidden = true;
    hitTestSource = null;
    anchor.visible = false;
    reticle.visible = false;
    caption.textContent = "Tap the desk to place the engine.";
    last = 0;
    renderer.setAnimationLoop(null);
  });
  renderer.setAnimationLoop(onFrame);
}

function applyFog() {
  const now = nowFor(location.search, Date.now());
  for (const piece of session.pieces) {
    const part = partFor(piece.label);
    if (part) pieceFor.set(part, piece);
  }
  for (const part of PARTS) {
    const piece = pieceFor.get(part);
    fog.set(part, returnedFog(piece ? lastClearedAt(session, piece.id) : null, now));
    engine.setFog(part, fog.get(part));
  }
}

const result = await loadDemoBundle();
if (result.missing || result.error) {
  statusEl.textContent = "No session to show yet.";
  if (result.error) console.debug("[unfog]", result.error);
} else {
  session = result.session;
  audio = result.audio;
  $("question").textContent = session.question;
  applyFog();
  const ok = await (navigator.xr?.isSessionSupported("immersive-ar").catch(() => false) ?? false);
  if (ok) {
    enterBtn.hidden = false;
    enterBtn.addEventListener("click", () => enterAr().catch((e) => console.debug("[unfog]", e)));
  } else {
    statusEl.textContent = "Open this page in Chrome on an AR tablet to place the engine on your desk.";
  }
}
