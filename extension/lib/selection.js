const MAX_LEN = 300;

export function cleanSelection(text, inEditable) {
  if (inEditable) return null;
  const t = text.trim();
  if (!t) return null;
  if (t.length <= MAX_LEN) return t;
  const cut = t.slice(0, MAX_LEN + 1);
  const space = cut.lastIndexOf(" ");
  return (space > 0 ? cut.slice(0, space) : cut.slice(0, MAX_LEN)).trim();
}

export function contextAround(text, pageText, from = 0) {
  let at = pageText.indexOf(text, from);
  if (at === -1) at = pageText.indexOf(text);
  if (at === -1) return "";
  const sentences = pageText.match(/[^.!?]+[.!?]+(\s+|$)|[^.!?]+$/g) ?? [];
  let pos = 0;
  let hit = -1;
  for (let i = 0; i < sentences.length; i++) {
    const end = pos + sentences[i].length;
    if (at < end) {
      hit = i;
      break;
    }
    pos = end;
  }
  if (hit === -1) return "";
  return sentences.slice(Math.max(0, hit - 2), hit + 3).join("").trim();
}
