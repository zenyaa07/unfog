import { PARTS, explodeOffset, stateLook, fitDistance, shaftSpan } from "./engine_parts.js";

export const BODY_SCALE = 0.7;
const GHOST = "#6B7280";
const STATIC = "#D9963A";
const ROTOR = "#7E8590";
const READ = "#60A5FA";
const OK = "#34D399";
const FLAME = "#FF7A1A";
const READ_GLOW = 0.35;
const READ_TINT = 0.35;
const OK_GLOW_MS = 1200;
const EXPLODE_SPACING = 1.5;
const DEFAULT_FAN_SPEED = 0.35;
const RAD_PER_S_AT_FULL = 9;
const FLOW_N = 420;
const Y_IN = 3.6;
const Y_OUT = -2.6;
const COOL = "#C9D6EA";
const HOT = "#FF8A3D";

export function buildEngine(THREE, { envMap = null, coolColor = COOL } = {}) {
  const geometries = new Set();
  const materials = new Set();
  const instanced = [];
  const own = (set, x) => (set.add(x), x);

  const group = new THREE.Group();
  // Modelled around Y (air flows from +Y to -Y), then laid on its side so air flows along -X.
  const body = new THREE.Group();
  body.rotation.z = -Math.PI / 2;
  body.scale.setScalar(BODY_SCALE);
  group.add(body);

  const parts = new Map();
  const mats = new Map();
  const rotors = new Map();
  const newMat = (base) => {
    const m = own(materials, new THREE.MeshStandardMaterial({ color: base, metalness: 0.85, roughness: 0.32, envMap, side: THREE.DoubleSide }));
    m.userData.base = new THREE.Color(base);
    return m;
  };
  const SHELL_OPACITY = 0.4;
  for (const p of PARTS) {
    const g = new THREE.Group();
    g.name = p;
    parts.set(p, g);
    mats.set(p, { static: newMat(STATIC), rotor: newMat(ROTOR) });
    if (p === "compressor") {
      const casing = newMat(STATIC);
      Object.assign(casing, { roughness: 0.45, transparent: true, depthWrite: false });
      casing.userData.shell = true;
      mats.get(p).casing = casing;
    }
    body.add(g);
  }
  const mat = (part, kind) => mats.get(part)[kind];
  const casingMat = own(materials, new THREE.MeshStandardMaterial({ color: STATIC, metalness: 0.6, roughness: 0.45, envMap, side: THREE.DoubleSide, transparent: true, opacity: SHELL_OPACITY, depthWrite: false }));
  const shaftMat = own(materials, new THREE.MeshStandardMaterial({ color: 0x4a4f58, metalness: 0.9, roughness: 0.25, envMap }));

  const lathe = (points, m, phiStart = 0, phiLength = Math.PI * 2) =>
    new THREE.Mesh(own(geometries, new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 72, phiStart, phiLength)), m);

  const spinners = [];
  function rotorOf(part, speed) {
    if (!rotors.has(part)) {
      const r = new THREE.Group();
      parts.get(part).add(r);
      rotors.set(part, r);
      spinners.push({ ring: r, speed });
    }
    return rotors.get(part);
  }

  // One InstancedMesh per blade family keeps a whole compressor or turbine to a handful of draw calls.
  const unitBlade = own(geometries, new THREE.BoxGeometry(1, 1, 1));
  unitBlade.translate(0.5, 0, 0);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  function bladeRows(parent, m, rows) {
    const inst = new THREE.InstancedMesh(unitBlade, m, rows.reduce((t, r) => t + r.n, 0));
    instanced.push(inst);
    let k = 0;
    for (const { y, rIn, rOut, n, chord, thick, twist = 0, phase = 0 } of rows) {
      for (let i = 0; i < n; i++) {
        const a = ((i + phase) / n) * Math.PI * 2;
        e.set(twist, a, 0, "YXZ");
        pos.set(Math.cos(a) * rIn, y, -Math.sin(a) * rIn);
        inst.setMatrixAt(k++, m4.compose(pos, q.setFromEuler(e), scl.set(rOut - rIn, thick, chord)));
      }
    }
    inst.computeBoundingSphere();
    parent.add(inst);
  }

  // Wide-chord fan blade: chord grows and twist eases off from root to tip.
  const FAN_IN = 0.34, FAN_OUT = 1.42, FAN_N = 24;
  const fanBlade = own(geometries, new THREE.BoxGeometry(1, 0.03, 1, 10, 1, 1));
  {
    const v = fanBlade.attributes.position;
    for (let i = 0; i < v.count; i++) {
      const u = v.getX(i) + 0.5;
      const chord = 0.36 + 0.22 * u;
      const ang = 0.95 - 0.6 * u;
      const y0 = v.getY(i), z0 = v.getZ(i) * chord;
      v.setXYZ(i, FAN_IN + u * (FAN_OUT - FAN_IN), y0 * Math.cos(ang) - z0 * Math.sin(ang), y0 * Math.sin(ang) + z0 * Math.cos(ang));
    }
    fanBlade.computeVertexNormals();
  }
  const fanRotor = rotorOf("fan", 1);
  const fanBlades = new THREE.InstancedMesh(fanBlade, mat("fan", "rotor"), FAN_N);
  instanced.push(fanBlades);
  for (let i = 0; i < FAN_N; i++) {
    fanBlades.setMatrixAt(i, m4.compose(pos.set(0, 2.85, 0), q.setFromEuler(e.set(0, (i / FAN_N) * Math.PI * 2, 0)), scl.set(1, 1, 1)));
  }
  fanBlades.computeBoundingSphere();
  fanRotor.add(fanBlades);
  fanRotor.add(lathe([[0, 3.6], [0.1, 3.55], [0.22, 3.38], [0.32, 3.15], [0.37, 2.9], [0.37, 2.62], [0.3, 2.55]], mat("fan", "rotor")));
  parts.get("fan").add(lathe([[1.46, 3.12], [1.5, 3.08], [1.5, 2.6], [1.46, 2.56]], mat("fan", "static")));
  bladeRows(parts.get("fan"), mat("fan", "static"), [{ y: 2.5, rIn: 0.36, rOut: 1.44, n: 40, chord: 0.12, thick: 0.02, twist: -0.35 }]);

  const compY = Array.from({ length: 11 }, (_, i) => 2.38 - i * 0.135);
  const compR = (y) => 0.48 + 0.32 * ((y - 1.0) / 1.38);
  const compRotor = rotorOf("compressor", 1.6);
  bladeRows(compRotor, mat("compressor", "rotor"), compY.map((y, i) => ({ y, rIn: 0.27, rOut: compR(y) - 0.02, n: 34 + i * 2, chord: 0.06, thick: 0.012, twist: 0.7 })));
  compRotor.add(lathe([[0.27, 2.45], [0.27, 0.95]], mat("compressor", "rotor")));
  bladeRows(parts.get("compressor"), mat("compressor", "static"), compY.slice(1).map((y, i) => ({ y: y + 0.0675, rIn: 0.29, rOut: compR(y + 0.0675), n: 40 + i * 2, chord: 0.05, thick: 0.01, twist: -0.6, phase: 0.5 })));
  parts.get("compressor").add(lathe([[0.82, 2.5], [0.64, 1.8], [0.5, 0.9]], mat("compressor", "casing")));

  const combustion = parts.get("combustion chamber");
  // Cut open on the same side as the nacelle so the burning channel inside shows.
  combustion.add(lathe([[0.4, 0.82], [0.62, 0.76], [0.68, 0.45], [0.62, 0.16], [0.4, 0.12]], mat("combustion chamber", "static"), Math.PI * 0.35, Math.PI * 1.45));
  combustion.add(lathe([[0.34, 0.8], [0.34, 0.12]], mat("combustion chamber", "rotor")));
  bladeRows(combustion, mat("combustion chamber", "static"), [{ y: 0.79, rIn: 0.44, rOut: 0.52, n: 16, chord: 0.05, thick: 0.05 }]);
  const flameMat = own(materials, new THREE.MeshBasicMaterial({ color: FLAME, transparent: true, opacity: 0 }));
  const flame = new THREE.Mesh(own(geometries, new THREE.TorusGeometry(0.5, 0.07, 16, 72)), flameMat);
  flame.rotation.x = Math.PI / 2;
  flame.position.y = 0.45;
  combustion.add(flame);

  const turbY = Array.from({ length: 6 }, (_, i) => -0.04 - i * 0.15);
  const turbR = (y) => 0.5 + 0.3 * (-y / 0.8);
  const turbRotor = rotorOf("turbine", 1.4);
  bladeRows(turbRotor, mat("turbine", "rotor"), turbY.map((y) => ({ y, rIn: 0.26, rOut: turbR(y) - 0.02, n: 46, chord: 0.07, thick: 0.014, twist: -0.75 })));
  turbRotor.add(lathe([[0.26, 0.04], [0.26, -0.84]], mat("turbine", "rotor")));
  bladeRows(parts.get("turbine"), mat("turbine", "static"), turbY.map((y) => ({ y: y + 0.075, rIn: 0.28, rOut: turbR(y + 0.075), n: 38, chord: 0.06, thick: 0.014, twist: 0.65, phase: 0.5 })));

  parts.get("nozzle").add(lathe([[0.82, -0.95], [0.74, -1.5], [0.6, -2.1]], mat("nozzle", "static")));
  parts.get("nozzle").add(lathe([[0.3, -0.95], [0.26, -1.4], [0.14, -1.95], [0, -2.25]], mat("nozzle", "rotor")));

  const shaft = new THREE.Mesh(own(geometries, new THREE.CylinderGeometry(0.07, 0.07, 1, 24)), shaftMat);
  const nacelle = lathe([[1.48, 3.25], [1.58, 3.15], [1.62, 2.4], [1.58, 1.2], [1.45, 0.2], [1.3, -0.3]], casingMat, Math.PI * 0.35, Math.PI * 1.45);
  const lip = new THREE.Mesh(own(geometries, new THREE.TorusGeometry(1.53, 0.07, 16, 96)), casingMat);
  lip.rotation.x = Math.PI / 2;
  lip.position.y = 3.22;
  body.add(shaft, nacelle, lip);

  // Each part group sits at its own centre so callers (AR cards, pins) can read a real position.
  const home = new Map();
  const box = new THREE.Box3();
  const centre = new THREE.Vector3();
  for (const [p, g] of parts) {
    box.makeEmpty();
    g.children.forEach((c) => box.expandByObject(c));
    box.getCenter(centre);
    centre.x = centre.z = 0;
    g.children.forEach((c) => c.position.sub(centre));
    g.position.copy(centre);
    home.set(p, centre.clone());
  }

  const flow = Array.from({ length: FLOW_N }, (_, i) => ({
    bypass: i % 3 !== 0,
    a: Math.random() * Math.PI * 2,
    y: Y_IN - Math.random() * (Y_IN - Y_OUT),
    r: Math.random(),
  }));
  const flowPos = new Float32Array(FLOW_N * 3);
  const flowCol = new Float32Array(FLOW_N * 3);
  const flowGeo = own(geometries, new THREE.BufferGeometry());
  flowGeo.setAttribute("position", new THREE.BufferAttribute(flowPos, 3));
  flowGeo.setAttribute("color", new THREE.BufferAttribute(flowCol, 3));
  const flowPts = new THREE.Points(flowGeo, own(materials, new THREE.PointsMaterial({ size: 0.035, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false })));
  flowPts.frustumCulled = false;
  body.add(flowPts);
  const cool = new THREE.Color(coolColor), hot = new THREE.Color(HOT), mix = new THREE.Color();
  const coreRadius = (y) => {
    if (y > 2.4) return 0.32 + 0.5 * Math.min(1, y - 2.4);
    if (y > 0.8) return 0.3 + 0.35 * ((y - 0.8) / 1.6);
    if (y > -0.9) return 0.3 + 0.3 * ((0.8 - y) / 1.7);
    return 0.35;
  };
  function tickFlow(dt) {
    for (let i = 0; i < FLOW_N; i++) {
      const f = flow[i];
      f.y -= (f.bypass ? 2.2 : f.y < 0.4 ? 3.2 : 1.6) * dt;
      if (f.y < Y_OUT) {
        f.y = Y_IN;
        f.a = Math.random() * Math.PI * 2;
      }
      if (!f.bypass) f.a += dt * 1.5;
      const r = f.bypass ? (f.y > -0.3 ? 0.95 + f.r * 0.5 : 0.9 + f.r * 0.6) : coreRadius(f.y) * (0.4 + f.r * 0.6);
      const k = i * 3;
      flowPos[k] = Math.cos(f.a) * r;
      flowPos[k + 1] = f.y;
      flowPos[k + 2] = Math.sin(f.a) * r;
      const heat = f.bypass ? 0 : clamp((0.6 - f.y) / 0.6) * clamp((f.y + 2.6) / 1.5);
      mix.copy(cool).lerp(hot, heat);
      flowCol[k] = mix.r;
      flowCol[k + 1] = mix.g;
      flowCol[k + 2] = mix.b;
    }
    flowGeo.attributes.position.needsUpdate = true;
    flowGeo.attributes.color.needsUpdate = true;
  }
  tickFlow(0);

  const hemi = new THREE.HemisphereLight(0xdfe7ff, 0x1a1f2e, 1.1);
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(5, 6, 4);
  const rim = new THREE.DirectionalLight(0x88aaff, 1.6);
  rim.position.set(-6, 2, -5);
  const lights = [hemi, key, rim];

  const ghost = new THREE.Color(GHOST), blue = new THREE.Color(READ), green = new THREE.Color(OK), black = new THREE.Color(0);
  const states = new Map(PARTS.map((p) => [p, "ok"]));
  const glowUntil = new Map();
  let explode = 0;
  let fanSpeed = DEFAULT_FAN_SPEED;
  let clock = 0;

  const partMats = (part) => Object.values(mats.get(part));
  const looks = new Map();
  function look(part, l) {
    looks.set(part, l);
    for (const m of partMats(part)) {
      if (m.userData.shell) {
        m.opacity = l.opacity * SHELL_OPACITY * (1 - explode);
        m.color.copy(m.userData.base);
        if (!l.metal) m.color.lerp(l.outline ? blue : ghost, l.outline ? READ_TINT : 0.6);
        m.metalness = l.metal ? 0.6 : 0.35;
        m.emissive.copy(l.outline ? blue : black).multiplyScalar(READ_GLOW);
        continue;
      }
      if (m.transparent !== l.transparent) {
        m.transparent = l.transparent;
        m.depthWrite = !l.transparent;
        m.needsUpdate = true;
      }
      m.opacity = l.opacity;
      const base = m.userData.base;
      if (l.metal) m.color.copy(base);
      else if (l.outline) m.color.copy(base).lerp(blue, READ_TINT);
      else m.color.copy(base).lerp(ghost, 0.6);
      m.metalness = l.metal ? 0.85 : 0.35;
      m.emissive.copy(l.outline ? blue : black).multiplyScalar(READ_GLOW);
    }
  }

  const ghostOpacity = stateLook("none").opacity;
  function shellFade() {
    const allNone = PARTS.every((p) => states.get(p) === "none");
    casingMat.opacity = SHELL_OPACITY * (1 - explode) * (allNone ? ghostOpacity : 1);
  }

  const ends = [home.get("fan").y + 0.8, home.get("nozzle").y - 0.6];
  function layout() {
    PARTS.forEach((p, i) => {
      parts.get(p).position.copy(home.get(p));
      parts.get(p).position.y -= explodeOffset(i, explode, EXPLODE_SPACING);
    });
    const span = shaftSpan([ends[0] - explodeOffset(0, explode, EXPLODE_SPACING), ends[1] - explodeOffset(PARTS.length - 1, explode, EXPLODE_SPACING)]);
    shaft.position.y = span.centre;
    shaft.scale.y = span.length;
    flowPts.visible = explode < 0.3;
    if (looks.has("compressor")) look("compressor", looks.get("compressor"));
    shellFade();
    nacelle.visible = lip.visible = explode < 0.95;
  }
  layout();
  for (const p of PARTS) look(p, stateLook("ok"));

  return {
    group,
    lights,
    parts,
    setState(part, state) {
      if (!mats.has(part)) return;
      const was = states.get(part);
      states.set(part, state);
      look(part, stateLook(state));
      shellFade();
      if (state === "ok" && was !== "ok") glowUntil.set(part, clock + OK_GLOW_MS);
    },
    state: (part) => states.get(part),
    get explode() {
      return explode;
    },
    setExplode(t) {
      explode = clamp(t);
      layout();
    },
    setFanSpeed(v) {
      fanSpeed = clamp(v);
    },
    setFog(part, f) {
      if (!mats.has(part)) return;
      const c = clamp(f);
      look(part, { transparent: c > 0, opacity: 1 - c * 0.86, metal: c < 0.5, outline: false });
      states.set(part, c < 0.5 ? "ok" : "none");
      shellFade();
      glowUntil.delete(part);
    },
    tick(dtMs) {
      clock += dtMs;
      const dt = dtMs / 1000;
      for (const s of spinners) s.ring.rotation.y += s.speed * fanSpeed * RAD_PER_S_AT_FULL * dt;
      if (flowPts.visible) tickFlow(dt * (0.4 + fanSpeed));
      for (const p of PARTS) {
        const left = (glowUntil.get(p) ?? 0) - clock;
        if (states.get(p) === "ok" && left > -100) for (const m of partMats(p)) m.emissive.copy(green).multiplyScalar(0.7 * Math.max(0, left) / OK_GLOW_MS);
      }
      flameMat.opacity = states.get("combustion chamber") === "ok" ? 0.75 + 0.2 * Math.sin(clock / 120) : 0;
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      instanced.forEach((m) => m.dispose());
      lights.forEach((l) => l.dispose?.());
    },
  };
}

