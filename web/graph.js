import * as THREE from "./vendor/three.module.js";
import { COLORS, SIZES } from "./lib/map3d.js";
import { TERM, NODES, EDGES, PAPER, nextStep } from "./lib/concept_graph.js";
import { returnedFog, nowFor } from "./lib/fog_return.js";
import { backdrop, gridFloor, shadow } from "./lib/engine_view.js";
import { studioEnv } from "./lib/engine3d.js";
import { EffectComposer } from "./vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "./vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "./vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "./vendor/addons/postprocessing/OutputPass.js";
import { startHandTracker } from "./lib/hand_tracker.js";
import { classifyHand, actionFor, createGestureFilter, approach } from "./lib/gestures.js";

const HAND_MS = 1000 / 10;
const SPREAD_PER_MS = 1 / 600;
const EASE = 0.12;
const RADIUS = 5.2;
const GATHERED = 0.3;
const FOCUS_SCALE = 1.5;
const DOT = 0.09;
const MIST_COUNT = 160;

const params = new URLSearchParams(location.search);
const useHands = !params.has("nohands");
const showFps = params.has("fps");
const $ = (id) => document.getElementById(id);
const overlay = $("overlay");
const handCam = $("hand-cam");
const hint = $("hint");
const fpsEl = $("fps");
const seeing = $("seeing");
const GESTURE_NAMES = { point: "one finger", two: "peace sign", palm: "open hand", fist: "fist", pinch: "pinch", thumb: "thumbs up" };

// The recap opens right after the session, so &days=N ages it like the engine recap does.
const fog = returnedFog(0, nowFor(location.search, 0));

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
document.body.append(renderer.domElement);

// Same studio light and backdrop as the 3D engine, so both cases look like one product.
const scene = new THREE.Scene();
scene.background = backdrop();
scene.environment = studioEnv(THREE, renderer);
scene.add(new THREE.HemisphereLight(0xffffff, 0x303030, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(5, 10, 7);
scene.add(sun);

const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 100);
const graph = new THREE.Group();
scene.add(graph);
const FLOOR_Y = -3.4;
const stage = new THREE.Group();
stage.scale.setScalar(1.6);
stage.add(shadow(FLOOR_Y / 1.6 + 0.01), gridFloor(FLOOR_Y / 1.6));
scene.add(stage);

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }));
composer.setPixelRatio(Math.min(devicePixelRatio, 2));
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.45, 0.4, 0.35));
composer.addPass(new OutputPass());

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const sphere = new THREE.SphereGeometry(1, 32, 16);
const matte = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.2, emissive: color, emissiveIntensity: 0.35, transparent: true });

function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.45)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const glow = glowTexture();
const halo = (color, size, opacity) => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false }));
  s.scale.setScalar(size);
  return s;
};

const GOLD = new THREE.Color("#D9A441");
const term = new THREE.Mesh(sphere, new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.28, emissive: GOLD, emissiveIntensity: 0.12 }));
term.scale.setScalar(SIZES.term * 1.6);
term.add(halo(GOLD, 2.6, 0.3));
graph.add(term);

// Understood ideas are green; as days pass they slide back toward red like the fog map.
const pieceColor = COLORS.green.clone().lerp(fog > 0.5 ? COLORS.red : COLORS.yellow, Math.min(1, fog * 1.4));
const home = NODES.map((_, i) => {
  const a = (i / NODES.length) * Math.PI * 2 + Math.PI / 2;
  return new THREE.Vector3(Math.cos(a) * RADIUS, Math.sin(a) * RADIUS * 0.6, Math.sin(a * 2) * 0.6);
});
const driftDir = home.map((p, i) => p.clone().normalize().add(new THREE.Vector3(0, 0, i % 2 ? 0.4 : -0.4)));
const nodes = NODES.map(() => {
  const mesh = new THREE.Mesh(sphere, matte(pieceColor));
  mesh.material.opacity = 1 - 0.4 * fog;
  mesh.add(halo(pieceColor, 2.6, 0.55 * (1 - 0.5 * fog)));
  graph.add(mesh);
  return mesh;
});

