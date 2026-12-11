import type { VisionStoreState } from '../types/vision';

const VISION_DB_NAME = 'roadpulse-vision-db';
const VISION_DB_VERSION = 1;
const STATE_STORE = 'vision-state';
const MEDIA_STORE = 'media-blobs';
const STATE_KEY = 'primary-vision-state';

function openVisionDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable in this environment.'));
      return;
    }
    const req = indexedDB.open(VISION_DB_NAME, VISION_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STATE_STORE)) {
        db.createObjectStore(STATE_STORE);
      }
      if (!db.objectStoreNames.contains(MEDIA_STORE)) {
        db.createObjectStore(MEDIA_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open Vision IndexedDB.'));
  });
}

export async function loadVisionStateFromDb(): Promise<VisionStoreState | null> {
  try {
    const db = await openVisionDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STATE_STORE, 'readonly');
      const store = tx.objectStore(STATE_STORE);
      const req = store.get(STATE_KEY);
      req.onsuccess = () => resolve((req.result as VisionStoreState | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveVisionStateToDb(state: VisionStoreState): Promise<boolean> {
  try {
    const db = await openVisionDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STATE_STORE, 'readwrite');
      tx.objectStore(STATE_STORE).put(state, STATE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return true;
  } catch {
    return false;
  }
}

export async function clearVisionStateInDb(): Promise<void> {
  try {
    const db = await openVisionDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STATE_STORE, MEDIA_STORE], 'readwrite');
      tx.objectStore(STATE_STORE).clear();
      tx.objectStore(MEDIA_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Ignore cleanup errors when IndexedDB is unavailable
  }
}

/**
 * Persists an image data URL in IndexedDB's media store and returns a `media:` reference key.
 */
export async function saveVisionMediaDataUrl(id: string, dataUrl: string): Promise<string> {
  if (!dataUrl || !dataUrl.startsWith('data:')) return dataUrl;
  const key = id.startsWith('media:') ? id : `media:${id}`;
  try {
    const db = await openVisionDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readwrite');
      tx.objectStore(MEDIA_STORE).put(dataUrl, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    return key;
  } catch {
    return dataUrl;
  }
}

export async function loadVisionMediaDataUrl(ref: string): Promise<string | null> {
  if (!ref) return null;
  if (!ref.startsWith('media:')) return ref;
  try {
    const db = await openVisionDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(MEDIA_STORE, 'readonly');
      const req = tx.objectStore(MEDIA_STORE).get(ref);
      req.onsuccess = () => resolve((req.result as string | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}
