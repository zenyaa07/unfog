const VOLATILE = new Set(["audioB64", "audioMime", "transcript"]);
const MODES = ["off", "record", "replay"];

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((k) => [k, stable(value[k])]));
  }
  return value;
}

export function cacheKey(path, body) {
  const kept = Object.fromEntries(Object.entries(body ?? {}).filter(([k]) => !VOLATILE.has(k)));
  return `${path}|${JSON.stringify(stable(kept))}`;
}

export function createCache(store) {
  return {
    async mode() {
      const m = await store.get("sampleMode");
      return MODES.includes(m) ? m : "off";
    },
    async lookup(key) {
      const all = (await store.get("aiCache")) ?? {};
      return all[key];
    },
    async save(key, response) {
      const all = (await store.get("aiCache")) ?? {};
      all[key] = response;
      await store.set("aiCache", all);
    },
  };
}

export function nextMode(mode) {
  return MODES[(MODES.indexOf(mode) + 1) % MODES.length];
}

export function chromeStore() {
  const area = globalThis.chrome?.storage?.local;
  if (!area) return null;
  return {
    get: async (k) => (await area.get(k))[k],
    set: (k, v) => area.set({ [k]: v }),
  };
}
