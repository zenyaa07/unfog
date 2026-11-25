import * as THREE from "./vendor/three.module.js";
import { buildEngine, BODY_SCALE, studioEnv as panelEnv } from "./lib/engine3d.js";
import { PARTS, partFor } from "./lib/engine_parts.js";
import { backdrop, gridFloor, shadow } from "./lib/engine_view.js";
import { lastClearedAt, returnedFog, nowFor, recallSteps } from "./lib/fog_return.js";
import { loadSampleBundle } from "./sample_session.js";
import { startHandTracker } from "./lib/hand_tracker.js";
import { classifyHand, actionFor, createGestureFilter, handSize, pinchZoom, approach } from "./lib/gestures.js?v=35";
import { smooth, camToOverlay, nearestNode } from "./lib/hand_math.js";
import { createDwell } from "./lib/dwell.js";

// Set either to false first if the tablet drops below about 30 fps.
const USE_ENV = true;
const USE_SHADOW = true;

const ENGINE_SCALE = 0.075;
const LIFT = 0.005;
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
const EXPLODE_PER_MS = 1 / 600;
const ZOOM_EASE = 0.15;
const HAND_MS = 1000 / 10;
const CAM_W = 320;
const CAM_H = 240;
const PICK_PX = 120;
const SELECT_HOLD_MS = 500;

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const enterBtn = $("enter");
const overlay = $("overlay");
const caption = $("caption");
const handCam = $("hand-cam");
const handCursor = $("hand-cursor");
const hint = $("hint");
const fpsEl = $("fps");
const showFps = new URLSearchParams(location.search).has("fps");
const useHands = !new URLSearchParams(location.search).has("nohands");
const forceScreen = new URLSearchParams(location.search).has("screen");
let laptop = false;
let view = null;
let sway = 0;
let spin = 0;
let dragging = false;
let step = 0;
let lastStepAt = 0;
const HOLD_STEP_MS = 1800;

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
// Tablet GPUs drop frames at full camera resolution while hand tracking also runs.
renderer.xr.setFramebufferScaleFactor(0.75);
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

const engine = buildEngine(THREE, { envMap: USE_ENV ? studioEnv() : null, coolColor: "#3B9BFF" });
engine.group.scale.setScalar(ENGINE_SCALE);
engine.group.position.y = LIFT - new THREE.Box3().setFromObject(engine.group).min.y;
engine.setFanSpeed(FAN_SPEED);
// Point sizes are in world units and ignore the group scale, so at desk scale the airflow dots become huge squares.
engine.group.traverse((o) => {
  if (o.isPoints) o.material.size *= ENGINE_SCALE * BODY_SCALE;
});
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

const hand = { gesture: null, tip: null, size: 0 };
const gestureFilter = createGestureFilter({ enterFrames: 3, missFrames: 2 });
const selectDwell = createDwell({ holdMs: SELECT_HOLD_MS });
const groupHome = engine.group.position.clone();
const pivotNow = groupHome.clone();
const fps = { frames: 0, hand: 0, since: 0 };
let stopHand = null;
let explode = 0;
let explodeTarget = 0;
let zoom = 1;
let zoomTarget = 1;
let pinchStart = null;
let zoomPivot = null;
let selected = null;
let lastAction = null;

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
  // parts live in the engine body, whose local y is the engine axis (fan end is +y)
  const home = node.position.y;
  const out = (PARTS.indexOf(part) < (PARTS.length - 1) / 2 ? 1 : -1) * (SLIDE_M / (ENGINE_SCALE * BODY_SCALE));
  await tween(SLIDE_MS, (e) => (node.position.y = home + out * e));

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(RING_RADIUS / BODY_SCALE, 0.02 / BODY_SCALE, 8, 64).rotateX(Math.PI / 2),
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
  await tween(SLIDE_MS, (e) => (node.position.y = home + out * (1 - e)));
  busy = false;
}

function partHit() {
  rayMatrix.identity().extractRotation(controller.matrixWorld);
  raycaster.ray.origin.setFromMatrixPosition(controller.matrixWorld);
  raycaster.ray.direction.set(0, 0, -1).applyMatrix4(rayMatrix);
  return rayPart();
}

