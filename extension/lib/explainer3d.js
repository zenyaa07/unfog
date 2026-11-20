import * as THREE from "../vendor/three.module.js";
import { EffectComposer } from "../vendor/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "../vendor/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "../vendor/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "../vendor/addons/postprocessing/OutputPass.js";
import { stepTimeline } from "./explainer_timeline.js";

const COLORS = {
  red: new THREE.Color("#FF5A47"),
  amber: new THREE.Color("#FFB547"),
  green: new THREE.Color("#5BE38A"),
  blue: new THREE.Color("#6FA8FF"),
  space: new THREE.Color("#070A16"),
};
const BLOOM_STRENGTH = 1.1;
const SPAWN_MS = 450;
const TAIL_MS = 400;
const DRIFT_RAD_PER_S = 0.05;
const FOV = 45;

const CAPTION_CSS = `
.explainer-caption {
  --ex-glass: rgba(255, 255, 255, 0.12); --ex-edge: rgba(255, 255, 255, 0.35); --ex-text: #F3ECE3;
  --ex-radius: 20px; --ex-pad-y: 12px; --ex-pad-x: 18px; --ex-inset: 16px;
  position: absolute; left: var(--ex-inset); right: var(--ex-inset); bottom: var(--ex-inset); margin: 0;
  padding: var(--ex-pad-y) var(--ex-pad-x); border-radius: var(--ex-radius);
  background: var(--ex-glass); border: 1px solid var(--ex-edge);
  backdrop-filter: blur(16px) saturate(140%); -webkit-backdrop-filter: blur(16px) saturate(140%);
  font: 500 14px/1.4 "Inter", system-ui, sans-serif; color: var(--ex-text); text-align: center;
  pointer-events: none; opacity: 0; transform: translateY(6px);
  transition: opacity 250ms ease, transform 250ms ease;
}
.explainer-caption.is-visible { opacity: 1; transform: none; }
.explainer-skip {
  position: absolute; top: var(--ex-inset, 16px); right: var(--ex-inset, 16px); padding: 0; border: 0; background: none;
  font: 500 13px/1.3 "Inter", system-ui, sans-serif; color: rgba(220, 230, 255, 0.7); text-decoration: underline; cursor: pointer;
}
.explainer-skip:focus-visible { outline: 2px solid #F3ECE3; outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .explainer-caption { transition: none; transform: none; } }
`;

const easeOut = (t) => 1 - Math.pow(1 - t, 3);
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function injectCss() {
  if (document.getElementById("explainer-css")) return;
  const style = document.createElement("style");
  style.id = "explainer-css";
  style.textContent = CAPTION_CSS;
  document.head.append(style);
}

function webglAvailable() {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

function starfield() {
  let seed = 11;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const count = 900;
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const r = 30 + rand() * 40;
    const u = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const s = Math.sqrt(1 - u * u);
    pos.set([Math.cos(a) * s * r, u * r, Math.sin(a) * s * r], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ color: 0x9fb0e0, size: 0.16, transparent: true, opacity: 0.5, depthWrite: false });
  return new THREE.Points(geo, mat);
}

