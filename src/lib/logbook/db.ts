import { toISODate } from "@/lib/logbook/format";

const DB_NAME = "sollog";
const DB_VERSION = 1;
const SETTINGS_KEY = "sollog.settings.v1";

export type LogMeta = {
  id: string;
  createdAt: number;
  durationMs: number;
  sol: number;
  logIndex: number;
  lat: number | null;
  lon: number | null;
  alt: number | null;
  accuracy: number | null;
  heading: number | null;
  callsign: string;
  mission: string;
  mime: string;
  bytes: number;
  title: string;
};

export type Settings = { callsign: string; mission: string; epoch: string; nextLog: number };
type MediaRow = { id: string; blob: Blob };

function requestToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB"));
  });
}
function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Transaction"));
    tx.onabort = () => reject(tx.error ?? new Error("Transaction annulée"));
  });
}
function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("entries")) db.createObjectStore("entries", { keyPath: "id" });
      if (!db.objectStoreNames.contains("media")) db.createObjectStore("media", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Ouverture du journal impossible"));
  });
}
function clampText(value: unknown, fallback: string, max: number): string {
  if (typeof value !== "string") return fallback;
  const trimmed = value.replace(/\s+/g, " ").trim().slice(0, max);
  return trimmed || fallback;
}
export function defaultSettings(now = new Date()): Settings {
  return { callsign: "OP-01", mission: "SOLLOG", epoch: toISODate(now), nextLog: 1 };
}
export function loadSettings(): Settings {
  const base = defaultSettings();
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const epoch = typeof parsed.epoch === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.epoch) ? parsed.epoch : base.epoch;
    const nextLog = typeof parsed.nextLog === "number" && Number.isFinite(parsed.nextLog) && parsed.nextLog >= 1 ? Math.floor(parsed.nextLog) : 1;
    return { callsign: clampText(parsed.callsign, base.callsign, 12), mission: clampText(parsed.mission, base.mission, 16), epoch, nextLog };
  } catch {
    return base;
  }
}
export function saveSettings(settings: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify({
    callsign: clampText(settings.callsign, "OP-01", 12),
    mission: clampText(settings.mission, "SOLLOG", 16),
    epoch: /^\d{4}-\d{2}-\d{2}$/.test(settings.epoch) ? settings.epoch : toISODate(new Date()),
    nextLog: Math.max(1, Math.floor(settings.nextLog) || 1),
  }));
}
export async function listEntries(): Promise<LogMeta[]> {
  const db = await openDb();
  try {
    const tx = db.transaction("entries", "readonly");
    const all = await requestToPromise(tx.objectStore("entries").getAll() as IDBRequest<LogMeta[]>);
    await txDone(tx);
    return all.sort((a, b) => b.createdAt - a.createdAt);
  } finally { db.close(); }
}
export async function putEntry(meta: LogMeta, blob: Blob): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(["entries", "media"], "readwrite");
    tx.objectStore("entries").put(meta);
    tx.objectStore("media").put({ id: meta.id, blob } satisfies MediaRow);
    await txDone(tx);
  } finally { db.close(); }
}
export async function getBlob(id: string): Promise<Blob | null> {
  const db = await openDb();
  try {
    const tx = db.transaction("media", "readonly");
    const row = await requestToPromise(tx.objectStore("media").get(id) as IDBRequest<MediaRow | undefined>);
    await txDone(tx);
    return row?.blob ?? null;
  } finally { db.close(); }
}
export async function deleteEntry(id: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction(["entries", "media"], "readwrite");
    tx.objectStore("entries").delete(id);
    tx.objectStore("media").delete(id);
    await txDone(tx);
  } finally { db.close(); }
}
export async function updateTitle(id: string, title: string): Promise<void> {
  const db = await openDb();
  try {
    const tx = db.transaction("entries", "readwrite");
    const store = tx.objectStore("entries");
    const current = await requestToPromise(store.get(id) as IDBRequest<LogMeta | undefined>);
    if (current) { current.title = clampText(title, current.title, 48); store.put(current); }
    await txDone(tx);
  } finally { db.close(); }
}
