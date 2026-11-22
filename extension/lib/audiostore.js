function open() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("unfog", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("audio");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run(mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("audio", mode);
    const req = fn(tx.objectStore("audio"));
    tx.oncomplete = () => {
      db.close();
      resolve(req.result);
    };
    const fail = () => {
      db.close();
      reject(tx.error ?? new Error("IndexedDB transaction aborted"));
    };
    tx.onerror = fail;
    tx.onabort = fail;
  });
}

export function saveAudio(key, blob) {
  return run("readwrite", (store) => store.put(blob, key)).then(() => undefined);
}

export function getAudio(key) {
  return run("readonly", (store) => store.get(key));
}

export const saveBlob = saveAudio;
export const getBlob = getAudio;
