import { isHttpUrl, hostname } from "./til.js";

export function sourceFor(session, pieceId) {
  const piece = session.pieces?.find((p) => p.id === pieceId);
  const ev = piece?.evidence?.findLast((e) => e.sourceId);
  const source = ev && session.sources?.find((s) => s.id === ev.sourceId);
  return source ? { text: source.text, url: source.url } : null;
}

export function textFragmentUrl(url, text) {
  if (!isHttpUrl(url)) return "";
  const words = text.trim().split(/\s+/).slice(0, 8).join(" ");
  return `${url.split("#")[0]}#:~:text=${encodeURIComponent(words)}`;
}

export function renderSourceCard(root, source, onClose) {
  const href = textFragmentUrl(source.url ?? "", source.text);
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    el.className = cls;
    if (text) el.textContent = text;
    return el;
  };
  const close = make("button", "source-close", "Close");
  close.type = "button";
  close.addEventListener("click", onClose);
  const nodes = [make("p", "source-text", `\u201C${source.text}\u201D`)];
  if (href) {
    nodes.push(make("p", "source-host", hostname(source.url)));
    const link = make("a", "btn", "Open the page");
    link.href = href;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    nodes.push(link);
  }
  nodes.push(close);
  root.replaceChildren(...nodes);
  close.focus();
}