function rayPart() {
  const roots = new Map([...engine.parts].map(([part, g]) => [g, part]));
  for (const hit of raycaster.intersectObjects([...roots.keys()], true)) {
    for (let o = hit.object; o; o = o.parent) if (roots.has(o)) return roots.get(o);
  }
  return null;
}

function choosePart(part) {
  selected = part;
  if (laptop) focusPart(part);
  if (fog.get(part) > 0) recall(part);
  else if (!laptop) openCard(part, pieceFor.has(part) ? recallSteps(pieceFor.get(part), session).sentence : null);
}

function onSelect() {
  if (!anchor.visible) {
    if (!reticle.visible) return;
    anchor.position.setFromMatrixPosition(reticle.matrix);
    anchor.visible = true;
    reticle.visible = false;
    caption.textContent = "Tap a part to bring it back.";
    hint.hidden = !stopHand;
    return;
  }
  if (busy) return;
  const part = partHit();
  if (part) choosePart(part);
}

function onHand(landmarks) {
  fps.hand++;
  const raw = classifyHand(landmarks);
  hand.gesture = gestureFilter(raw);
  if (showFps) {
    // Which fingers read as up (thumb, index, middle, ring, pinky), to see what the camera gets wrong.
    const up = landmarks ? [[4, 2], [8, 5], [12, 9], [16, 13], [20, 17]].map(([t, m]) => (Math.hypot(landmarks[t].x - landmarks[0].x, landmarks[t].y - landmarks[0].y) > 1.25 * Math.hypot(landmarks[m].x - landmarks[0].x, landmarks[m].y - landmarks[0].y) ? "1" : "0")).join("") : "";
    hand.debug = landmarks ? `hand found, raw ${raw ?? "unknown"}, fingers ${up}` : "no hand found";
  }
  if (landmarks) {
    hand.size = handSize(landmarks);
    // The front camera image is mirrored so the cursor moves the way the student's hand does.
    hand.tip = smooth(hand.tip, camToOverlay({ x: 1 - landmarks[8].x, y: landmarks[8].y }, CAM_W, CAM_H, innerWidth, innerHeight));
  } else if (!hand.gesture) hand.tip = null;
}

