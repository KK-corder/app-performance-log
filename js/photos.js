// 写真を端末の中（IndexedDB）に置く。選んだ写真は端末で縮めて JPEG にしてから入れる。外へ送らない。
// 保存先は差し替えられる（テストでは Map）: { get(id), put(id, blob), del(id), all() } を Promise で返すもの

const DB_VERSION = 1;
const STORE = 'photos';
export const MAX_SIDE = 1600; // 長い辺をここまで縮める
export const QUALITY = 0.82;

function req(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}

export function idbAdapter(dbName, idb = globalThis.indexedDB) {
  if (!idb) return null;
  let dbp = null;
  const db = () => {
    if (!dbp) {
      dbp = new Promise((resolve, reject) => {
        const open = idb.open(dbName, DB_VERSION);
        open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE); };
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => { dbp = null; reject(open.error); };
      });
    }
    return dbp;
  };
  const tx = async (mode, fn) => {
    const d = await db();
    const t = d.transaction(STORE, mode);
    const out = await fn(t.objectStore(STORE));
    await new Promise((resolve, reject) => { t.oncomplete = resolve; t.onerror = () => reject(t.error); t.onabort = () => reject(t.error); });
    return out;
  };
  return {
    get: (id) => tx('readonly', (s) => req(s.get(id))),
    put: (id, blob) => tx('readwrite', (s) => req(s.put(blob, id))),
    del: (id) => tx('readwrite', (s) => req(s.delete(id))),
    keys: () => tx('readonly', (s) => req(s.getAllKeys())),
  };
}

export function mapAdapter(map = new Map()) {
  return {
    get: async (id) => map.get(id),
    put: async (id, blob) => { map.set(id, blob); },
    del: async (id) => { map.delete(id); },
    keys: async () => [...map.keys()],
  };
}

// 写真の置き場。表示用の URL（blob:）は覚えておき、消したら手放す
export function createPhotoStore(adapter) {
  const urls = new Map();
  return {
    available: Boolean(adapter),
    async put(id, blob) { if (!adapter) throw new Error('写真を保存できません'); await adapter.put(id, blob); },
    async get(id) { return adapter ? adapter.get(id) : undefined; },
    async url(id) {
      if (urls.has(id)) return urls.get(id);
      const blob = await this.get(id);
      if (!blob) return null;
      const u = URL.createObjectURL(blob);
      urls.set(id, u);
      return u;
    },
    async remove(id) {
      if (urls.has(id)) { URL.revokeObjectURL(urls.get(id)); urls.delete(id); }
      if (adapter) await adapter.del(id);
    },
    async keys() { return adapter ? adapter.keys() : []; },
  };
}

// 縮めたあとの大きさ（長い辺を max に。小さい写真は大きくしない）
export function fitSize(w, h, max = MAX_SIDE) {
  const s = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * s)), h: Math.max(1, Math.round(h * s)) };
}

// 選んだ写真のファイルを縮めて JPEG の Blob にする（ブラウザの中だけ）
export async function shrinkImage(file) {
  let src; let w; let h; let cleanup = () => {};
  if (typeof createImageBitmap === 'function') {
    try {
      src = await createImageBitmap(file, { imageOrientation: 'from-image' });
      w = src.width; h = src.height; cleanup = () => src.close && src.close();
    } catch { src = null; }
  }
  if (!src) {
    const url = URL.createObjectURL(file);
    src = await new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error('写真を読めません'));
      img.src = url;
    }).finally(() => URL.revokeObjectURL(url));
    w = src.naturalWidth; h = src.naturalHeight;
  }
  const size = fitSize(w, h);
  const canvas = document.createElement('canvas');
  canvas.width = size.w; canvas.height = size.h;
  canvas.getContext('2d').drawImage(src, 0, 0, size.w, size.h);
  cleanup();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
  if (!blob) throw new Error('写真を縮められません');
  return blob;
}

export function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

export function dataUrlToBlob(url) {
  const m = String(url).match(/^data:([^;,]+);base64,(.*)$/);
  if (!m) throw new Error('写真のデータを読めません');
  const bin = atob(m[2]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: m[1] });
}
