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

export function explodeOffset(index, t) {
  return (index - (PARTS.length - 1) / 2) * SPACING * t + 0;
}