function partsOnScreen(viewer) {
  const v = new THREE.Vector3();
  return [...engine.parts].map(([id, g]) => {
    g.getWorldPosition(v).project(viewer);
    return { id, x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  });
}

// Scaling around the chosen part keeps it in place while the rest grows away from it.
function pivotFor(part) {
  const g = part && engine.parts.get(part);
  if (!g) return groupHome.clone();
  return anchor.worldToLocal(g.getWorldPosition(new THREE.Vector3()));
}

function applyGesture(viewer, now) {
  let action = actionFor(hand.gesture);
  // Laptop mode steps by finger count, so the pointing cursor is not needed there.
  handCursor.hidden = laptop || !hand.tip;
  if (hand.tip) handCursor.style.transform = `translate(${hand.tip.x}px, ${hand.tip.y}px)`;
  handCursor.classList.toggle("active", action === "select");

  // On a laptop, counting fingers steps through the parts: one finger is the first part, two is the next.
  // Holding the peace sign keeps stepping, one part every HOLD_STEP_MS, so the hand never has to leave the frame.
  const fresh = action !== lastAction;
  if (laptop && !busy && action === "select" && fresh) choosePart(PARTS[(step = 0)]);
  if (laptop && !busy && action === "next" && (fresh || now - lastStepAt > HOLD_STEP_MS)) {
    step = (step + 1) % PARTS.length;
    lastStepAt = now;
    choosePart(PARTS[step]);
  }
  const target = !laptop && action === "select" && hand.tip && !busy ? nearestNode(hand.tip, partsOnScreen(viewer), PICK_PX) : null;
  const picked = selectDwell.update(target, now);
  if (picked) choosePart(picked);

  if (busy) {
    lastAction = action;
    return;
  }
  if (action === "explode") explodeTarget = 1;
  if (action === "combine") {
    explodeTarget = 0;
    zoomTarget = 1;
  }
  if (laptop && action === "zoom") action = null;
  if (action === "zoom" && lastAction !== "zoom") {
    pinchStart = { size: hand.size, zoom: zoomTarget };
    const at = pivotFor(selected);
    // pivotFor reads the zoomed group; map it back to the unzoomed frame that stepMotion scales from
    zoomPivot = at && groupHome.clone().add(at.clone().sub(groupHome).divideScalar(zoom));
  }
  if (action === "zoom" && pinchStart) zoomTarget = pinchZoom(pinchStart.size, hand.size, pinchStart.zoom);
  if (action !== "zoom") pinchStart = null;
  lastAction = action;
}

function stepMotion(dt) {
  // Recall slides one part itself; a layout pass now would snap it home mid slide.
  if (!busy && explode !== explodeTarget) {
    explode = approach(explode, explodeTarget, dt * EXPLODE_PER_MS);
    engine.setExplode(explode);
  }
  // The pivot eases too: stepping to the next part keeps the zoom but moves the focus.
  const pivot = zoomPivot ?? groupHome;
  if (zoom === zoomTarget && pivotNow.distanceToSquared(pivot) < 1e-10) return;
  zoom += (zoomTarget - zoom) * ZOOM_EASE;
  if (Math.abs(zoom - zoomTarget) < 1e-3) zoom = zoomTarget;
  pivotNow.lerp(pivot, ZOOM_EASE);
  engine.group.scale.setScalar(ENGINE_SCALE * zoom);
  engine.group.position.copy(pivotNow).addScaledVector(groupHome.clone().sub(pivotNow), zoom);
}

function tickFps(now) {
  if (!showFps) return;
  fps.frames++;
  if (now - fps.since < 1000) return;
  const secs = (now - fps.since) / 1000;
  fpsEl.textContent = `sees ${hand.gesture ?? "nothing"} · ${hand.debug ?? ""} · ${Math.round(fps.frames / secs)} fps · hand ${Math.round(fps.hand / secs)}/s`;
  fps.frames = fps.hand = 0;
  fps.since = now;
}

function startHand() {
  stopHand = startHandTracker(handCam, onHand, (err) => {
    stopHand = null;
    hint.hidden = true;
    console.debug("[unfog]", "hand tracking off, tap still works", err);
  }, { frameMs: HAND_MS });
}

function stopHandTracking() {
  stopHand?.();
  stopHand = null;
  hand.gesture = hand.tip = null;
  handCursor.hidden = true;
}

function onFrame(now, frame) {
  const viewer = laptop ? camera : renderer.xr.getCamera();
  if (hitTestSource && !anchor.visible) {
    const hit = frame.getHitTestResults(hitTestSource)[0];
    reticle.visible = !!hit;
    if (hit) reticle.matrix.fromArray(hit.getPose(renderer.xr.getReferenceSpace()).transform.matrix);
  }
  const dt = last ? Math.min(100, now - last) : 0;
  if (anchor.visible) {
    applyGesture(viewer, performance.now());
    stepMotion(dt);
    if (laptop) {
      // A slow turn while apart shows every part from the side.
      // A gentle sway, not a full turn, keeps the row side-on so labels never stack.
      sway += dt * 0.0006 * explode;
      // Slow turntable while assembled; it hands over to the sway as the parts separate.
      if (!dragging && !hand.tip) spin += dt * 0.0003 * (1 - explode);
      anchor.rotation.y = spin + Math.sin(sway) * 0.35 * explode;
      followExplode();
      placeLabels();
    }
    engine.tick(dt);
  }
  last = now;
  tickFps(performance.now());
  runTweens(performance.now());
  updateCard(now, viewer);
  renderer.render(scene, camera);
}

async function enterAr() {
  const xrSession = await navigator.xr.requestSession("immersive-ar", {
    requiredFeatures: ["hit-test"],
    optionalFeatures: ["dom-overlay"],
    domOverlay: { root: overlay },
  });
  renderer.xr.setReferenceSpaceType("local");
  await renderer.xr.setSession(xrSession);
  overlay.hidden = false;
  // three r170 occludes on its own when gpu-optimized depth is active.
  if (!renderer.xr.hasDepthSensing()) console.debug("[unfog]", "depth sensing inactive, no occlusion");
  const viewerSpace = await xrSession.requestReferenceSpace("viewer");
  hitTestSource = await xrSession.requestHitTestSource({ space: viewerSpace });
  xrSession.addEventListener("select", onSelect);
  fpsEl.hidden = !showFps;
  if (useHands) startHand();
  xrSession.addEventListener("end", () => {
    overlay.hidden = true;
    hitTestSource = null;
    anchor.visible = false;
    reticle.visible = false;
    caption.textContent = "Tap the desk to place the engine.";
    stopHandTracking();
    explode = explodeTarget = 0;
    zoom = zoomTarget = 1;
    zoomPivot = pinchStart = selected = null;
    busy = false;
    engine.setExplode(0);
    engine.group.scale.setScalar(ENGINE_SCALE);
    engine.group.position.copy(groupHome);
    last = 0;
    renderer.setAnimationLoop(null);
  });
  renderer.setAnimationLoop(onFrame);
}

// Grow the engine around the chosen part so it comes forward with its card.
function focusPart(part) {
  const at = pivotFor(part);
  // Undo the current zoom around the current pivot to get the part's unzoomed position.
  zoomPivot = pivotNow.clone().add(at.clone().sub(pivotNow).divideScalar(zoom));
  zoomTarget = 1.6;
}

function glowDot() {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function frameCamera() {
  const box = new THREE.Box3().setFromObject(engine.group);
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3()).length();
  // Extra distance leaves room for the exploded layout.
  view = { center, dir: new THREE.Vector3(0.35, 0.45, 1).normalize(), dist: size * 0.95 };
  followExplode();
}

const JOBS = {
  fan: "Pulls in air, most of it bypasses the core for thrust",
  compressor: "Squeezes the air so pressure rises",
  "combustion chamber": "Burns fuel in the squeezed air",
  turbine: "Hot gas spins it, it drives the compressor and fan",
  nozzle: "Speeds the exhaust out the back",
};
const labels = new Map();
function makeLabels() {
  for (const p of PARTS) {
    const el = document.createElement("div");
    el.className = "part-label";
    el.dataset.part = p;
    el.innerHTML = `<strong>${p[0].toUpperCase() + p.slice(1)}</strong><span>${JOBS[p]}</span>`;
    overlay.append(el);
    labels.set(p, el);
  }
}

const labelAt = new THREE.Vector3();
// Labels share one row above the parts so they line up like a parts diagram.
function placeLabels() {
  const at = [...labels].map(([p, el]) => {
    engine.parts.get(p).getWorldPosition(labelAt).project(camera);
    return { el, x: ((labelAt.x + 1) / 2) * innerWidth, y: ((1 - labelAt.y) / 2) * innerHeight };
  });
  const top = Math.min(...at.map((a) => a.y)) - innerHeight * 0.1;
  const bottom = Math.max(...at.map((a) => a.y)) + innerHeight * 0.1;
  // Alternate cards above and below the row so neighbours never collide on narrow screens.
  at.forEach(({ el, x }, i) => {
    el.style.opacity = el.dataset.part === selected && zoomTarget > 1 ? 1 : Math.max(0, explode * 2 - 1);
    el.style.transform = i % 2 ? `translate(-50%, 0) translate(${x}px, ${bottom}px)` : `translate(-50%, -100%) translate(${x}px, ${top}px)`;
  });
}

// The exploded layout is about twice as long, so the camera backs off with it.
function followExplode() {
  camera.position.copy(view.center).addScaledVector(view.dir, view.dist * (1 + 0.35 * explode));
  camera.lookAt(view.center);
}

function startScreen() {
  laptop = true;
  renderer.xr.enabled = false;
  // The webcam model shares the GPU, so render at 1x to keep both smooth.
  renderer.setPixelRatio(1);
  anchor.visible = true;
  document.querySelector(".start").hidden = true;
  overlay.hidden = false;
  fpsEl.hidden = !showFps;
  frameCamera();
  makeLabels();
  // Bigger soft glowing dots read as airflow streaks, blue cold air to orange hot gas.
  engine.group.traverse((o) => {
    if (!o.isPoints) return;
    o.material.size *= 2;
    o.material.map = glowDot();
    o.material.blending = THREE.AdditiveBlending;
    o.material.needsUpdate = true;
  });
  // Match the extension panel's look: its brighter studio env, filmic tone mapping and fill lights.
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const env = panelEnv(THREE, renderer);
  engine.group.traverse((o) => {
    if (o.material?.envMap !== undefined) o.material.envMap = env;
  });
  const fill = new THREE.DirectionalLight(0xffe2c0, 0.6);
  fill.position.set(-4, 3, 6);
  const top = new THREE.DirectionalLight(0xffffff, 0.8);
  top.position.set(0, 8, 0);
  scene.add(fill, top);
  // Same backdrop, grid floor and contact shadow as the extension panel, built in engine units.
  scene.background = backdrop();
  const stage = new THREE.Group();
  stage.scale.setScalar(ENGINE_SCALE);
  stage.position.copy(groupHome);
  const floorY = (new THREE.Box3().setFromObject(engine.group).min.y - groupHome.y) / ENGINE_SCALE - 0.12;
  stage.add(shadow(floorY), gridFloor(floorY - 0.005));
  anchor.add(stage);
  caption.textContent = "";
  hint.hidden = !useHands;
  let drag = null;
  addEventListener("pointerdown", (e) => {
    drag = { x: e.clientX, moved: false };
    dragging = true;
  });
  addEventListener("pointermove", (e) => {
    if (!drag) return;
    const dx = e.clientX - drag.x;
    if (Math.abs(dx) > 3) drag.moved = true;
    spin += dx * 0.01;
    anchor.rotation.y = spin + Math.sin(sway) * 0.35 * explode;
    drag.x = e.clientX;
  });
  addEventListener("pointerup", (e) => {
    const click = drag && !drag.moved;
    drag = null;
    dragging = false;
    if (!click || busy) return;
    raycaster.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    const part = rayPart();
    if (part) choosePart(part);
  });
  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
  // Keyboard fallback for open hand and fist when the webcam is off.
  addEventListener("keydown", (e) => {
    if (busy) return;
    if (e.key === "e") explodeTarget = 1;
    if (e.key === "n") {
      step = (step + 1) % PARTS.length;
      choosePart(PARTS[step]);
    }
    if (e.key === "a") {
      explodeTarget = 0;
      zoomTarget = 1;
    }
  });
  if (useHands) {
    startHand();
    handCam.hidden = false;
    handCam.classList.add("self-view");
  }
  renderer.setAnimationLoop(onFrame);
}

function applyFog() {
  for (const piece of session.pieces) {
    const part = partFor(piece.label);
    if (part) pieceFor.set(part, piece);
  }
  // The sample session was recorded long ago, so count days from its last explanation, not from today.
  const cleared = [...pieceFor.values()].map((p) => lastClearedAt(session, p.id)).filter((t) => t != null);
  const now = nowFor(location.search, cleared.length ? Math.max(...cleared) : Date.now());
  for (const part of PARTS) {
    const piece = pieceFor.get(part);
    fog.set(part, returnedFog(piece ? lastClearedAt(session, piece.id) : null, now));
    engine.setFog(part, fog.get(part));
  }
}

const result = await loadSampleBundle();
if (result.missing || result.error) {
  statusEl.textContent = "No session to show yet.";
  if (result.error) console.debug("[unfog]", result.error);
} else {
  session = result.session;
  audio = result.audio;
  $("question").textContent = session.question;
  applyFog();
  const ok = !forceScreen && (await (navigator.xr?.isSessionSupported("immersive-ar").catch(() => false) ?? false));
  if (!ok) {
    // A click gives the page permission to play the recorded explanations.
    enterBtn.textContent = "Open the engine";
    enterBtn.hidden = false;
    enterBtn.addEventListener("click", startScreen, { once: true });
  } else {
    enterBtn.hidden = false;
    enterBtn.addEventListener("click", () => {
      statusEl.textContent = "Starting AR...";
      const slow = setTimeout(() => (statusEl.textContent = "AR is still starting. If nothing opens, Google Play Services for AR may need installing or updating."), 8000);
      enterAr().then(() => clearTimeout(slow), (e) => {
        clearTimeout(slow);
        statusEl.textContent = `AR could not start: ${e.name}: ${e.message}`;
      });
    });
  }
}
