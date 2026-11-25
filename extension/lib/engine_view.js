import * as THREE from "../vendor/three.module.js";
import { OrbitControls } from "../vendor/addons/controls/OrbitControls.js";
import { buildEngine, fitCamera, boundsOf, studioEnv } from "./engine3d.js";
import { weekFog, weekDayAt, WEEK_DAYS } from "./fog_return.js";
import { PARTS, partFor, partStages, branchMarks, layoutLabels, linkParts } from "./engine_parts.js";

const FIT_EASE = 0.12;
const FOCUS_ZOOM = 0.55;
const ARC_LIFT = 1.1;
const SHOW_ALL_AT = 0.5;
const WEEK_MS = 4000;
const SVG_NS = "http://www.w3.org/2000/svg";
const CSS = `
.engine-tag { position: fixed; left: 0; top: 0; font: 500 11px Inter, sans-serif; letter-spacing: .02em; padding: 4px 9px; border-radius: 6px; white-space: nowrap; pointer-events: none; border: 1px solid rgba(255,255,255,0.14); background: rgba(9,12,20,0.88); color: #E5E7EB; opacity: 0; transition: opacity .2s; }
.engine-tag.show { opacity: 1; }
.engine-leaders { position: fixed; inset: 0; width: 100vw; height: 100vh; pointer-events: none; overflow: visible; }
.engine-leaders line { stroke: rgba(229,231,235,0.55); stroke-width: 1; }
.engine-leaders circle { fill: #E5E7EB; }
.engine-tag.read { border-color: #60A5FA; color: #BFDBFE; }
.engine-tag.ok { border-color: #34D399; color: #A7F3D0; }
.engine-tag.connected { border-color: #FBBF24; color: #FEF3C7; box-shadow: 0 0 10px rgba(251,191,36,0.55); }
.engine-pin { position: fixed; transform: translate(-50%, -50%); width: 12px; height: 12px; border-radius: 50%; background: #F59E0B; border: 2px solid #111827; cursor: pointer; padding: 0; }
.engine-pin:hover::after, .engine-pin:focus-visible::after { content: attr(data-title); position: absolute; left: 16px; top: -4px; font: 500 11px Inter, sans-serif; white-space: nowrap; padding: 2px 6px; border-radius: 6px; background: rgba(17,24,39,0.9); color: #F3F4F6; }
`;

function webglAvailable() {
  try {
    return !!document.createElement("canvas").getContext("webgl2");
  } catch {
    return false;
  }
}

