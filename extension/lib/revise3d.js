import * as THREE from "../vendor/three.module.js";
import { ballPath, LIMIT, isPushed, effectFor, readoutFor, failureFor, startFailure, advanceFailure, failureFx, mergeEffect, resetValueFor } from "./revise_scenes.js";
import { buildEngine, fitCamera } from "./engine3d.js";

const A = 0.4;
const HOP_MS = 260;
const COLORS = { bg: "#232323", curve: "#F4F1EC", ball: "#F0505A" };

export function mountRevise(container, scene, { onPushed, onMove, onFailing, onRetry } = {}) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvas = document.createElement("canvas");
  canvas.className = "revise-canvas";
  const label = document.createElement("label");
  label.className = "revise-slider";
  const text = document.createElement("span");
  text.textContent = scene.sliderLabel;
  const slider = document.createElement("input");
  const isEngine = Boolean(scene.part);
  Object.assign(
    slider,
    isEngine
      ? { type: "range", min: "0", max: "1", step: "0.02", value: String(scene.start) }
      : { type: "range", min: "0.2", max: "2.8", step: "0.05", value: "0.4" },
  );
  label.append(text, slider);
  const readout = document.createElement("p");
  readout.className = "revise-readout";
  const status = document.createElement("p");
  status.className = "revise-sr";
  status.setAttribute("role", "status");
  let wasOver = null;
  const note = document.createElement("p");
  note.className = "revise-note";
  note.textContent = scene.note ?? "";
  note.hidden = !scene.note;
  const showReadout = () => {
    const r = readoutFor(scene, Number(slider.value));
    readout.hidden = !r;
    readout.classList.toggle("is-over", Boolean(r?.over));
    if (r) readout.textContent = `${r.text}. ${r.detail}`;
    if (r && r.over !== wasOver) {
      if (wasOver !== null || r.over) status.textContent = r.over ? `${r.text}. ${r.detail}` : "Back within the allowed range.";
      wasOver = r.over;
    }
  };
  slider.addEventListener("input", () => {
    showReadout();
    onMove?.();
  });
  showReadout();
  container.replaceChildren(canvas, label, readout, status, note);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(COLORS.bg, 1);
  const world = new THREE.Scene();
  if (isEngine) return mountEngine({ THREE, scene, container, canvas, slider, renderer, world, reduced, onPushed, onFailing, onRetry, showReadout });
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 3.2, 14);
  camera.lookAt(0, 3, 0);
  world.add(new THREE.AmbientLight(0xffffff, 0.7));
  const key = new THREE.DirectionalLight(0xffffff, 1.2);
  key.position.set(3, 8, 6);
  world.add(key);

  const pts = [];
  for (let x = -LIMIT; x <= LIMIT + 1e-6; x += 0.1) pts.push(new THREE.Vector3(x, A * x * x, 0));
  const curveGeo = new THREE.BufferGeometry().setFromPoints(pts);
  const curveMat = new THREE.LineBasicMaterial({ color: COLORS.curve });
  world.add(new THREE.Line(curveGeo, curveMat));
  const ballGeo = new THREE.SphereGeometry(0.28, 32, 16);
  const ballMat = new THREE.MeshStandardMaterial({ color: COLORS.ball, roughness: 0.6 });
  const ball = new THREE.Mesh(ballGeo, ballMat);
  world.add(ball);

  let path = [];
  let start = 0;
  let pushed = false;
  let frame = 0;
  const place = (x) => ball.position.set(x, A * x * x + 0.28, 0);

  function run() {
    path = ballPath(Number(slider.value), A);
    start = performance.now();
    if (reduced) place(path.at(-1));
  }

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (!reduced && path.length) {
      const t = (now - start) / HOP_MS;
      const i = Math.min(Math.floor(t), path.length - 1);
      const next = path[Math.min(i + 1, path.length - 1)];
      place(path[i] + (next - path[i]) * Math.min(1, t - i));
    }
    renderer.render(world, camera);
  }

  slider.addEventListener("input", () => {
    run();
    if (!pushed && isPushed(scene, Number(slider.value))) {
      pushed = true;
      onPushed?.();
    }
  });
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  run();
  frame = requestAnimationFrame(tick);

  return {
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      [curveGeo, curveMat, ballGeo, ballMat].forEach((x) => x.dispose());
      renderer.forceContextLoss();
      renderer.dispose();
      container.replaceChildren();
    },
  };
}

