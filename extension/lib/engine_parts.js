export const PARTS = ["fan", "compressor", "combustion chamber", "turbine", "nozzle"];

const SPACING = 1.4;
const ALIASES = [["combustor", "combustion chamber"]];

export function partFor(label) {
  const text = String(label ?? "").trim().toLowerCase();
  if (!text) return null;
  const has = (word) => new RegExp("\\b" + word + "s?\\b").test(text);
  for (const [alias, part] of ALIASES) if (has(alias)) return part;
  return PARTS.find(has) ?? null;
}

export function explodeOffset(index, t, spacing = SPACING) {
  return (index - (PARTS.length - 1) / 2) * spacing * t + 0;
}

export function shaftSpan(ys, pad = 0) {
  const lo = Math.min(...ys) - pad;
  const hi = Math.max(...ys) + pad;
  return { centre: (lo + hi) / 2, length: hi - lo };
}

// Tags alternate above and below in x order, each row on one shared line, then are pushed apart and recentred.
export function layoutLabels(items, { lead = 28, gap = 8, bounds = null } = {}) {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  const rows = [[], []];
  sorted.forEach((it, i) => rows[i % 2].push(it));
  const out = [];
  rows.forEach((row, r) => {
    if (!row.length) return;
    const above = r === 0;
    const h = Math.max(...row.map((it) => it.h));
    const top = above ? Math.min(...row.map((it) => it.y)) - lead - h : Math.max(...row.map((it) => it.y)) + lead;
    const lefts = [];
    let shift = 0;
    row.forEach((it, i) => {
      const want = it.x - it.w / 2;
      const left = i ? Math.max(want, lefts[i - 1] + row[i - 1].w + gap) : want;
      lefts.push(left);
      shift += left - want;
    });
    shift /= row.length;
    let dx = -shift;
    if (bounds) {
      const last = row.length - 1;
      const over = lefts[last] + row[last].w + dx - bounds.right;
      if (over > 0) dx -= over;
      const under = bounds.left - (lefts[0] + dx);
      if (under > 0) dx += under;
    }
    row.forEach((it, i) => out.push({ id: it.id, left: lefts[i] + dx, top, w: it.w, h: it.h, above, ax: it.x, ay: it.y }));
  });
  return out.sort((a, b) => a.ax - b.ax);
}

const STATE_OF = { red: "none", yellow: "read", green: "ok" };
const RANK = { none: 0, read: 1, ok: 2 };
const MIN_ENGINE_PARTS = 3;
const FIT_MARGIN = 0.85;

export function partStates(session) {
  const out = new Map(PARTS.map((p) => [p, "none"]));
  for (const piece of session.pieces) {
    const part = partFor(piece.label);
    const s = STATE_OF[piece.state] ?? "none";
    if (part && RANK[s] > RANK[out.get(part)]) out.set(part, s);
  }
  return out;
}

export function viewFor(session) {
  const parts = new Set(session.pieces.map((p) => partFor(p.label)).filter(Boolean));
  return parts.size >= MIN_ENGINE_PARTS ? "engine" : "map";
}

export function branchMarks(session) {
  const byId = new Map(session.pieces.map((p) => [p.id, p]));
  const marks = [];
  for (const b of session.branches ?? []) {
    const from = partFor(byId.get(b.targetPieceId)?.label);
    if (!from) continue;
    const others = PARTS.filter((p) => p !== from && new RegExp("\\b" + p + "s?\\b", "i").test(b.title));
    marks.push(others.length
      ? { type: "arc", from, to: others[0], title: b.title, url: b.url }
      : { type: "pin", part: from, title: b.title, url: b.url });
  }
  return marks;
}

export function stateLook(state) {
  if (state === "ok") return { transparent: false, opacity: 1, metal: true, outline: false };
  if (state === "read") return { transparent: false, opacity: 1, metal: false, outline: true };
  return { transparent: true, opacity: 0.14, metal: false, outline: false };
}

export function fitDistance(radius, fovDeg, aspect, margin = FIT_MARGIN) {
  const v = (fovDeg * Math.PI) / 360;
  const h = Math.atan(Math.tan(v) * aspect);
  return (radius * margin) / Math.sin(Math.min(v, h));
}

const PAIRS = [["fan", "compressor"], ["compressor", "combustion chamber"], ["combustion chamber", "turbine"], ["turbine", "nozzle"], ["turbine", "compressor"], ["turbine", "fan"]];
const order = (a, b) => [a, b].sort((x, y) => PARTS.indexOf(x) - PARTS.indexOf(y)).join("|");
export const LINKS = PAIRS.map(([a, b]) => order(a, b));

export function linkKey(a, b) {
  const pa = partFor(a), pb = partFor(b);
  if (!pa || !pb || pa === pb) return null;
  const key = order(pa, pb);
  return LINKS.includes(key) ? key : null;
}

export function linkParts(key) {
  return key.split("|");
}

export function linkLabel(key) {
  const [a, b] = linkParts(key);
  return `${a[0].toUpperCase()}${a.slice(1)} and ${b}`;
}

export function linksNamed(text) {
  const named = PARTS.filter((p) => new RegExp("\\b" + p + "s?\\b", "i").test(text) || (p === "combustion chamber" && /\bcombustors?\b/i.test(text)));
  return LINKS.filter((k) => linkParts(k).every((p) => named.includes(p)));
}

export function linksFromGrade({ verdict, question, link }) {
  if (verdict !== "understood") return [];
  if (link) return LINKS.includes(link) ? [link] : [];
  return linksNamed(question ?? "");
}

export function connectedParts(session) {
  const states = partStates(session);
  const links = session.links ?? [];
  return new Set(PARTS.filter((p) => states.get(p) === "ok" && links.some((k) => linkParts(k).includes(p))));
}

export function partStages(session) {
  const out = partStates(session);
  for (const p of connectedParts(session)) out.set(p, "connected");
  return out;
}

export function stillToConnect(session) {
  const present = new Set(session.pieces.map((p) => partFor(p.label)).filter(Boolean));
  const done = new Set(session.links ?? []);
  const openable = (part, state) => session.pieces.find((p) => partFor(p.label) === part && p.state === state)?.id;
  return LINKS.filter((k) => !done.has(k) && linkParts(k).every((p) => present.has(p))).map((key) => {
    const [a, b] = linkParts(key);
    const pieceId = openable(a, "yellow") ?? openable(b, "yellow") ?? openable(a, "green") ?? openable(b, "green") ?? null;
    return { key, label: linkLabel(key), pieceId };
  });
}
