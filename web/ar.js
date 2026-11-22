import * as THREE from "./vendor/three.module.js";
import { COLORS, SIZES } from "./lib/map3d.js";
import { replaySnapshots } from "./lib/camera_path.js";
import { sourceFor } from "./lib/source_link.js";
import { arNodes } from "./lib/ar_nodes.js";
import { createDwell } from "./lib/dwell.js";
import { smooth, nearestNode, camToOverlay } from "./lib/hand_math.js";
import { loadDemoBundle } from "./demo_session.js";

const SCALE = 0.04;
const HOLD_MS = 1000;
const OPEN_MS = 250;
const SHOW_MS = 4000;
const CLOSE_MS = 250;
const CARD_W = 0.24;
const CARD_LIFT = 0.12;
const TIP_HOLD_MS = 500;
const HAND_EVERY = 3;
const CAM_W = 256;
const MAX_FAILS = 30;
const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14";
// Not published in the npm package, so it comes from Google's model host.
const HAND_MODEL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const enterBtn = $("enter");
const overlay = $("overlay");

const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true });
renderer.setPixelRatio(devicePixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.xr.enabled = true;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.01, 20);
scene.add(new THREE.AmbientLight(0xffffff, 1));

const reticle = new THREE.Mesh(
  new THREE.RingGeometry(0.04, 0.05, 32).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ color: 0xffffff }),
);
reticle.matrixAutoUpdate = false;
reticle.visible = false;
scene.add(reticle);

const mapGroup = new THREE.Group();
mapGroup.visible = false;
scene.add(mapGroup);

// Task 10 projects these to screen for the fingertip trigger.
export const nodeMeshes = [];
const raycaster = new THREE.Raycaster();
const centre = new THREE.Vector2(0, 0);
const dwell = createDwell({ holdMs: HOLD_MS });
const tipDwell = createDwell({ holdMs: TIP_HOLD_MS });
const projected = new THREE.Vector3();

const tipDot = document.createElement("div");
tipDot.setAttribute("aria-hidden", "true");
tipDot.style.cssText = "position:absolute;left:0;top:0;width:calc(var(--cross-size) / 2);height:calc(var(--cross-size) / 2);margin:calc(var(--cross-size) / -4);border-radius:50%;background:var(--cross);display:none;";
overlay.append(tipDot);

let session = null;
let shots = {};
let hitTestSource = null;
let card = null;
let hand = null;
let binding = null;
let cam = null;
let frameCount = 0;
let tip = null;
let fails = 0;

function buildMap(snapshot) {
  const nodes = arNodes(snapshot, SCALE);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  for (const n of nodes) {
    const color = n.kind === "piece" ? COLORS[n.state] ?? COLORS.red : COLORS[n.kind];
    const mesh = new THREE.Mesh(
      new THREE.SphereGeometry(SIZES[n.kind] * SCALE, 24, 16),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1 }),
    );
    mesh.position.fromArray(n.position);
    mesh.userData.id = n.id;
    mapGroup.add(mesh);
    nodeMeshes.push(mesh);
  }
  const pairs = [
    ...(snapshot.pieces ?? []).map((p) => [p.id, p.termId]),
    ...(snapshot.branches ?? []).map((b) => [b.id, b.targetPieceId]),
  ];
  const flat = [];
  for (const [a, b] of pairs) {
    if (byId.has(a) && byId.has(b)) flat.push(...byId.get(a).position, ...byId.get(b).position);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(flat, 3));
  mapGroup.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: COLORS.branch, transparent: true, opacity: 0.35 })));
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

async function imageTexture(url) {
  const tex = await new THREE.TextureLoader().loadAsync(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, aspect: tex.image.width / tex.image.height };
}

function shotKeyFor(id) {
  const piece = session.pieces.find((p) => p.id === id);
  return piece?.evidence?.findLast((e) => e.shotKey)?.shotKey;
}

export async function openNode(id) {
  const mesh = nodeMeshes.find((m) => m.userData.id === id);
  if (!mesh || card) return false;
  const url = shots[shotKeyFor(id)];
  const source = sourceFor(session, id);
  if (!url && !source) return false;
  card = { plane: null, start: Infinity };
  const loaded = url ? await imageTexture(url).catch(() => source && textTexture(source.text)) : textTexture(source.text);
  if (!loaded) {
    card = null;
    return false;
  }
  const plane = new THREE.Mesh(
    new THREE.PlaneGeometry(CARD_W, CARD_W / loaded.aspect),
    new THREE.MeshBasicMaterial({ map: loaded.tex, transparent: true, side: THREE.DoubleSide }),
  );
  plane.position.copy(mesh.getWorldPosition(new THREE.Vector3())).y += CARD_LIFT;
  plane.scale.setScalar(0.001);
  scene.add(plane);
  card = { plane, start: performance.now() };
  return true;
}

function updateCard(now, viewer) {
  if (!card?.plane) return;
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

function nodeAtCentre(viewer) {
  if (!mapGroup.visible) return null;
  raycaster.setFromCamera(centre, viewer);
  return raycaster.intersectObjects(nodeMeshes, false)[0]?.object.userData.id ?? null;
}

async function loadHand() {
  try {
    const { FilesetResolver, HandLandmarker } = await import(`${MP}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${MP}/wasm`);
    const make = (delegate) => HandLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: HAND_MODEL, delegate },
      runningMode: "VIDEO",
      numHands: 1,
    });
    hand = await make("GPU").catch((e) => {
      console.debug("[unfog]", "hand GPU delegate failed, trying CPU", e);
      return make("CPU");
    });
  } catch (e) {
    console.debug("[unfog]", "hand tracking unavailable", e);
  }
}

