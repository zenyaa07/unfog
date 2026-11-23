import { PARTS, explodeOffset } from "./engine_parts.js";

const METAL = { metalness: 0.85, roughness: 0.3 };
const BASE_COLOR = "#B9BEC8";
const FOG_TINT = "#F0505A";
const FOG_TINT_MIX = 0.45;
const ASSEMBLED_GAP = 0.9;
const DEFAULT_FAN_SPEED = 0.2;
const RAD_PER_S_AT_FULL = 12;
const SPIN = { fan: 1, compressor: 1.4, turbine: 1.2 };
const PARTICLE_COUNT = 140;
const PARTICLE_COLOR = "#C9CED6";

function assembledX(index) {
  return (index - (PARTS.length - 1) / 2) * ASSEMBLED_GAP;
}

export function buildEngine(THREE, { envMap = null } = {}) {
  const group = new THREE.Group();
  const geometries = new Set();
  const materials = new Set();
  const baseColor = new THREE.Color(BASE_COLOR);
  const tint = new THREE.Color(FOG_TINT);

  const geo = (g) => {
    geometries.add(g);
    return g;
  };

  const instanced = [];
  const rx = new THREE.Matrix4();
  const lift = new THREE.Matrix4();
  const ry = new THREE.Matrix4();

  function bladeRing(material, count, rIn, rOut, chord, thickness, twist) {
    const mesh = new THREE.InstancedMesh(geo(new THREE.BoxGeometry(chord, rOut - rIn, thickness)), material, count);
    lift.makeTranslation(0, (rIn + rOut) / 2, 0);
    ry.makeRotationY(twist);
    for (let i = 0; i < count; i++) {
      rx.makeRotationX((i / count) * Math.PI * 2);
      mesh.setMatrixAt(i, rx.clone().multiply(lift).multiply(ry));
    }
    instanced.push(mesh);
    return mesh;
  }

  function hub(material, rBack, rFront, length, x = 0) {
    const mesh = new THREE.Mesh(geo(new THREE.CylinderGeometry(rFront, rBack, length, 32)), material);
    mesh.rotation.z = -Math.PI / 2;
    mesh.position.x = x;
    return mesh;
  }

  function casing(material, radius, length, x = 0) {
    const mesh = new THREE.Mesh(geo(new THREE.CylinderGeometry(radius, radius, length, 48, 1, true)), material);
    mesh.rotation.z = Math.PI / 2;
    mesh.position.x = x;
    return mesh;
  }

  const partGroups = new Map();
  const partMaterials = new Map();
  const rotors = [];

  function entry(part) {
    const g = new THREE.Group();
    g.name = part;
    const m = new THREE.MeshStandardMaterial({ color: baseColor, ...METAL, envMap, side: THREE.DoubleSide });
    materials.add(m);
    partGroups.set(part, g);
    partMaterials.set(part, [m]);
    group.add(g);
    return { g, m };
  }

  {
    const { g, m } = entry("fan");
    const rotor = new THREE.Group();
    rotor.add(bladeRing(m, 18, 0.14, 0.62, 0.16, 0.025, 0.55));
    const spinner = new THREE.Mesh(geo(new THREE.ConeGeometry(0.15, 0.32, 32)), m);
    spinner.rotation.z = -Math.PI / 2;
    spinner.position.x = -0.18;
    rotor.add(spinner, hub(m, 0.15, 0.15, 0.12, 0.02));
    g.add(rotor, casing(m, 0.66, 0.4));
    rotors.push({ node: rotor, part: "fan", dir: 1 });
  }

  {
    const { g, m } = entry("compressor");
    g.add(casing(m, 0.52, 0.8));
    for (let s = 0; s < 3; s++) {
      const rotor = new THREE.Group();
      rotor.position.x = -0.28 + s * 0.28;
      rotor.add(bladeRing(m, 22, 0.13, 0.5 - s * 0.05, 0.1, 0.018, 0.5));
      rotor.add(hub(m, 0.13, 0.13, 0.05));
      g.add(rotor);
      rotors.push({ node: rotor, part: "compressor", dir: s % 2 ? -1 : 1 });
    }
    g.add(hub(m, 0.12, 0.1, 0.8));
  }

  {
    const { g, m } = entry("combustion chamber");
    g.add(casing(m, 0.46, 0.8), casing(m, 0.32, 0.7), hub(m, 0.1, 0.1, 0.8));
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const injector = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.03, 0.045, 0.12, 12)), m);
      injector.rotation.z = Math.PI / 2;
      injector.position.set(-0.36, Math.cos(a) * 0.39, Math.sin(a) * 0.39);
      g.add(injector);
    }
  }

  {
    const { g, m } = entry("turbine");
    g.add(casing(m, 0.5, 0.8));
    for (let s = 0; s < 2; s++) {
      const rotor = new THREE.Group();
      rotor.position.x = -0.18 + s * 0.36;
      rotor.add(bladeRing(m, 26 - s * 2, 0.12, 0.47 + s * 0.02, 0.12, 0.02, -0.55));
      rotor.add(hub(m, 0.12, 0.12, 0.06));
      g.add(rotor);
      rotors.push({ node: rotor, part: "turbine", dir: 1 });
    }
    g.add(hub(m, 0.1, 0.1, 0.8));
  }

  {
    const { g, m } = entry("nozzle");
    const shell = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.34, 0.5, 0.8, 48, 1, true)), m);
    shell.rotation.z = Math.PI / 2;
    const plug = new THREE.Mesh(geo(new THREE.ConeGeometry(0.14, 0.6, 32)), m);
    plug.rotation.z = -Math.PI / 2;
    plug.position.x = 0.1;
    g.add(shell, plug);
  }

  const hemi = new THREE.HemisphereLight(0xdfe6ff, 0x30333a, 1.2);
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(2, 3, 2.5);
  const rim = new THREE.DirectionalLight(0x9fb4ff, 0.9);
  rim.position.set(-2.5, -1, -2);
  const lights = [hemi, key, rim];

  const particleGeo = geo(new THREE.BufferGeometry());
  const particleState = Array.from({ length: PARTICLE_COUNT }, (_, i) => ({
    u: i / PARTICLE_COUNT,
    angle: Math.random() * Math.PI * 2,
    radius: 0.08 + Math.random() * 0.34,
  }));
  particleGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(PARTICLE_COUNT * 3), 3));
  const particleMat = new THREE.PointsMaterial({ color: PARTICLE_COLOR, size: 0.035, transparent: true, opacity: 0.7, depthWrite: false });
  materials.add(particleMat);
  const particles = new THREE.Points(particleGeo, particleMat);
  particles.frustumCulled = false;
  group.add(particles);

  let explode = 0;
  let fanSpeed = DEFAULT_FAN_SPEED;

  function layout() {
    PARTS.forEach((part, i) => {
      partGroups.get(part).position.x = assembledX(i) + explodeOffset(i, explode);
    });
  }

  function placeParticles() {
    const centres = PARTS.map((part) => partGroups.get(part).position.x);
    const lead = 0.7;
    const xs = [centres[0] - lead, ...centres, centres[centres.length - 1] + lead];
    const attr = particleGeo.getAttribute("position");
    particleState.forEach((p, i) => {
      const f = p.u * (xs.length - 1);
      const k = Math.min(Math.floor(f), xs.length - 2);
      const x = xs[k] + (xs[k + 1] - xs[k]) * (f - k);
      attr.setXYZ(i, x, Math.cos(p.angle) * p.radius, Math.sin(p.angle) * p.radius);
    });
    attr.needsUpdate = true;
  }

  layout();
  placeParticles();

  return {
    group,
    lights,
    parts: partGroups,
    setExplode(t) {
      explode = Math.min(1, Math.max(0, t));
      layout();
      placeParticles();
    },
    setFanSpeed(v) {
      fanSpeed = Math.min(1, Math.max(0, v));
    },
    setFog(part, f) {
      const mats = partMaterials.get(part);
      if (!mats) return;
      const clamped = Math.min(1, Math.max(0, f));
      for (const m of mats) {
        m.opacity = 1 - clamped * 0.55;
        const fogged = clamped > 0;
        if (m.transparent !== fogged) {
          m.transparent = fogged;
          m.depthWrite = !fogged;
          m.needsUpdate = true;
        }
        m.color.copy(baseColor).lerp(tint, clamped * FOG_TINT_MIX);
      }
    },
    tick(dtMs) {
      const dt = dtMs / 1000;
      for (const r of rotors) r.node.rotation.x += r.dir * SPIN[r.part] * fanSpeed * RAD_PER_S_AT_FULL * dt;
      const flow = (0.04 + 0.3 * fanSpeed) * dt;
      for (const p of particleState) p.u = (p.u + flow) % 1;
      placeParticles();
    },
    dispose() {
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
      instanced.forEach((m) => m.dispose());
      lights.forEach((l) => l.dispose?.());
    },
  };
}
