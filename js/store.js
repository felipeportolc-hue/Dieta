// Tudo fica no celular, num banco IndexedDB de chave e valor.
// Chaves: profile, targets, usage, foods (alimentos próprios), day:AAAA-MM-DD.
// A chave da IA fica fora do banco (localStorage) para nunca entrar no backup.

const DB_NAME = 'dieta';
const STORE = 'kv';
let dbPromise;

function db() {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function run(mode, action) {
  const tx = (await db()).transaction(STORE, mode);
  const req = action(tx.objectStore(STORE));
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve(req?.result);
    tx.onerror = () => reject(tx.error);
  });
}

export const get = (key, fallback = null) => run('readonly', (s) => s.get(key)).then((v) => v ?? fallback);
export const set = (key, value) => run('readwrite', (s) => s.put(value, key));

/** Backup: todas as chaves num objeto só. */
export async function exportAll() {
  const keys = await run('readonly', (s) => s.getAllKeys());
  const values = await run('readonly', (s) => s.getAll());
  return { app: 'dieta-felipe-stephany', version: 1, savedAt: new Date().toISOString(), data: Object.fromEntries(keys.map((k, i) => [k, values[i]])) };
}

export async function importAll(backup) {
  if (backup?.app !== 'dieta-felipe-stephany' || typeof backup.data !== 'object') {
    throw new Error('Este arquivo não é um backup deste app.');
  }
  await run('readwrite', (s) => {
    s.clear();
    for (const [k, v] of Object.entries(backup.data)) s.put(v, k);
  });
}

const KEY_NAME = 'dieta-gemini-key';
export const aiKey = {
  get: () => localStorage.getItem(KEY_NAME) ?? '',
  set: (k) => (k ? localStorage.setItem(KEY_NAME, k.trim()) : localStorage.removeItem(KEY_NAME)),
};
