export const PARTS = ["fan", "compressor", "combustion chamber", "turbine", "nozzle"];

const SPACING = 1.4;
const ALIASES = [["combustor", "combustion chamber"]];

export function partFor(label) {
  const text = String(label ?? "").trim().toLowerCase();
  if (!text) return null;
  for (const [alias, part] of ALIASES) if (text.includes(alias)) return part;
  return PARTS.find((part) => text.includes(part)) ?? null;
}

export function explodeOffset(index, t) {
  return (index - (PARTS.length - 1) / 2) * SPACING * t + 0;
}