function readCamera(frame) {
  const view = frame.getViewerPose(renderer.xr.getReferenceSpace())?.views[0];
  if (!view?.camera) return null;
  const gl = renderer.getContext();
  binding ??= new XRWebGLBinding(frame.session, gl);
  const src = binding.getCameraImage(view.camera);
  if (!src) return null;
  const w = CAM_W;
  const h = Math.round((CAM_W * view.camera.height) / view.camera.width);
  if (!cam || cam.h !== h) {
    const rb = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, rb);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
    const small = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, small);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    cam = { h, small, big: gl.createFramebuffer(), px: new Uint8Array(w * h * 4), img: new ImageData(w, h) };
  }
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cam.big);
  gl.framebufferTexture2D(gl.READ_FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, src, 0);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, cam.small);
  gl.blitFramebuffer(0, 0, view.camera.width, view.camera.height, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, cam.small);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, cam.px);
  // three caches GL bindings; this makes it rebind its own before rendering.
  renderer.resetState();
  const row = w * 4;
  for (let y = 0; y < h; y++) cam.img.data.set(cam.px.subarray((h - 1 - y) * row, (h - y) * row), y * row);
  return cam.img;
}

function screenNodes(viewer) {
  const out = [];
  for (const m of nodeMeshes) {
    m.getWorldPosition(projected).project(viewer);
    if (projected.z > 1) continue;
    out.push({ id: m.userData.id, x: ((projected.x + 1) / 2) * innerWidth, y: ((1 - projected.y) / 2) * innerHeight });
  }
  return out;
}

function fingertip(now, frame, viewer) {
  if (!hand || !mapGroup.visible) {
    tipDot.style.display = "none";
    return undefined;
  }
  if (++frameCount % HAND_EVERY) return undefined;
  try {
    const img = readCamera(frame);
    if (!img) return undefined;
    const lm = hand.detectForVideo(img, now).landmarks[0]?.[8];
    fails = 0;
    if (!lm) {
      tip = null;
      tipDot.style.display = "none";
      return null;
    }
    tip = smooth(tip, camToOverlay(lm, img.width, img.height, innerWidth, innerHeight));
    tipDot.style.display = "block";
    tipDot.style.transform = `translate(${tip.x}px, ${tip.y}px)`;
    return nearestNode(tip, screenNodes(viewer));
  } catch (e) {
    console.debug("[unfog]", "fingertip frame skipped", e);
    if (++fails >= MAX_FAILS) {
      console.debug("[unfog]", "fingertip off after repeated failures");
      hand = null;
      tipDot.style.display = "none";
    }
    return undefined;
  }
}

function onFrame(now, frame) {
  const viewer = renderer.xr.getCamera();
  if (hitTestSource && !mapGroup.visible) {
    const hit = frame.getHitTestResults(hitTestSource)[0];
    reticle.visible = !!hit;
    if (hit) reticle.matrix.fromArray(hit.getPose(renderer.xr.getReferenceSpace()).transform.matrix);
  }
  const fired = dwell.update(nodeAtCentre(viewer), now);
  if (fired) openNode(fired);
  const atTip = fingertip(now, frame, viewer);
  const tipFired = atTip === undefined ? null : tipDwell.update(atTip, now);
  if (tipFired) openNode(tipFired);
  updateCard(now, viewer);
  renderer.render(scene, camera);
}

function placeMap() {
  if (mapGroup.visible || !reticle.visible) return;
  mapGroup.position.setFromMatrixPosition(reticle.matrix);
  mapGroup.position.y += 0.1;
  mapGroup.visible = true;
  reticle.visible = false;
}

async function enterAr() {
  const xrSession = await navigator.xr.requestSession("immersive-ar", {
    requiredFeatures: ["hit-test"],
    optionalFeatures: ["dom-overlay", "camera-access", "depth-sensing"],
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
  xrSession.addEventListener("select", placeMap);
  xrSession.addEventListener("end", () => {
    overlay.hidden = true;
    hitTestSource = null;
    mapGroup.visible = false;
    reticle.visible = false;
    binding = null;
    cam = null;
    tip = null;
    fails = 0;
    tipDot.style.display = "none";
    renderer.setAnimationLoop(null);
  });
  renderer.setAnimationLoop(onFrame);
  if (xrSession.enabledFeatures?.includes("camera-access")) loadHand();
  else console.debug("[unfog]", "camera-access not granted, crosshair only");
}

const result = await loadDemoBundle();
if (result.missing || result.error) {
  statusEl.textContent = "No recorded session yet.";
  if (result.error) console.debug("[unfog]", result.error);
} else {
  session = result.session;
  shots = result.shots;
  $("question").textContent = session.question;
  buildMap(replaySnapshots(session).at(-1));
  const ok = await (navigator.xr?.isSessionSupported("immersive-ar").catch(() => false) ?? false);
  if (ok) {
    enterBtn.hidden = false;
    enterBtn.addEventListener("click", () => enterAr().catch((e) => console.debug("[unfog]", e)));
  } else {
    statusEl.textContent = "Open this page in Chrome on an AR tablet to place the map on your desk.";
  }
}