function clamp(v) {
  return Math.min(1, Math.max(0, v));
}

const fitScratch = new WeakMap();

// The bounding sphere is cached per object and refreshed only when `explode` changes; callers that omit it get a fresh sphere every call.
export function boundsOf(THREE, object, explode) {
  let c = fitScratch.get(object);
  if (!c) {
    c = { box: new THREE.Box3(), sphere: new THREE.Sphere(), dir: new THREE.Vector3(), want: new THREE.Vector3(), explode: NaN };
    fitScratch.set(object, c);
  }
  if (explode === undefined || explode !== c.explode) {
    c.box.setFromObject(object).getBoundingSphere(c.sphere);
    c.explode = explode ?? NaN;
  }
  return c;
}

// Moves the camera so the object's bounding sphere fills the view at any aspect, e.g. the narrow side panel.
export function fitCamera(THREE, camera, object, target, { ease = 1, explode } = {}) {
  const c = boundsOf(THREE, object, explode);
  const { sphere, dir, want } = c;
  target.lerp(sphere.center, ease);
  dir.copy(camera.position).sub(target).normalize();
  want.copy(target).add(dir.multiplyScalar(fitDistance(sphere.radius, camera.fov, camera.aspect)));
  camera.position.lerp(want, ease);
  camera.lookAt(target);
}

export function studioEnv(THREE, renderer) {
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
  room.traverse((o) => o.isMesh && (o.geometry.dispose(), o.material.dispose()));
  return env;
}
