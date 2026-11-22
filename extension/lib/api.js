import { UNFOG_API } from "./config.js";
import { cacheKey, createCache, chromeStore } from "./ai_cache.js";

export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

async function postLive(path, body) {
  const res = await fetch(`${UNFOG_API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new ApiError(res.status, `POST ${path} failed with ${res.status}`);
  return res.json();
}

export async function post(path, body) {
  const store = chromeStore();
  if (!store) return postLive(path, body);
  const cache = createCache(store);
  const mode = await cache.mode();
  if (mode === "off") return postLive(path, body);
  const key = cacheKey(path, body);
  if (mode === "replay") {
    const hit = await cache.lookup(key);
    if (hit !== undefined) return hit;
    return postLive(path, body);
  }
  const response = await postLive(path, body);
  if (response?.provider !== "rules") await cache.save(key, response);
  return response;
}