// One small dot per quoted sentence, like the source dots around a piece in the panel map.
const dotMat = new THREE.MeshStandardMaterial({ color: COLORS.source, roughness: 0.6 });
const dots = NODES.flatMap((n, i) => n.quotes.map((_, k) => {
  const mesh = new THREE.Mesh(sphere, dotMat);
  mesh.scale.setScalar(DOT * (0.7 + rand() * 0.6));
  graph.add(mesh);
  const a = rand() * Math.PI * 2;
  return { mesh, owner: i, offset: new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.8, rand() - 0.5).multiplyScalar(0.75 + k * 0.15) };
}));

const index = new Map(NODES.map((n, i) => [n.id, i]));
const segments = (count, color, opacity) => {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(count * 6), 3));
  graph.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false })));
  return geo.attributes.position;
};
const linkPos = segments(EDGES.length + NODES.length, 0x9fd8ff, 0.55 * (1 - 0.5 * fog));

// Pulses run along each link, so the thought, action, observation loop reads as motion.
const PULSES_PER_LINK = 3;
const pulses = Array.from({ length: (EDGES.length + NODES.length) * PULSES_PER_LINK }, (_, k) => {
  const s = halo(0xbfe6ff, 0.28, 0.9);
  s.userData = { link: Math.floor(k / PULSES_PER_LINK), phase: (k % PULSES_PER_LINK) / PULSES_PER_LINK };
  graph.add(s);
  return s;
});
const dotPos = segments(dots.length, 0xc9ced6, 0.2);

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
// Mist thickens as the ideas fade, the same signal as the panel map.
const puff = puffTexture();
const mist = Array.from({ length: MIST_COUNT }, () => {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, color: 0x6f86b8, transparent: true, depthWrite: false, opacity: 0.03 + 0.25 * fog }));
  s.scale.setScalar(3 + rand() * 4);
  s.position.set((rand() - 0.5) * 18, (rand() - 0.5) * 9, (rand() - 0.5) * 8);
  s.userData = { base: s.position.clone(), ph: rand() * Math.PI * 2, sp: 0.1 + rand() * 0.15 };
  scene.add(s);
  return s;
});

const card = (cls, html) => {
  const el = document.createElement("div");
  el.className = `part-label graph-label ${cls}`;
  el.innerHTML = html;
  overlay.append(el);
  return el;
};
const termLabel = card("is-term", `<strong>${TERM.name}</strong><span>${TERM.meaning}</span>`);
const labels = NODES.map((n) => {
  const q = n.quotes[0];
  return card("", `<strong>${n.name}</strong><span>${n.meaning}</span><q>${q.text}</q><cite>${PAPER.cite}, ${q.section === "Abstract" ? "Abstract" : `§${q.section}`}</cite>`);
});

