import * as THREE from "./vendor/three.module.js";
import { buildEngine, studioEnv } from "./lib/engine3d.js";
import { PARTS } from "./lib/engine_parts.js";
import { NODES, EDGES } from "./lib/concept_graph.js";

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const GOLD = new THREE.Color("#D9A441");
const GREEN = new THREE.Color("#4FD08A");

function stage(canvas, cameraZ) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setClearColor(0x0d1322, 1);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  scene.environment = studioEnv(THREE, renderer);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x303030, 1.2));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(5, 8, 7);
  scene.add(sun);
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(0, 0.8, cameraZ);
  camera.lookAt(0, 0.3, 0);
  const fit = () => {
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    camera.aspect = canvas.clientWidth / canvas.clientHeight;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(fit).observe(canvas);
  fit();
  return { renderer, scene, camera };
}

function enginePreview(canvas) {
  const s = stage(canvas, 6);
  const engine = buildEngine(THREE, { envMap: s.scene.environment, coolColor: "#3B9BFF" });
  // Every part understood, so the preview shows the finished gold engine.
  PARTS.forEach((p) => engine.setFog(p, 0));
  engine.setFanSpeed(0.6);
  // Airflow points are sized in world units and would look like squares at this scale.
  engine.group.traverse((o) => { if (o.isPoints) o.visible = false; });
  s.scene.add(...engine.lights);
  const box = new THREE.Box3().setFromObject(engine.group);
  engine.group.position.sub(box.getCenter(new THREE.Vector3()));
  const pivot = new THREE.Group();
  pivot.scale.setScalar(5.2 / box.getSize(new THREE.Vector3()).length());
  pivot.position.y = 0.45;
  pivot.add(engine.group);
  s.scene.add(pivot);
  let last = 0;
  return (t) => {
    engine.tick(last ? Math.min(100, t - last) : 0);
    last = t;
    // Sway around the side view instead of spinning, so it never shows end-on.
    pivot.rotation.y = -0.45 + 0.3 * Math.sin(t * 0.0004);
    s.renderer.render(s.scene, s.camera);
  };
}

function graphPreview(canvas) {
  const s = stage(canvas, 9);
  const group = new THREE.Group();
  group.position.y = 0.5;
  s.scene.add(group);
  const sphere = new THREE.SphereGeometry(1, 32, 16);
  const core = new THREE.Mesh(sphere, new THREE.MeshStandardMaterial({ color: GOLD, metalness: 1, roughness: 0.28 }));
  core.scale.setScalar(0.85);
  group.add(core);
  const at = NODES.map((_, i) => {
    const a = (i / NODES.length) * Math.PI * 2 + Math.PI / 2;
    return new THREE.Vector3(Math.cos(a) * 3, Math.sin(a) * 1.9, Math.sin(a * 2) * 0.6);
  });
  const nodeMat = new THREE.MeshStandardMaterial({ color: GREEN, emissive: GREEN, emissiveIntensity: 0.5, roughness: 0.25 });
  for (const p of at) {
    const m = new THREE.Mesh(sphere, nodeMat);
    m.scale.setScalar(0.3);
    m.position.copy(p);
    group.add(m);
  }
  const index = new Map(NODES.map((n, i) => [n.id, i]));
  const pairs = [...EDGES.map(([a, b]) => [at[index.get(a)], at[index.get(b)]]), ...at.map((p) => [new THREE.Vector3(), p])];
  group.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pairs.flat()), new THREE.LineBasicMaterial({ color: 0x9fd8ff, transparent: true, opacity: 0.5 })));
  const pulseMat = new THREE.MeshBasicMaterial({ color: 0xcfeeff });
  const pulses = pairs.map(() => {
    const m = new THREE.Mesh(sphere, pulseMat);
    m.scale.setScalar(0.07);
    group.add(m);
    return m;
  });
  return (t) => {
    group.rotation.y = t * 0.0003;
    pulses.forEach((m, k) => m.position.lerpVectors(pairs[k][0], pairs[k][1], (t * 0.0004 + k * 0.17) % 1));
    s.renderer.render(s.scene, s.camera);
  };
}

const draws = [enginePreview(document.getElementById("engine-preview")), graphPreview(document.getElementById("graph-preview"))];
const loop = (t) => {
  draws.forEach((d) => d(t));
  if (!reduced) requestAnimationFrame(loop);
};
requestAnimationFrame(loop);