export function playExplainer(canvas, script) {
  if (!webglAvailable()) return Promise.reject(new Error("WebGL unavailable"));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  injectCss();

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(COLORS.space, 1);

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(COLORS.space, 0.02);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
  const stars = starfield();
  scene.add(stars);
  scene.add(new THREE.AmbientLight(0xffffff, 0.6));
  const key = new THREE.DirectionalLight(0xffffff, 1.4);
  key.position.set(4, 8, 10);
  scene.add(key);
  const root = new THREE.Group();
  scene.add(root);

  const geometries = {
    box: new THREE.BoxGeometry(1.2, 1.2, 1.2),
    sphere: new THREE.SphereGeometry(0.7, 32, 16),
    torus: new THREE.TorusGeometry(0.6, 0.17, 20, 48),
    shaft: new THREE.CylinderGeometry(0.1, 0.1, 1, 16),
    head: new THREE.ConeGeometry(0.28, 0.6, 20),
  };
  const materials = [];

  function material(color) {
    const mat = new THREE.MeshStandardMaterial({
      color: COLORS[color].clone().multiplyScalar(0.55),
      emissive: COLORS[color],
      emissiveIntensity: 0.85,
      roughness: 0.35,
      metalness: 0.1,
      toneMapped: false,
    });
    materials.push(mat);
    return mat;
  }

  function build(actor, index) {
    const mat = material(actor.color);
    if (actor.shape === "sphere") return new THREE.Mesh(geometries.sphere, mat);
    if (actor.shape === "chain_link") {
      const link = new THREE.Mesh(geometries.torus, mat);
      // Alternating 90 degree turns make neighbouring links look interlocked.
      link.rotation.y = (index % 2) * (Math.PI / 2);
      return link;
    }
    if (actor.shape === "arrow") {
      const group = new THREE.Group();
      const shaft = new THREE.Mesh(geometries.shaft, mat);
      shaft.scale.y = 1.4;
      const head = new THREE.Mesh(geometries.head, mat);
      head.position.y = 1.0;
      group.add(shaft, head);
      group.rotation.z = -Math.PI / 2;
      return group;
    }
    return new THREE.Mesh(geometries.box, mat);
  }

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  composer.addPass(renderPass);
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_STRENGTH, 0.55, 0.12);
  composer.addPass(bloom);
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  const host = canvas.parentElement;
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  const caption = document.createElement("p");
  caption.className = "explainer-caption";
  caption.setAttribute("role", "status");
  host.append(caption);
  const skip = document.createElement("button");
  skip.type = "button";
  skip.className = "explainer-skip";
  skip.textContent = "Skip";
  host.append(skip);

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h;
    // Scenes span 10 units wide, so a narrow side panel needs the camera pulled back.
    const dist = Math.min(Math.max(13, 14.5 / camera.aspect), 30);
    camera.position.set(0, dist * 0.12, dist);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();

  const timeline = stepTimeline(script, { reduced });
  const total = (timeline.at(-1)?.endMs ?? 0) + (reduced ? 0 : TAIL_MS);
  const actors = new Map();

  function startStep(index, now) {
    const step = script.steps[index];
    caption.textContent = step.caption;
    caption.classList.add("is-visible");
    for (const a of step.actors) {
      const object = build(a, actors.size);
      object.position.fromArray(a.position);
      object.scale.setScalar(reduced ? 1 : 0.001);
      root.add(object);
      actors.set(a.id, { object, spawnAt: now, move: null });
    }
    for (const m of step.moves) {
      const actor = actors.get(m.actorId);
      if (!actor) continue;
      const to = new THREE.Vector3().fromArray(m.to);
      if (reduced || m.ms === 0) {
        actor.object.position.copy(to);
        actor.move = null;
      } else {
        actor.move = { from: actor.object.position.clone(), to, at: now, ms: m.ms };
      }
    }
  }

  function stepActor(actor, now) {
    if (!reduced) {
      actor.object.scale.setScalar(Math.max(easeOut(Math.min((now - actor.spawnAt) / SPAWN_MS, 1)), 0.001));
    }
    const m = actor.move;
    if (!m) return;
    const t = Math.min((now - m.at) / m.ms, 1);
    actor.object.position.lerpVectors(m.from, m.to, easeInOut(t));
    if (t >= 1) actor.move = null;
  }

  return new Promise((resolve, reject) => {
    let nextStep = 0;
    let started = 0;
    let last = 0;
    let raf = 0;
    let done = false;

    function finish(error) {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      observer.disconnect();
      for (const g of Object.values(geometries)) g.dispose();
      for (const m of materials) m.dispose();
      stars.geometry.dispose();
      stars.material.dispose();
      renderPass.dispose();
      outputPass.dispose();
      bloom.dispose();
      composer.dispose();
      renderer.forceContextLoss();
      renderer.dispose();
      caption.remove();
      skip.remove();
      if (error) reject(error);
      else resolve();
    }

    const onKey = (e) => e.key === "Escape" && finish();
    document.addEventListener("keydown", onKey);
    skip.addEventListener("click", () => finish());

    function frame(now) {
      raf = requestAnimationFrame(frame);
      try {
        tick(now);
      } catch (err) {
        finish(err);
      }
    }

    function tick(now) {
      if (!started) {
        started = now;
        last = now;
      }
      const t = now - started;
      const dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      while (nextStep < timeline.length && timeline[nextStep].startMs <= t) startStep(nextStep++, now);
      for (const actor of actors.values()) stepActor(actor, now);
      if (!reduced) {
        root.rotation.y = Math.sin(t / 2500) * DRIFT_RAD_PER_S * 4;
        stars.rotation.y += DRIFT_RAD_PER_S * 0.3 * dt;
      }
      composer.render();
      if (t >= total) finish();
    }
    raf = requestAnimationFrame(frame);
  });
}