export function createEngineView(canvas, { onSelect, onWeek } = {}) {
  if (!webglAvailable()) throw new Error("WebGL unavailable");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (!document.getElementById("engine-view-css")) {
    document.head.append(Object.assign(document.createElement("style"), { id: "engine-view-css", textContent: CSS }));
  }

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.setClearColor(0x0b1020, 1);
  const scene = new THREE.Scene();
  const env = studioEnv(THREE, renderer);
  const engine = buildEngine(THREE, { envMap: env });
  scene.background = backdrop();
  const fill = new THREE.DirectionalLight(0xffe2c0, 0.6);
  fill.position.set(-4, 3, 6);
  const top = new THREE.DirectionalLight(0xffffff, 0.8);
  top.position.set(0, 8, 0);
  const floorY = new THREE.Box3().setFromObject(engine.group).min.y - 0.12;
  const floor = shadow(floorY);
  const grid = gridFloor(floorY - 0.005);
  scene.add(engine.group, ...engine.lights, fill, top, floor, grid);

  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
  camera.position.set(4.6, 1.8, 4.6);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.enableZoom = false;
  controls.autoRotate = !reduced;
  controls.autoRotateSpeed = 0.5;

  const tags = new Map(PARTS.map((p) => {
    const el = document.createElement("div");
    el.className = "engine-tag";
    el.textContent = p[0].toUpperCase() + p.slice(1);
    document.body.append(el);
    return [p, el];
  }));
  const tagSize = new Map();
  const measure = () => tags.forEach((el, p) => tagSize.set(p, { w: el.offsetWidth, h: el.offsetHeight }));
  measure();
  document.fonts?.ready.then(measure);
  const leaders = document.createElementNS(SVG_NS, "svg");
  leaders.classList.add("engine-leaders");
  document.body.append(leaders);
  const leader = new Map(PARTS.map((p) => {
    const line = document.createElementNS(SVG_NS, "line");
    const dot = document.createElementNS(SVG_NS, "circle");
    dot.setAttribute("r", "2");
    leaders.append(line, dot);
    return [p, { line, dot }];
  }));
  let pins = [];
  let arcs = [];
  let session = null;
  let hovered = null;
  let selected = null;
  let dragging = false;
  let weekDay = null;
  let weekRaf = 0;
  controls.addEventListener("start", () => (dragging = true));
  controls.addEventListener("end", () => (dragging = false));

  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  function partAt(e) {
    const r = canvas.getBoundingClientRect();
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    for (const hit of ray.intersectObjects([...engine.parts.values()], true)) {
      let o = hit.object;
      while (o && !engine.parts.has(o.name)) o = o.parent;
      if (o) return o.name;
    }
    return null;
  }
  const onMove = (e) => (hovered = partAt(e));
  const onLeave = () => (hovered = null);
  let downAt = null;
  const onDown = (e) => (downAt = [e.clientX, e.clientY]);
  const onUp = (e) => {
    if (!downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
    const part = partAt(e);
    selected = part;
    controls.autoRotate = !part && !reduced;
    const piece = part && session?.pieces.find((p) => partFor(p.label) === part);
    if (piece) onSelect?.(piece.id);
  };
  canvas.addEventListener("pointermove", onMove);
  canvas.addEventListener("pointerleave", onLeave);
  canvas.addEventListener("pointerdown", onDown);
  canvas.addEventListener("pointerup", onUp);

  function update(next) {
    session = next;
    for (const [part, stage] of partStages(session)) {
      const state = stage === "connected" ? "ok" : stage;
      engine.setState(part, state);
      tags.get(part).classList.toggle("read", state === "read");
      tags.get(part).classList.toggle("ok", stage === "ok");
      tags.get(part).classList.toggle("connected", stage === "connected");
    }
    if (weekDay != null) showDay(weekDay);
    pins.forEach((p) => p.el.remove());
    arcs.forEach((a) => (scene.remove(a.line), a.line.geometry.dispose(), a.line.material.dispose()));
    pins = [];
    arcs = [];
    const pairId = (x, y) => [x, y].sort().join("|");
    const linked = new Set((session.links ?? []).map((k) => pairId(...linkParts(k))));
    for (const mark of branchMarks(session)) {
      if (mark.type === "arc" && linked.has(pairId(mark.from, mark.to))) continue;
      if (mark.type === "pin") {
        const el = document.createElement("button");
        el.type = "button";
        el.className = "engine-pin";
        el.dataset.title = mark.title;
        el.setAttribute("aria-label", mark.title);
        el.addEventListener("click", () => mark.url && window.open(mark.url, "_blank", "noopener"));
        document.body.append(el);
        pins.push({ el, part: mark.part, n: pins.filter((p) => p.part === mark.part).length });
      } else {
        const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineDashedMaterial({ color: 0xf59e0b, dashSize: 0.12, gapSize: 0.08, transparent: true, opacity: 0.9 }));
        scene.add(line);
        arcs.push({ line, from: mark.from, to: mark.to });
      }
    }
    for (const key of session.links ?? []) {
      const [from, to] = linkParts(key);
      const line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xfbbf24, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthTest: false }));
      const glow = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xfde68a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthTest: false }));
      line.renderOrder = glow.renderOrder = 2;
      scene.add(line, glow);
      arcs.push({ line, from, to, lift: -ARC_LIFT * 0.6 }, { line: glow, from, to, lift: -ARC_LIFT * 0.6, glow: true });
    }
  }

  function showDay(day) {
    weekDay = day;
    const fog = weekFog(session, day);
    for (const [part, stage] of partStages(session)) {
      if (stage === "ok" || stage === "connected") engine.setFog(part, fog.get(part));
    }
  }
  function weekStop() {
    cancelAnimationFrame(weekRaf);
    weekRaf = 0;
  }
  function weekPlay() {
    weekStop();
    if (reduced) {
      showDay(WEEK_DAYS);
      onWeek?.({ day: WEEK_DAYS, playing: false });
      return;
    }
    const began = performance.now();
    const step = (now) => {
      const day = weekDayAt(now - began, WEEK_MS);
      showDay(day);
      const playing = day < WEEK_DAYS;
      onWeek?.({ day, playing });
      weekRaf = playing ? requestAnimationFrame(step) : 0;
    };
    weekRaf = requestAnimationFrame(step);
  }
  function weekScrub(day) {
    weekStop();
    showDay(Math.min(WEEK_DAYS, Math.max(0, day)));
    onWeek?.({ day: weekDay, playing: false });
  }
  function weekReset() {
    weekStop();
    weekDay = null;
    if (session) update(session);
    onWeek?.(null);
  }

  const a = new THREE.Vector3(), b = new THREE.Vector3(), tmp = new THREE.Vector3(), mid = new THREE.Vector3(), dirV = new THREE.Vector3();
  const target = controls.target;
  function place() {
    for (const arc of arcs) {
      engine.parts.get(arc.from).getWorldPosition(a);
      engine.parts.get(arc.to).getWorldPosition(b);
      mid.copy(a).add(b).multiplyScalar(0.5);
      mid.y += arc.lift ?? ARC_LIFT;
      if (arc.glow) mid.y += 0.04, a.y += 0.04, b.y += 0.04;
      arc.line.geometry.setFromPoints(new THREE.QuadraticBezierCurve3(a, mid, b).getPoints(32));
      arc.line.computeLineDistances();
    }
    const r = canvas.getBoundingClientRect();
    const toScreen = (v, el, dy = 0) => {
      v.project(camera);
      el.style.left = `${r.left + ((v.x + 1) / 2) * r.width}px`;
      el.style.top = `${r.top + ((1 - v.y) / 2) * r.height + dy}px`;
      el.hidden = v.z > 1 || r.width === 0;
    };
    const all = engine.explode >= SHOW_ALL_AT;
    const items = [];
    for (const [part, el] of tags) {
      engine.parts.get(part).getWorldPosition(tmp).project(camera);
      const show = (all || part === hovered || part === selected) && tmp.z <= 1 && r.width > 0;
      el.classList.toggle("show", show);
      const { line, dot } = leader.get(part);
      line.style.display = dot.style.display = "none";
      if (!show) continue;
      items.push({ id: part, x: r.left + ((tmp.x + 1) / 2) * r.width, y: r.top + ((1 - tmp.y) / 2) * r.height, w: tagSize.get(part).w, h: tagSize.get(part).h });
    }
    for (const t of layoutLabels(items, { bounds: { left: r.left, right: r.right } })) {
      tags.get(t.id).style.transform = `translate(${t.left}px, ${t.top}px)`;
      const { line, dot } = leader.get(t.id);
      line.setAttribute("x1", t.left + t.w / 2);
      line.setAttribute("y1", t.above ? t.top + t.h : t.top);
      line.setAttribute("x2", t.ax);
      line.setAttribute("y2", t.ay);
      dot.setAttribute("cx", t.ax);
      dot.setAttribute("cy", t.ay);
      line.style.display = dot.style.display = "";
    }
    for (const pin of pins) {
      engine.parts.get(pin.part).getWorldPosition(tmp);
      tmp.y += 0.75 + pin.n * 0.25;
      toScreen(tmp, pin.el);
    }
  }

  function resize() {
    const w = canvas.clientWidth || 1;
    const h = canvas.clientHeight || 1;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(canvas);
  resize();
  fitCamera(THREE, camera, engine.group, target);

  let frame = 0;
  let last = performance.now();
  function tick(now) {
    frame = requestAnimationFrame(tick);
    engine.tick(reduced ? 0 : Math.min(100, Math.max(0, now - last)));
    last = now;
    if (dragging) {
      // leave the camera to the user while they orbit
    } else if (selected) {
      engine.parts.get(selected).getWorldPosition(tmp);
      target.lerp(tmp, FIT_EASE);
      const dir = dirV.copy(camera.position).sub(target).normalize();
      const sphere = boundsOf(THREE, engine.group, engine.explode).sphere;
      const dist = camera.position.distanceTo(target);
      const want = Math.max(2, sphere.radius * 2.6 * FOCUS_ZOOM);
      camera.position.copy(target).add(dir.multiplyScalar(dist + (want - dist) * FIT_EASE));
    } else {
      fitCamera(THREE, camera, engine.group, target, { ease: FIT_EASE, explode: engine.explode });
    }
    controls.update();
    renderer.render(scene, camera);
    place();
  }
  frame = requestAnimationFrame(tick);

  return {
    update,
    engine,
    week: { play: weekPlay, scrub: weekScrub, reset: weekReset },
    select(part) {
      selected = part;
    },
    dispose() {
      cancelAnimationFrame(frame);
      weekStop();
      observer.disconnect();
      canvas.removeEventListener("pointermove", onMove);
      canvas.removeEventListener("pointerleave", onLeave);
      canvas.removeEventListener("pointerdown", onDown);
      canvas.removeEventListener("pointerup", onUp);
      tags.forEach((el) => el.remove());
      leaders.remove();
      pins.forEach((p) => p.el.remove());
      arcs.forEach((x) => (x.line.geometry.dispose(), x.line.material.dispose()));
      controls.dispose();
      engine.dispose();
      env.dispose();
      floor.material.map.dispose();
      floor.material.dispose();
      floor.geometry.dispose();
      grid.material.map.dispose();
      grid.material.dispose();
      grid.geometry.dispose();
      scene.background.dispose();
      fill.dispose();
      top.dispose();
      renderer.forceContextLoss();
      renderer.dispose();
    },
  };
}

