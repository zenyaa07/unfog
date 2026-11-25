import * as THREE from "./vendor/three.module.js";
import { backdrop, gridFloor } from "./lib/engine_view.js";
import { NODES, EDGES, PAPER, nextStep } from "./lib/concept_graph.js";
import { returnedFog, nowFor } from "./lib/fog_return.js";
import { startHandTracker } from "./lib/hand_tracker.js";
import { classifyHand, actionFor, createGestureFilter, approach } from "./lib/gestures.js?v=38";

const HAND_MS = 1000 / 10;
const SPREAD_PER_MS = 1 / 600;
const EASE = 0.12;
const RADIUS = 2.6;
const GATHERED = 0.35;
const FOCUS_SCALE = 1.5;

const params = new URLSearchParams(location.search);
const useHands = !params.has("nohands");
const showFps = params.has("fps");
const $ = (id) => document.getElementById(id);
const overlay = $("overlay");
const handCam = $("hand-cam");
const hint = $("hint");
const fpsEl = $("fps");

// The recap opens right after the session, so &days=N ages it like the engine recap does.
const fog = returnedFog(0, nowFor(location.search, 0));

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(1);
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
scene.background = backdrop();
scene.add(new THREE.HemisphereLight(0xffffff, 0x223, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.4);
sun.position.set(3, 6, 5);
scene.add(sun);
scene.add(gridFloor(-2.2));

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100);
const graph = new THREE.Group();
scene.add(graph);

const lit = new THREE.Color("#6FB7FF");
const dim = new THREE.Color("#3A4150");
// Spread around a tilted ring so every node and its card stay visible from the front.
const home = NODES.map((_, i) => {
  const a = (i / NODES.length) * Math.PI * 2 + Math.PI / 2;
  return new THREE.Vector3(Math.cos(a) * RADIUS, Math.sin(a) * RADIUS * 0.62, Math.sin(a * 2) * 0.4);
});
// Forgotten ideas drift away from each other, so the links visibly stretch.
const driftDir = home.map((p, i) => p.clone().normalize().add(new THREE.Vector3(0, 0, i % 2 ? 0.5 : -0.5)));

const sphere = new THREE.SphereGeometry(0.32, 32, 16);
const nodes = NODES.map((n) => {
  const color = lit.clone().lerp(dim, fog);
  const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.6 * (1 - fog) + 0.05, roughness: 0.35, metalness: 0.1, transparent: true, opacity: 1 - 0.55 * fog });
  const mesh = new THREE.Mesh(sphere, mat);
  mesh.userData.id = n.id;
  graph.add(mesh);
  return mesh;
});

const lineGeo = new THREE.BufferGeometry();
lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(EDGES.length * 6), 3));
graph.add(new THREE.LineSegments(lineGeo, new THREE.LineBasicMaterial({ color: 0x9fc6ff, transparent: true, opacity: 0.55 * (1 - 0.7 * fog) })));
const index = new Map(NODES.map((n, i) => [n.id, i]));

const labels = NODES.map((n) => {
  const el = document.createElement("div");
  el.className = "part-label graph-label";
  el.innerHTML = `<strong>${n.name}</strong><span>${n.meaning}</span><q>${n.quote}</q><cite>${PAPER}, §${n.section}</cite>`;
  overlay.append(el);
  return el;
});

let spread = 0;
let spreadTarget = 0;
let selected = -1;
let step = -1;
let spin = 0;
let last = 0;
let lastAction = null;
let lastStepAt = 0;
const HOLD_STEP_MS = 1800;
const hand = { gesture: null };
const gestureFilter = createGestureFilter({ enterFrames: 3, missFrames: 2 });
const fps = { frames: 0, hand: 0, since: 0 };

function choose(i) {
  selected = i;
  step = i;
}

function act(action) {
  if (action === "explode") spreadTarget = 1;
  if (action === "combine") {
    spreadTarget = 0;
    selected = -1;
  }
  if (action === "select" || action === "next") choose(nextStep(Math.max(step, 0), action === "next" && step < 0 ? "select" : action));
}

