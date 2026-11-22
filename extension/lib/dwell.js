export function createDwell({ holdMs }) {
  let current = null;
  let since = 0;
  let fired = false;
  return {
    update(id, now) {
      if (id !== current) {
        current = id;
        since = now;
        fired = false;
        return null;
      }
      if (id === null || fired || now - since < holdMs) return null;
      fired = true;
      return id;
    },
  };
}