function canvasTexture(size, draw) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  draw(c.getContext("2d"), size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function backdrop() {
  return canvasTexture(256, (g, n) => {
    const grad = g.createLinearGradient(0, 0, 0, n);
    grad.addColorStop(0, "#1b2335");
    grad.addColorStop(0.6, "#0d1322");
    grad.addColorStop(1, "#070a13");
    g.fillStyle = grad;
    g.fillRect(0, 0, n, n);
  });
}

// Lines are drawn into a texture with a radial alpha mask so the grid fades out instead of ending at a hard edge.
export function gridFloor(y) {
  const cells = 24;
  const tex = canvasTexture(1024, (g, n) => {
    g.strokeStyle = "rgba(180,195,225,0.55)";
    g.lineWidth = 1.5;
    for (let i = 0; i <= cells; i++) {
      const p = (i / cells) * n;
      g.beginPath();
      g.moveTo(p, 0);
      g.lineTo(p, n);
      g.moveTo(0, p);
      g.lineTo(n, p);
      g.stroke();
    }
    g.globalCompositeOperation = "destination-in";
    const mask = g.createRadialGradient(n / 2, n / 2, 0, n / 2, n / 2, n / 2);
    mask.addColorStop(0, "rgba(0,0,0,0.5)");
    mask.addColorStop(0.55, "rgba(0,0,0,0.2)");
    mask.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = mask;
    g.fillRect(0, 0, n, n);
  });
  tex.anisotropy = 4;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  return mesh;
}

export function shadow(y) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, "rgba(0,0,0,0.5)");
  grad.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.8), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = y;
  return mesh;
}
