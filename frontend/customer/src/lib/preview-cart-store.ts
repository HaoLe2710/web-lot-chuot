import type { CommerceItem } from './commerce-fixtures';
import { mockCartItems, previewCartStorageKey } from './commerce-fixtures';

const databaseName = 'deskmat-preview-v22';
const storeName = 'artwork';

function canUseIndexedDb(): boolean { return typeof window !== 'undefined' && 'indexedDB' in window; }

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open(databaseName, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Không thể mở kho artwork preview.'));
  });
}

export async function storePreviewArtwork(source: string): Promise<string | null> {
  if (!canUseIndexedDb()) return null;
  try {
    const blob = await (await fetch(source)).blob();
    const key = `artwork-${crypto.randomUUID()}`;
    const database = await openDatabase();
    await new Promise<void>((resolve, reject) => { const request = database.transaction(storeName, 'readwrite').objectStore(storeName).put(blob, key); request.onsuccess = () => resolve(); request.onerror = () => reject(request.error); });
    database.close();
    return key;
  } catch { return null; }
}

async function readPreviewArtwork(key: string): Promise<string | null> {
  if (!canUseIndexedDb()) return null;
  try {
    const database = await openDatabase();
    const blob = await new Promise<Blob | undefined>((resolve, reject) => { const request = database.transaction(storeName, 'readonly').objectStore(storeName).get(key); request.onsuccess = () => resolve(request.result as Blob | undefined); request.onerror = () => reject(request.error); });
    database.close();
    return blob ? URL.createObjectURL(blob) : null;
  } catch { return null; }
}

export function readPreviewCartMetadata(): CommerceItem[] {
  if (typeof window === 'undefined') return mockCartItems;
  try { const raw = window.localStorage.getItem(previewCartStorageKey); return raw ? JSON.parse(raw) as CommerceItem[] : mockCartItems; } catch { return mockCartItems; }
}

export function writePreviewCartMetadata(items: CommerceItem[]): void {
  if (typeof window === 'undefined') return;
  const metadata = items.map((item) => {
    if (!item.artworkKey) return item;
    const { image, ...rest } = item;
    void image;
    return rest;
  });
  window.localStorage.setItem(previewCartStorageKey, JSON.stringify(metadata));
}

export async function hydratePreviewCart(items: CommerceItem[]): Promise<CommerceItem[]> {
  return Promise.all(items.map(async (item) => { if (!item.artworkKey) return item; const image = await readPreviewArtwork(item.artworkKey); if (image) return { ...item, image }; const next = { ...item }; delete next.artworkKey; next.customization = `${item.customization} · artwork tạm thời không còn khả dụng`; return next; }));
}

export async function addPreviewCartItem(item: CommerceItem, artworkSource: string): Promise<CommerceItem[]> {
  const current = readPreviewCartMetadata();
  const artworkKey = await storePreviewArtwork(artworkSource);
  const next = [...current, artworkKey ? { ...item, artworkKey } : item];
  writePreviewCartMetadata(next);
  return hydratePreviewCart(next);
}