function layout(dt, now) {
  spread = approach(spread, spreadTarget, dt * SPREAD_PER_MS);
  const s = GATHERED + (1 - GATHERED) * spread;
  const bob = now * 0.001;
  nodes.forEach((m, i) => {
    const target = home[i].clone().multiplyScalar(s).addScaledVector(driftDir[i], fog * 0.9);
    target.y += Math.sin(bob + i) * 0.05;
    m.position.lerp(target, EASE);
    const size = (i === selected ? FOCUS_SCALE : 1) * (0.7 + 0.3 * spread);
    m.scale.setScalar(m.scale.x + (size - m.scale.x) * EASE);
  });
  const pos = lineGeo.attributes.position;
  EDGES.forEach(([a, b], k) => {
    pos.setXYZ(k * 2, ...nodes[index.get(a)].position.toArray());
    pos.setXYZ(k * 2 + 1, ...nodes[index.get(b)].position.toArray());
  });
  pos.needsUpdate = true;
}

const at = new THREE.Vector3();
function placeLabels() {
  nodes.forEach((m, i) => {
    m.getWorldPosition(at).project(camera);
    const x = ((at.x + 1) / 2) * innerWidth;
    const y = ((1 - at.y) / 2) * innerHeight;
    const above = at.y > 0;
    const el = labels[i];
    el.style.opacity = i === selected ? 1 : Math.max(0, spread * 2 - 1) * (selected < 0 ? 1 : 0.35);
    el.classList.toggle("is-focus", i === selected);
    el.style.transform = above ? `translate(-50%, -100%) translate(${x}px, ${y - 34}px)` : `translate(-50%, 0) translate(${x}px, ${y + 34}px)`;
  });
}

function frame(now) {
  const dt = last ? Math.min(100, now - last) : 0;
  last = now;
  const action = actionFor(hand.gesture);
  // Holding the peace sign keeps stepping, one idea every HOLD_STEP_MS.
  if (action !== lastAction) {
    act(action);
    if (action === "next") lastStepAt = now;
  } else if (action === "next" && now - lastStepAt > HOLD_STEP_MS) {
    act(action);
    lastStepAt = now;
  }
  lastAction = action;
  if (!dragging) spin += dt * 0.00015 * (1 - spread);
  graph.rotation.y = spin + Math.sin(now * 0.0004) * 0.12 * spread;
  layout(dt, now);
  placeLabels();
  renderer.render(scene, camera);
  if (showFps) {
    fps.frames++;
    if (now - fps.since >= 1000) {
      const secs = (now - fps.since) / 1000;
      fpsEl.textContent = `sees ${hand.gesture ?? "nothing"} · ${Math.round(fps.frames / secs)} fps · hand ${Math.round(fps.hand / secs)}/s`;
      fps.frames = fps.hand = 0;
      fps.since = now;
    }
  }
}

let dragging = false;
function start() {
  document.querySelector(".start").hidden = true;
  overlay.hidden = false;
  fpsEl.hidden = !showFps;
  hint.hidden = !useHands;
  camera.position.set(0, 0.6, 9);
  camera.lookAt(0, 0, 0);
  const raycaster = new THREE.Raycaster();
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
    drag.x = e.clientX;
  });
  addEventListener("pointerup", (e) => {
    const click = drag && !drag.moved;
    drag = null;
    dragging = false;
    if (!click) return;
    raycaster.setFromCamera(new THREE.Vector2((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1), camera);
    const hit = raycaster.intersectObjects(nodes)[0];
    if (hit) choose(nodes.indexOf(hit.object));
  });
  // Keyboard stands in for the gestures when the webcam is off.
  addEventListener("keydown", (e) => {
    const key = { e: "explode", a: "combine", n: "next", "1": "select" }[e.key];
    if (key) act(key);
  });
  addEventListener("resize", () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
  if (useHands) {
    handCam.hidden = false;
    handCam.classList.add("self-view");
    startHandTracker(handCam, (lm) => {
      fps.hand++;
      hand.gesture = gestureFilter(classifyHand(lm));
    }, (err) => {
      hint.hidden = true;
      handCam.hidden = true;
      console.debug("[unfog]", "hand tracking off, keys still work", err);
    }, { frameMs: HAND_MS });
  }
  renderer.setAnimationLoop(frame);
}

$("enter").addEventListener("click", start, { once: true });
