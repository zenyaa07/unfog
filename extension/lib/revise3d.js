import * as THREE from "../vendor/three.module.js";
import { ballPath, LIMIT } from "./revise_scenes.js";
import { buildEngine } from "./engine3d.js";

const A = 0.4;
const PUSHED_AT = 1.6;
const HOP_MS = 260;
const EXPLODE_MS = 1200;
const ENGINE_PUSHED_AT = 0.6;
const COLORS = { bg: "#232323", curve: "#F4F1EC", ball: "#F0505A" };

export function mountRevise(container, scene, { onPushed } = {}) {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const canvas = document.createElement("canvas");
  canvas.className = "revise-canvas";
  const label = document.createElement("label");
  label.className = "revise-slider";
  const text = document.createElement("span");
  text.textContent = scene.sliderLabel;
  const slider = document.createElement("input");
  const isEngine = scene.id === "engine";
  Object.assign(
    slider,
    isEngine
      ? { type: "range", min: "0", max: "1", step: "0.02", value: "0.2" }
      : { type: "range", min: "0.2", max: "2.8", step: "0.05", value: "0.4" },
  );
  label.append(text, slider);
  container.replaceChildren(canvas, label);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(COLORS.bg, 1);
  const world = new THREE.Scene();
  if (isEngine) return mountEngine({ THREE, container, canvas, slider, renderer, world, reduced, onPushed });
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
    if (!pushed && Number(slider.value) > PUSHED_AT) {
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

function mountEngine({ THREE, container, canvas, slider, renderer, world, reduced, onPushed }) {
  const engine = buildEngine(THREE);
  world.add(engine.group, ...engine.lights);
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 1.6, 10);
  camera.lookAt(0, 0, 0);

  let frame = 0;
  let last = performance.now();
  let startedAt = last;
  let pushed = false;
  if (reduced) engine.setExplode(1);
  engine.setFanSpeed(Number(slider.value));

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }

  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (!reduced) engine.setExplode((now - startedAt) / EXPLODE_MS);
    engine.tick(now - last);
    last = now;
    renderer.render(world, camera);
  }

  slider.addEventListener("input", () => {
    const v = Number(slider.value);
    engine.setFanSpeed(v);
    if (!pushed && v > ENGINE_PUSHED_AT) {
      pushed = true;
      onPushed?.();
    }
  });
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  frame = requestAnimationFrame(tick);

  return {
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
