// Lightweight IndexedDB cache storing up to the latest 2 finished MP4/WebM blobs
// so completed exports and baked previews survive mobile browser tab reloads.

const DB_NAME = 'athar_studio_video_cache_v3';
const STORE_NAME = 'videos';
const MAX_ENTRIES = 2;

export interface CachedVideoRecord {
  key: string;
  blob: Blob;
  filename: string;
  fps: number;
  width: number;
  height: number;
  mimeType: string;
  extension: 'mp4' | 'webm';
  savedAt: number;
}

export function buildVideoCacheKey(params: {
  filename: string;
  code: string;
  width: number;
  height: number;
  duration: number;
  fps: number;
  signature: string;
  showCode: boolean;
  showGlow: boolean;
}): string {
  const sig = `${params.code.length}:${params.code.slice(0, 48)}:${params.code.slice(-48)}`;
  return [
    params.filename,
    sig,
    `${params.width}x${params.height}`,
    `${params.duration}s`,
    `${params.fps}fps`,
    params.signature.trim(),
    params.showCode ? 'c1' : 'c0',
    params.showGlow ? 'g1' : 'g0',
  ].join('|');
}

function openDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function getCachedVideo(key: string): Promise<CachedVideoRecord | null> {
  const db = await openDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result as CachedVideoRecord | undefined;
        resolve(val && val.blob instanceof Blob ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    } finally {
      setTimeout(() => {
        try {
          db.close();
        } catch {
          // ignore
        }
      }, 0);
    }
  });
}

export async function saveCachedVideo(record: Omit<CachedVideoRecord, 'savedAt'>): Promise<void> {
  const db = await openDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({ ...record, savedAt: Date.now() } satisfies CachedVideoRecord);

      // Keep only the newest MAX_ENTRIES videos so phone storage stays lean
      const allReq = store.getAll();
      allReq.onsuccess = () => {
        const items = (allReq.result as CachedVideoRecord[]) || [];
        if (items.length > MAX_ENTRIES) {
          items.sort((a, b) => b.savedAt - a.savedAt);
          for (const stale of items.slice(MAX_ENTRIES)) {
            store.delete(stale.key);
          }
        }
      };

      tx.oncomplete = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
      tx.onerror = () => {
        try {
          db.close();
        } catch {
          // ignore
        }
        resolve();
      };
    } catch {
      try {
        db.close();
      } catch {
        // ignore
      }
      resolve();
    }
  });
}
