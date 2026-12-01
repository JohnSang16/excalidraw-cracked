// Excalidraw Cracked: canvases ("tabs") grouped Chrome-style.
// The active canvas lives in the app's normal local storage (LocalData);
// every canvas also has a snapshot here, so switching just swaps scenes.
import { createStore, del, entries, get, set, clear } from "idb-keyval";

import type { ExcalidrawElement, FileId } from "@excalidraw/element/types";
import type { AppState, BinaryFiles } from "@excalidraw/excalidraw/types";

export type Tab = { id: string; groupId: string | null; title: string };
export type Group = {
  id: string;
  name: string;
  color: string;
  collapsed: boolean;
};
export type Meta = { groups: Group[]; tabs: Tab[]; active: string };
export type Snapshot = {
  elements: readonly ExcalidrawElement[];
  appState: Partial<AppState>;
  /** only present in backups / imported data, normally files live in files-db */
  files?: BinaryFiles;
};

export const COLORS = [
  "#dadce0",
  "#8ab4f8",
  "#f28b82",
  "#fdd663",
  "#81c995",
  "#ff8bcb",
  "#c58af9",
  "#78d9ec",
  "#fcad70",
];

export const SNAPSHOT_KEYS = [
  "viewBackgroundColor",
  "scrollX",
  "scrollY",
  "zoom",
  "gridModeEnabled",
  "name",
] as const;

const scenes = createStore("excalidraw-cracked-db", "scenes");
const META_KEY = "excalidraw-cracked:meta";
export const SIDEBAR_KEY = "excalidraw-cracked:sidebar";

export const uid = () => Math.random().toString(36).slice(2, 10);

export const loadMeta = (): Meta => {
  try {
    const m = JSON.parse(localStorage.getItem(META_KEY) || "null");
    if (m?.tabs?.length) {
      return m;
    }
  } catch {}
  const t = { id: uid(), groupId: null, title: "Canvas 1" };
  return { groups: [], tabs: [t], active: t.id };
};

export const saveMeta = (m: Meta) => {
  try {
    localStorage.setItem(META_KEY, JSON.stringify(m));
  } catch {}
};

export const getSnapshot = (id: string) => get<Snapshot>(id, scenes);
export const putSnapshot = (id: string, s: Snapshot) => set(id, s, scenes);
export const delSnapshot = (id: string) => del(id, scenes);
export const allSnapshots = async () =>
  Object.fromEntries((await entries<string, Snapshot>(scenes)) as any) as Record<
    string,
    Snapshot
  >;
export const clearSnapshots = () => clear(scenes);

/** file ids referenced by any stored canvas (so image cleanup spares them) */
export const referencedFileIds = async (): Promise<FileId[]> => {
  const ids: FileId[] = [];
  for (const [, s] of await entries<string, Snapshot>(scenes)) {
    for (const el of s?.elements || []) {
      if ((el as any).fileId && !el.isDeleted) {
        ids.push((el as any).fileId);
      }
    }
  }
  return ids;
};

// One-time import of canvases saved by the earlier npm-package build of
// Excalidraw Cracked (localStorage "ex2:meta" + IndexedDB "excalidraw-two").
export const takeLegacyData = async (): Promise<{
  meta: Meta;
  scenes: Record<string, Snapshot>;
} | null> => {
  try {
    if (localStorage.getItem(META_KEY)) {
      return null;
    }
    const meta = JSON.parse(localStorage.getItem("ex2:meta") || "null");
    if (!meta?.tabs?.length) {
      return null;
    }
    const db = await new Promise<IDBDatabase>((res, rej) => {
      const r = indexedDB.open("excalidraw-two", 1);
      r.onupgradeneeded = () => r.result.createObjectStore("scenes");
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const scenes = await new Promise<Record<string, Snapshot>>((res, rej) => {
      const out: Record<string, Snapshot> = {};
      const q = db.transaction("scenes").objectStore("scenes").openCursor();
      q.onsuccess = () => {
        const c = q.result;
        if (c) {
          out[c.key as string] = c.value;
          c.continue();
        } else {
          res(out);
        }
      };
      q.onerror = () => rej(q.error);
    });
    db.close();
    meta.groups = (meta.groups || []).map((g: any) => ({
      collapsed: false,
      ...g,
    }));
    return { meta, scenes };
  } catch {
    return null;
  }
};