const HEAT = new THREE.Color("#FF4A12");
const FLAME_BOOST = 1.8;

function partMaterials(group, THREE) {
  const flames = new Set();
  const solids = new Set();
  group.traverse((o) => {
    const m = o.material;
    if (!m) return;
    if (m instanceof THREE.MeshBasicMaterial) flames.add(o);
    else if (!m.transparent) solids.add(m);
  });
  return { flames: [...flames], solids: [...solids] };
}

function mountEngine({ THREE, scene, container, canvas, slider, renderer, world, reduced, onPushed, onFailing, onRetry, showReadout }) {
  const engine = buildEngine(THREE);
  world.add(engine.group, ...engine.lights);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(3.2, 1.6, 6);
  const target = new THREE.Vector3();

  const chosen = engine.parts.get(scene.part);
  for (const name of engine.parts.keys()) engine.setState(name, name === scene.part ? "ok" : "none");
  const { flames, solids } = partMaterials(chosen, THREE);
  const flameBase = flames.map((f) => ({ mesh: f, scale: f.scale.clone() }));
  const homes = new Map([...engine.parts].map(([name, g]) => [name, g.position.clone()]));

  let frame = 0;
  let last = performance.now();
  const failure = failureFor(scene);
  let failing = startFailure();
  let effect = effectFor(scene, Number(slider.value));
  let value = Number(slider.value);

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function applyEffect() {
    engine.setFanSpeed(effect.fan);
    const amp = reduced ? 0 : effect.shake * 0.05;
    for (const [name, g] of engine.parts) {
      const k = name === "compressor" ? 1.6 : 1;
      g.position.set(
        homes.get(name).x + (Math.random() - 0.5) * amp * k,
        homes.get(name).y + (Math.random() - 0.5) * amp * k,
        homes.get(name).z + (Math.random() - 0.5) * amp * k,
      );
    }
    // The green "understood" glow in engine.tick owns emissive for a moment, so heat is written after it.
    const heat = scene.part === "turbine" ? effect.glow * 1.4 : scene.part === "combustion chamber" ? effect.flame * 0.5 : 0;
    if (scene.part === "turbine" || scene.part === "combustion chamber") for (const m of solids) m.emissive.copy(HEAT).multiplyScalar(heat);
    for (const { mesh, scale } of flameBase) {
      mesh.material.color.setRGB(1, 0.55 + 0.1 * effect.flame, 0.2).multiplyScalar(1 + effect.flame * FLAME_BOOST);
      mesh.material.opacity = Math.min(1, 0.6 + effect.flame * 0.4);
      mesh.scale.copy(scale).multiplyScalar(1 + effect.flame * 0.35);
    }
    if (scene.part === "nozzle") {
      const s = 1 - effect.squeeze * 0.55;
      chosen.scale.set(s, 1, s);
    }
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    const dt = now - last;
    last = now;
    const before = failing.phase;
    failing = advanceFailure(failing, { over: isPushed(scene, value), dt });
    if (failing.phase === "failing" && before === "running") onFailing?.();
    if (failing.phase === "paused" && before !== "paused") {
      slider.disabled = true;
      effect = mergeEffect(effectFor(scene, value), failureFx(failure.kind, failing, reduced));
      applyEffect();
      onPushed?.();
    }
    if (failing.phase !== "paused") {
      engine.tick(dt);
      effect = mergeEffect(effectFor(scene, value), failureFx(failure.kind, failing, reduced));
      applyEffect();
    }
    fitCamera(THREE, camera, engine.group, target, { ease: 0.15 });
    renderer.render(world, camera);
  }

  slider.addEventListener("input", () => {
    value = Number(slider.value);
  });
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  frame = requestAnimationFrame(tick);

  return {
    retry() {
      value = resetValueFor(scene);
      slider.value = String(value);
      slider.disabled = false;
      failing = startFailure();
      effect = effectFor(scene, value);
      last = performance.now();
      showReadout();
      onRetry?.();
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      engine.dispose();
      renderer.forceContextLoss();
      renderer.dispose();
      container.replaceChildren();
    },
  };
}