let spread = 0.6;
let spreadTarget = 0.6;
let selected = -1;
let step = -1;
let spin = 0;
let last = 0;
let lastAction = null;
let dragging = false;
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
  const t = now * 0.001;
  nodes.forEach((m, i) => {
    const target = home[i].clone().multiplyScalar(s).addScaledVector(driftDir[i], fog * 1.2);
    target.y += Math.sin(t + i) * 0.06;
    m.position.lerp(target, EASE);
    const size = SIZES.piece * (i === selected ? FOCUS_SCALE : 1) * (0.75 + 0.25 * spread);
    m.scale.setScalar(m.scale.x + (size - m.scale.x) * EASE);
  });
  dots.forEach((d, k) => {
    d.mesh.position.copy(nodes[d.owner].position).addScaledVector(d.offset, 0.4 + 0.6 * spread + fog * 0.5);
    dotPos.setXYZ(k * 2, ...nodes[d.owner].position.toArray());
    dotPos.setXYZ(k * 2 + 1, ...d.mesh.position.toArray());
  });
  EDGES.forEach(([a, b], k) => {
    linkPos.setXYZ(k * 2, ...nodes[index.get(a)].position.toArray());
    linkPos.setXYZ(k * 2 + 1, ...nodes[index.get(b)].position.toArray());
  });
  nodes.forEach((m, i) => {
    const k = EDGES.length + i;
    linkPos.setXYZ(k * 2, 0, 0, 0);
    linkPos.setXYZ(k * 2 + 1, ...m.position.toArray());
  });
  linkPos.needsUpdate = dotPos.needsUpdate = true;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (const p of pulses) {
    const { link, phase } = p.userData;
    a.fromBufferAttribute(linkPos, link * 2);
    b.fromBufferAttribute(linkPos, link * 2 + 1);
    const f = (t * 0.35 + phase) % 1;
    p.position.lerpVectors(a, b, f);
    p.material.opacity = 0.9 * Math.sin(Math.PI * f) * (1 - 0.6 * fog);
  }
  for (const m of mist) {
    const u = m.userData;
    m.position.set(u.base.x + Math.sin(t * u.sp + u.ph) * 0.6, u.base.y + Math.cos(t * u.sp * 0.8 + u.ph) * 0.3, u.base.z);
  }
}

const at = new THREE.Vector3();
const screen = (obj) => {
  obj.getWorldPosition(at).project(camera);
  return { x: ((at.x + 1) / 2) * innerWidth, y: ((1 - at.y) / 2) * innerHeight, above: at.y > 0 };
};
function placeLabels() {
  const c = screen(term);
  termLabel.style.opacity = 1;
  termLabel.style.transform = `translate(-50%, 0) translate(${c.x}px, ${c.y + 40 + 30 * spread}px)`;
  nodes.forEach((m, i) => {
    const p = screen(m);
    const el = labels[i];
    el.style.opacity = i === selected ? 1 : Math.max(0.25 + 0.75 * spread, 0) * (selected < 0 ? 1 : 0.45);
    el.classList.toggle("is-focus", i === selected);
    el.classList.toggle("is-compact", i !== selected);
    el.style.transform = p.above ? `translate(-50%, -100%) translate(${p.x}px, ${p.y - 30}px)` : `translate(-50%, 0) translate(${p.x}px, ${p.y + 30}px)`;
  });
}

function frame(now) {
  const dt = last ? Math.min(100, now - last) : 0;
  last = now;
  const action = actionFor(hand.gesture);
  if (action !== lastAction) act(action);
  lastAction = action;
  if (useHands) seeing.textContent = `Seeing: ${GESTURE_NAMES[hand.gesture] ?? "no hand"}`;
  if (!dragging) spin += dt * 0.00015 * (1 - spread);
  graph.rotation.y = spin + Math.sin(now * 0.0004) * 0.12 * spread;
  layout(dt, now);
  placeLabels();
  composer.render();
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

function start() {
  document.querySelector(".start").hidden = true;
  overlay.hidden = false;
  fpsEl.hidden = !showFps;
  hint.hidden = !useHands;
  seeing.hidden = !useHands;
  // Start on the first idea so there is an obvious place to look.
  choose(0);
  camera.position.set(0, 1.6, 9.5);
  camera.lookAt(0, 0.9, 0);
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
    composer.setSize(innerWidth, innerHeight);
  });
  if (useHands) {
    handCam.hidden = false;
    handCam.classList.add("self-view");
    startHandTracker(handCam, (lm) => {
      fps.hand++;
      hand.gesture = gestureFilter(classifyHand(lm));
    }, (err) => {
      hint.hidden = true;
      seeing.hidden = true;
      handCam.hidden = true;
      console.debug("[unfog]", "hand tracking off, keys still work", err);
    }, { frameMs: HAND_MS });
  }
  renderer.setAnimationLoop(frame);
}

$("enter").addEventListener("click", start, { once: true });
