const MAX_LINES = 5;
const LINE_MAX = 120;

const clip = (text, n) => {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

const LIMITS = { question: 300, label: 60, sourceText: 600, transcript: 2000, pieces: 20, goals: 3, goalText: 200 };

export function isHttpUrl(url) {
  try {
    return ["http:", "https:"].includes(new URL(url).protocol);
  } catch {
    return false;
  }
}

function evidenceFor(piece, sources) {
  const backed = (piece.evidence ?? []).filter((e) => e.sourceId && sources.some((s) => s.id === e.sourceId));
  return backed.findLast((e) => e.verdict === "understood") ?? backed.at(-1);
}

export function tilRequest(session) {
  const greenPieces = [];
  for (const piece of session.pieces) {
    if (piece.state !== "green") continue;
    const ev = evidenceFor(piece, session.sources);
    if (!ev) continue;
    const source = session.sources.find((s) => s.id === ev.sourceId);
    const url = source.url ?? "";
    if (url && !isHttpUrl(url)) continue;
    greenPieces.push({
      label: clip(piece.label, LIMITS.label),
      sourceId: source.id,
      sourceText: clip(source.text, LIMITS.sourceText),
      url,
      transcript: clip(ev.transcript ?? "", LIMITS.transcript),
    });
  }
  return {
    question: clip(session.question, LIMITS.question),
    greenPieces: greenPieces.slice(0, LIMITS.pieces),
    redPieces: session.pieces.filter((p) => p.state === "red").map((p) => clip(p.label, LIMITS.label)).slice(0, LIMITS.pieces),
    goals: (session.goals ?? []).slice(0, LIMITS.goals).map((g) => ({ id: g.id, text: clip(g.text, LIMITS.goalText) })),
  };
}

export function noteSections(session) {
  const explained = tilRequest(session).greenPieces.map((p) => ({ label: p.label, transcript: p.transcript, sourceText: p.sourceText, url: p.url }));
  const paper = [];
  for (const piece of session.pieces) {
    if (piece.state !== "yellow") continue;
    const ev = evidenceFor(piece, session.sources);
    if (!ev) continue;
    const source = session.sources.find((x) => x.id === ev.sourceId);
    paper.push({ label: clip(piece.label, LIMITS.label), sourceText: clip(source.text, LIMITS.sourceText), url: isHttpUrl(source.url ?? "") ? source.url : "" });
  }
  return { explained, paper };
}

export function stillBuilding(session) {
  return session.pieces.filter((p) => p.state === "yellow").map((p) => p.label);
}

export function rulesCard(session) {
  const req = tilRequest(session);
  return {
    lines: req.greenPieces.slice(0, MAX_LINES).map((p) => ({ text: clip(`${p.label}: ${p.sourceText}`, LINE_MAX), sourceId: p.sourceId })),
    stillRed: req.redPieces,
    provider: "rules",
  };
}

export function tracedLines(card, session) {
  const green = new Set(tilRequest(session).greenPieces.map((p) => p.sourceId));
  return card.lines.filter((l) => green.has(l.sourceId)).slice(0, MAX_LINES);
}

export function hostname(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function groupLines(card, session) {
  const lines = tracedLines(card, session);
  const goals = session.goals ?? [];
  const groups = goals
    .map((g, i) => ({ number: i + 1, text: g.text, lines: lines.filter((l) => l.goalId === g.id) }))
    .filter((g) => g.lines.length);
  const known = new Set(goals.map((g) => g.id));
  return { groups, other: lines.filter((l) => !known.has(l.goalId)) };
}

export function notesOutline(card, session) {
  const { groups, other } = groupLines(card, session);
  const bullet = (l) => {
    const url = session.sources.find((x) => x.id === l.sourceId)?.url ?? "";
    return `- ${l.text} (source: ${url ? hostname(url) : "source"})`;
  };
  const blocks = groups.map((g) => [`## ${g.number}. ${g.text}`, ...g.lines.map(bullet)]);
  if (other.length) blocks.push(["## Other notes", ...other.map(bullet)]);
  if (card.stillRed.length) blocks.push(["## Still unclear", ...card.stillRed.map((x) => `- ${x}`)]);
  return `${blocks.map((b) => b.join("\n")).join("\n\n")}\n`;
}

export function toMarkdown(card, session) {
  const lines = tracedLines(card, session);
  const out = [`# Today I Learnt: ${session.question}`, ""];
  lines.forEach((l, i) => out.push(`${i + 1}. ${l.text} [^${i + 1}]`));
  out.push("");
  lines.forEach((l, i) => {
    const s = session.sources.find((x) => x.id === l.sourceId);
    const quoted = s.text.replace(/\s+/g, " ").trim().replaceAll('"', "'");
    out.push(`[^${i + 1}]: "${quoted}" ${s.url ?? ""}`.trimEnd());
  });
  const section = (title, items) => {
    if (items.length) out.push("", title, ...items.map((x) => `- ${x}`));
  };
  section("Still unclear", card.stillRed);
  section("Still building", stillBuilding(session));
  return `${out.join("\n")}\n`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function dotList(title, labels, kind) {
  const wrap = el("div", "til-still");
  wrap.append(el("p", "til-label", title));
  for (const label of labels) {
    const row = el("p", "til-dot-row");
    row.append(el("span", `til-dot ${kind}`), el("span", "", label));
    wrap.append(row);
  }
  return wrap;
}

export function renderTil(root, card, session, { onClose } = {}) {
  root.replaceChildren();
  const { groups, other } = groupLines(card, session);
  const lineItem = (l) => {
    const s = session.sources.find((x) => x.id === l.sourceId);
    const item = el("li", "til-line");
    item.append(el("span", "til-text", l.text));
    const linked = isHttpUrl(s.url ?? "");
    const chip = el(linked ? "a" : "span", "til-chip", linked ? hostname(s.url) : "source");
    if (linked) {
      chip.href = s.url;
      chip.target = "_blank";
      chip.rel = "noopener noreferrer";
    }
    chip.title = s.text;
    item.append(chip);
    return item;
  };
  const section = (heading, lines) => {
    const wrap = el("div", "til-group");
    if (heading) wrap.append(el("p", "til-goal", heading));
    const list = el("ul", "til-lines");
    list.append(...lines.map(lineItem));
    wrap.append(list);
    root.append(wrap);
  };
  for (const g of groups) section(`${g.number}. ${g.text}`, g.lines);
  if (other.length) section(groups.length ? "Other notes" : "", other);
  if (!groups.length && !other.length) root.append(el("p", "muted", "Nothing sourced to show yet. Explain a piece out loud to turn it green."));

  const notes = noteSections(session);
  const noteBlock = (title, kind, items, body) => {
    if (!items.length) return;
    const wrap = el("div", "til-notes");
    wrap.append(el("p", `til-label til-label-${kind}`, title));
    const list = el("ul", "til-lines");
    for (const it of items) {
      const item = el("li", "til-line");
      item.append(el("span", "til-note-label", it.label));
      for (const [cls, text] of body(it)) item.append(el("span", cls, text));
      if (it.url) {
        const a = el("a", "til-chip", hostname(it.url));
        a.href = it.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        item.append(a);
      }
      list.append(item);
    }
    wrap.append(list);
    root.append(wrap);
  };
  noteBlock("You explained", "green", notes.explained, (it) => [["til-text", it.transcript ? `You said: ${it.transcript}` : "You explained this out loud."], ["til-source", `Source: ${it.sourceText}`]]);
  noteBlock("What the paper says", "yellow", notes.paper, (it) => [["til-source", it.sourceText]]);

  if (card.stillRed.length) root.append(dotList("Still unclear", card.stillRed, "red"));
  const building = stillBuilding(session);
  if (building.length) root.append(dotList("Still building", building, "yellow"));
  if (card.provider === "rules") console.debug("[unfog]", "til card: lines are source sentences, not rewritten");

  const actions = el("div", "til-actions");
  const copy = el("button", "btn", "Start writing");
  copy.type = "button";
  const done = el("span", "til-copied muted", "");
  done.setAttribute("aria-live", "polite");
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(notesOutline(card, session));
      done.textContent = "Copied. Paste it into your writing tool.";
    } catch {
      done.textContent = "Couldn't copy. Allow clipboard access and try again.";
    }
  });
  actions.append(copy, done);
  if (onClose) {
    const close = el("button", "til-close", "Close");
    close.type = "button";
    close.addEventListener("click", onClose);
    actions.append(close);
  }
  root.append(actions);
}

let latest = 0;

export async function loadTil(root, session, post, options) {
  const token = ++latest;
  const request = tilRequest(session);
  let card;
  try {
    card = await post("/til", request);
    if (!Array.isArray(card?.lines)) throw new Error("bad shape");
  } catch {
    card = rulesCard(session);
  }
  if (token !== latest) return;
  card = { ...card, stillRed: request.redPieces };
  options?.onCard?.(card);
  renderTil(root, card, session, options);
}
