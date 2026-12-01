// Excalidraw Cracked: Chrome-style vertical tab groups, one canvas per tab.
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { jsPDF } from "jspdf";

import { CaptureUpdateAction, exportScene } from "@excalidraw/excalidraw";
import ConfirmDialog from "@excalidraw/excalidraw/components/ConfirmDialog";
import { Dialog } from "@excalidraw/excalidraw/components/Dialog";
import { FilledButton } from "@excalidraw/excalidraw/components/FilledButton";
import { restoreElements } from "@excalidraw/excalidraw/data/restore";
import { getFormFactor } from "@excalidraw/common";
import { getNonDeletedElements } from "@excalidraw/element";
import { chevronDownIcon } from "@excalidraw/excalidraw/components/icons";

import type { FileId } from "@excalidraw/element/types";
import type {
  AppState,
  BinaryFileData,
  ExcalidrawImperativeAPI,
} from "@excalidraw/excalidraw/types";

import { appJotaiStore, atom, useAtom, useAtomValue } from "../app-jotai";
import { LocalData } from "../data/LocalData";

import {
  COLORS,
  SIDEBAR_KEY,
  SNAPSHOT_KEYS,
  allSnapshots,
  clearSnapshots,
  delSnapshot,
  getSnapshot,
  loadMeta,
  putSnapshot,
  saveMeta,
  takeLegacyData,
  uid,
} from "./tabsStore";

import { SHARE_HASH, decodeShareHash } from "./shareLink";

import "./Tabs.scss";

import type { Meta, Snapshot } from "./tabsStore";

// --- state --------------------------------------------------------------------

export const metaAtom = atom<Meta>(loadMeta());
const readSidebarPref = () => {
  try {
    return localStorage.getItem(SIDEBAR_KEY) !== "0";
  } catch {
    return true;
  }
};
export const sidebarOpenAtom = atom<boolean>(readSidebarPref());
type Confirm = { title: string; text: string; resolve: (ok: boolean) => void };
const confirmAtom = atom<Confirm | null>(null);

const getMeta = () => appJotaiStore.get(metaAtom);
const setMeta = (fn: (m: Meta) => Meta) => {
  const next = fn(structuredClone(getMeta()));
  appJotaiStore.set(metaAtom, next);
  saveMeta(next);
};

const ask = (title: string, text: string) =>
  new Promise<boolean>((resolve) =>
    appJotaiStore.set(confirmAtom, { title, text, resolve }),
  );

// Excalidraw reads its compact/full styles panel preference on every resize.
// While our sidebar is open we want the compact panel, like a narrow window.
const applyUIMode = (sidebarOpen: boolean) => {
  try {
    localStorage.setItem(
      "excalidraw.desktopUIMode",
      sidebarOpen ? "compact" : "full",
    );
  } catch {}
  requestAnimationFrame(() => window.dispatchEvent(new Event("resize")));
};
applyUIMode(readSidebarPref());

/** decide phone/tablet/desktop from the window, not the (narrower) editor */
export const getAppFormFactor = (_w: number, h: number) =>
  getFormFactor(window.innerWidth, h);

const pick = (appState: Partial<AppState>) => {
  const out: Record<string, unknown> = {};
  SNAPSHOT_KEYS.forEach((k) => (out[k] = appState[k]));
  return out as Partial<AppState>;
};

// --- keeping the active canvas snapshot fresh -----------------------------------

let snapTimer: ReturnType<typeof setTimeout> | undefined;
let pending: { id: string; snap: Snapshot } | null = null;
const flushSnapshot = async () => {
  clearTimeout(snapTimer);
  const p = pending;
  pending = null;
  if (p) {
    await putSnapshot(p.id, p.snap);
  }
};

/** call from the app's onChange (only when not collaborating) */
export const onSceneChange = (
  elements: readonly any[],
  appState: AppState,
) => {
  pending = {
    id: getMeta().active,
    snap: { elements: getNonDeletedElements(elements), appState: pick(appState) },
  };
  clearTimeout(snapTimer);
  snapTimer = setTimeout(flushSnapshot, 500);
};

window.addEventListener("beforeunload", () => void flushSnapshot());
document.addEventListener("visibilitychange", () => void flushSnapshot());

// --- actions ------------------------------------------------------------------------

const loadFilesFor = async (
  api: ExcalidrawImperativeAPI,
  snap: Snapshot | undefined,
) => {
  if (snap?.files) {
    api.addFiles(Object.values(snap.files));
  }
  const have = api.getFiles();
  const ids = (snap?.elements || [])
    .map((e: any) => e.fileId as FileId)
    .filter((id) => id && !have[id]);
  if (ids.length) {
    const { loadedFiles } = await LocalData.fileStorage.getFiles(ids);
    if (loadedFiles.length) {
      api.addFiles(loadedFiles);
    }
  }
};

const showSnapshot = async (
  api: ExcalidrawImperativeAPI,
  id: string,
  snap?: Snapshot,
) => {
  const s = snap ?? (await getSnapshot(id));
  const title = getMeta().tabs.find((t) => t.id === id)?.title;
  api.updateScene({
    elements: restoreElements((s?.elements || []) as any, null, {
      repairBindings: true,
    }),
    appState: {
      scrollX: 0,
      scrollY: 0,
      zoom: { value: 1 as any },
      viewBackgroundColor: "#ffffff",
      gridModeEnabled: false,
      ...(s?.appState || {}),
      name: title || null,
      selectedElementIds: {},
      editingGroupId: null,
    } as any,
    captureUpdate: CaptureUpdateAction.NEVER,
  });
  api.history.clear();
  await loadFilesFor(api, s);
};

export const useTabActions = (
  api: ExcalidrawImperativeAPI | null,
  isCollaborating: boolean,
) => {
  const snapshotActive = async () => {
    if (!api) {
      return;
    }
    clearTimeout(snapTimer);
    pending = null;
    await putSnapshot(getMeta().active, {
      elements: getNonDeletedElements(api.getSceneElements()),
      appState: pick(api.getAppState()),
    });
  };

  const guard = () => {
    if (!api) {
      return false;
    }
    if (isCollaborating) {
      api.setToast({
        message: "Stop the live collaboration session to switch canvases",
      });
      return false;
    }
    return true;
  };

  const switchTo = async (id: string) => {
    if (!guard() || id === getMeta().active) {
      return;
    }
    LocalData.flushSave();
    await snapshotActive();
    setMeta((m) => ({ ...m, active: id }));
    await showSnapshot(api!, id);
  };

  const addTab = async (groupId: string | null = null) => {
    if (!guard()) {
      return;
    }
    const t = {
      id: uid(),
      groupId,
      title: `Canvas ${getMeta().tabs.length + 1}`,
    };
    setMeta((m) => {
      m.tabs.push(t);
      const g = m.groups.find((x) => x.id === groupId);
      if (g) {
        g.collapsed = false;
      }
      return m;
    });
    await putSnapshot(t.id, { elements: [], appState: {} });
    await switchTo(t.id);
  };

  const deleteTabs = async (ids: string[]) => {
    const m = getMeta();
    const rest = m.tabs.filter((t) => !ids.includes(t.id));
    if (ids.includes(m.active)) {
      if (rest.length) {
        await switchTo(rest[0].id);
      } else {
        const t = { id: uid(), groupId: null, title: "Canvas 1" };
        setMeta((x) => ({ ...x, tabs: [...x.tabs, t] }));
        await switchTo(t.id);
      }
    }
    ids.forEach((id) => delSnapshot(id));
    setMeta((x) => ({ ...x, tabs: x.tabs.filter((t) => !ids.includes(t.id)) }));
  };

  const deleteTab = async (id: string) => {
    if (
      guard() &&
      (await ask(
        "Delete canvas",
        "This will permanently delete this canvas and everything on it. Are you sure?",
      ))
    ) {
      await deleteTabs([id]);
    }
  };

  const deleteGroup = async (gid: string) => {
    const ids = getMeta()
      .tabs.filter((t) => t.groupId === gid)
      .map((t) => t.id);
    const n = ids.length;
    if (
      !guard() ||
      !(await ask(
        "Delete group",
        `This will permanently delete this group and its ${n} canvas${
          n === 1 ? "" : "es"
        }. Are you sure?`,
      ))
    ) {
      return;
    }
    setMeta((m) => ({ ...m, groups: m.groups.filter((g) => g.id !== gid) }));
    await deleteTabs(ids);
  };

  const exportPDF = async () => {
    if (!api) {
      return;
    }
    const elements = getNonDeletedElements(api.getSceneElements());
    if (!elements.length) {
      api.setToast({ message: "Nothing to export" });
      return;
    }
    const canvas = await exportScene({
      type: "canvas",
      data: {
        elements,
        appState: { ...api.getAppState(), exportBackground: true } as any,
        files: api.getFiles(),
      },
      config: { padding: 24 } as any,
    });
    const pdf = new jsPDF({
      orientation: canvas.width > canvas.height ? "l" : "p",
      unit: "px",
      format: [canvas.width, canvas.height],
      hotfixes: ["px_scaling"],
    });
    pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, canvas.width, canvas.height);
    const title = getMeta().tabs.find((t) => t.id === getMeta().active)?.title;
    pdf.save(`${title || "canvas"}.pdf`);
  };

  const backup = async () => {
    if (!api) {
      return;
    }
    LocalData.flushSave();
    await snapshotActive();
    const scenes = await allSnapshots();
    const ids = Object.values(scenes).flatMap((s) =>
      (s.elements || []).map((e: any) => e.fileId).filter(Boolean),
    );
    const { loadedFiles } = await LocalData.fileStorage.getFiles(ids);
    const byId = new Map<string, BinaryFileData>(
      loadedFiles.map((f) => [f.id, f]),
    );
    for (const s of Object.values(scenes)) {
      const files: Record<string, BinaryFileData> = { ...(s.files || {}) };
      (s.elements || []).forEach((e: any) => {
        if (e.fileId && byId.has(e.fileId)) {
          files[e.fileId] = byId.get(e.fileId)!;
        }
      });
      s.files = files as any;
    }
    const data = { app: "excalidraw-cracked", version: 2, meta: getMeta(), scenes };
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([JSON.stringify(data)], { type: "application/json" }),
    );
    a.download = `excalidraw-cracked-backup-${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    a.click();
    api.setToast({ message: "Backup downloaded" });
  };

  const importBackup = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file || !guard()) {
        return;
      }
      try {
        const d = JSON.parse(await file.text());
        if (d.app !== "excalidraw-cracked" || !d.meta?.tabs?.length) {
          throw new Error("not a backup");
        }
        if (
          !(await ask(
            "Restore backup",
            "This will replace ALL current canvases with the backup. Are you sure?",
          ))
        ) {
          return;
        }
        clearTimeout(snapTimer);
        pending = null;
        await clearSnapshots();
        for (const [id, s] of Object.entries(d.scenes as Record<string, Snapshot>)) {
          await putSnapshot(id, s);
        }
        appJotaiStore.set(metaAtom, d.meta);
        saveMeta(d.meta);
        await showSnapshot(api!, d.meta.active);
      } catch {
        api!.setToast({ message: "Not a valid Excalidraw Cracked backup" });
      }
    };
    input.click();
  };

  const cycle = (dir: number) => {
    const m = getMeta();
    const i = m.tabs.findIndex((t) => t.id === m.active);
    switchTo(m.tabs[(i + dir + m.tabs.length) % m.tabs.length].id);
  };

  return { switchTo, addTab, deleteTab, deleteGroup, exportPDF, backup, importBackup, cycle };
};

export type TabActions = ReturnType<typeof useTabActions>;

// --- UI ---------------------------------------------------------------------------------

export const toggleSidebar = () => {
  const v = !appJotaiStore.get(sidebarOpenAtom);
  appJotaiStore.set(sidebarOpenAtom, v);
  try {
    localStorage.setItem(SIDEBAR_KEY, v ? "1" : "0");
  } catch {}
  applyUIMode(v);
};

/** Excalidraw's own confirm dialog; must be rendered inside <Excalidraw> */
export const TabsConfirmDialog = () => {
  const [c, setC] = useAtom(confirmAtom);
  if (!c) {
    return null;
  }
  const done = (ok: boolean) => {
    c.resolve(ok);
    setC(null);
  };
  return (
    <ConfirmDialog
      title={c.title}
      onConfirm={() => done(true)}
      onCancel={() => done(false)}
    >
      <p className="clear-canvas__content">{c.text}</p>
    </ConfirmDialog>
  );
};

const INTRO_KEY = "excalidraw-cracked:intro-seen";

/** one-time welcome explaining the tab sidebar and browser storage */
export const TabsIntroDialog = ({ actions }: { actions: TabActions }) => {
  const [open, setOpen] = useState(() => {
    try {
      return !localStorage.getItem(INTRO_KEY);
    } catch {
      return false;
    }
  });
  if (!open) {
    return null;
  }
  const close = () => {
    try {
      localStorage.setItem(INTRO_KEY, "1");
    } catch {}
    setOpen(false);
  };
  return (
    <Dialog
      size="small"
      title="Welcome to Excalidraw Cracked"
      onCloseRequest={close}
      className="ec-intro"
    >
      <p>
        The main addition is the <strong>canvases sidebar</strong> on the
        right: vertical tabs and groups, like Chrome. Every tab is its own
        canvas.
      </p>
      <p>
        Everything is saved in this browser only. Clearing site data, or
        switching browser or computer, means starting empty. If you're unsure,
        or want to move your canvases, use{" "}
        <strong>Menu → Export all canvases (backup)</strong> to save them as a
        JSON file, then <strong>Import backup…</strong> to bring them back.
      </p>
      <div className="ec-intro__actions">
        <FilledButton
          variant="outlined"
          size="large"
          label="Export backup now"
          onClick={() => {
            close();
            actions.backup();
          }}
        />
        <FilledButton size="large" label="Got it" onClick={close} />
      </div>
    </Dialog>
  );
};

type Pop =
  | { kind: "tab"; id: string; x: number; y: number }
  | { kind: "group"; id: string; x: number; y: number };

export const TabsSidebar = ({
  api,
  actions,
  theme,
}: {
  api: ExcalidrawImperativeAPI | null;
  actions: TabActions;
  theme: "light" | "dark";
}) => {
  const meta = useAtomValue(metaAtom);
  const open = useAtomValue(sidebarOpenAtom);
  const [pop, setPop] = useState<Pop | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const dragId = useRef<string | null>(null);

  useEffect(() => {
    navigator.storage?.persist?.();
  }, []);

  // bring over canvases from the earlier build (once), then open share links
  useEffect(() => {
    if (!api) {
      return;
    }
    const openShared = async () => {
      if (!SHARE_HASH.test(window.location.hash)) {
        return;
      }
      try {
        const data = await decodeShareHash(window.location.hash);
        window.history.replaceState({}, "", window.location.pathname);
        await actions.addTab(null);
        const id = getMeta().active;
        setMeta((m) => {
          m.tabs.find((t) => t.id === id)!.title = "Shared canvas";
          return m;
        });
        await showSnapshot(api, id, {
          elements: data.elements || [],
          appState: pick(data.appState || {}),
          files: data.files,
        });
        api.setViewport({ target: api.getSceneElements(), fit: "scale-down" } as any);
      } catch {
        api.setToast({ message: "This share link is invalid or incomplete" });
      }
    };
    window.addEventListener("hashchange", openShared);
    takeLegacyData().then(async (legacy) => {
      if (!legacy) {
        saveMeta(getMeta());
        await openShared();
        return;
      }
      for (const [id, s] of Object.entries(legacy.scenes)) {
        await putSnapshot(id, s);
      }
      appJotaiStore.set(metaAtom, legacy.meta);
      saveMeta(legacy.meta);
      await showSnapshot(api, legacy.meta.active);
      api.setToast({
        message: `Restored ${legacy.meta.tabs.length} canvases from the previous version`,
      });
      await openShared();
    });
    return () => window.removeEventListener("hashchange", openShared);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  // select all + Delete: show Excalidraw's own "Clear canvas" confirmation
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        !api ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        (e.key !== "Delete" && e.key !== "Backspace")
      ) {
        return;
      }
      const t = e.target as HTMLElement;
      if (/INPUT|TEXTAREA|SELECT/.test(t.tagName) || t.isContentEditable) {
        return;
      }
      const st = api.getAppState();
      if (st.editingTextElement || st.openDialog) {
        return;
      }
      const els = getNonDeletedElements(api.getSceneElements());
      if (els.length < 2 || !els.every((x) => st.selectedElementIds[x.id])) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const mac = /Mac|iPhone|iPad/.test(navigator.platform);
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Backspace",
          code: "Backspace",
          metaKey: mac,
          ctrlKey: !mac,
          bubbles: true,
        }),
      );
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [api]);

  useEffect(() => {
    const close = () => setPop(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, []);

  const setGroup = (id: string, patch: Partial<Meta["groups"][number]>) =>
    setMeta((m) => {
      Object.assign(m.groups.find((g) => g.id === id)!, patch);
      return m;
    });
  const moveTab = (id: string, groupId: string | null) =>
    setMeta((m) => {
      m.tabs.find((t) => t.id === id)!.groupId = groupId;
      return m;
    });
  const newGroupFor = (tabId: string, x: number, y: number) => {
    const g = {
      id: uid(),
      name: "",
      color: COLORS[getMeta().groups.length % COLORS.length],
      collapsed: false,
    };
    setMeta((m) => {
      m.groups.push(g);
      m.tabs.find((t) => t.id === tabId)!.groupId = g.id;
      return m;
    });
    setPop({ kind: "group", id: g.id, x, y });
  };
  const ungroup = (gid: string) =>
    setMeta((m) => {
      m.tabs.forEach((t) => t.groupId === gid && (t.groupId = null));
      m.groups = m.groups.filter((g) => g.id !== gid);
      return m;
    });
  const rename = (id: string, title: string) => {
    if (title.trim()) {
      setMeta((m) => {
        m.tabs.find((t) => t.id === id)!.title = title.trim();
        return m;
      });
      if (id === getMeta().active) {
        api?.updateScene({
          appState: { name: title.trim() },
          captureUpdate: CaptureUpdateAction.NEVER,
        });
      }
    }
    setRenaming(null);
  };

  const place = (x: number, y: number, w: number, h: number) => ({
    left: Math.max(8, Math.min(x, window.innerWidth - w - 8)),
    top: Math.max(8, Math.min(y, window.innerHeight - h - 8)),
  });
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  const tabRow = (t: Meta["tabs"][number]) => (
    <div
      key={t.id}
      className={clsx("ec-tab", { "ec-tab--active": t.id === meta.active })}
      draggable={renaming !== t.id}
      onDragStart={() => (dragId.current = t.id)}
      onClick={() => actions.switchTo(t.id)}
      onDoubleClick={() => setRenaming(t.id)}
      onContextMenu={(e) => {
        e.preventDefault();
        setPop({ kind: "tab", id: t.id, x: e.clientX, y: e.clientY });
      }}
      title={t.title}
    >
      {renaming === t.id ? (
        <input
          className="ec-tab__rename"
          autoFocus
          defaultValue={t.title}
          onClick={stop}
          onPointerDown={stop}
          onBlur={(e) => rename(t.id, e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              rename(t.id, (e.target as HTMLInputElement).value);
            }
            if (e.key === "Escape") {
              setRenaming(null);
            }
          }}
        />
      ) : (
        <span className="ec-tab__title">{t.title}</span>
      )}
      <button
        className="ec-tab__close"
        title="Delete canvas"
        aria-label="Delete canvas"
        onClick={(e) => {
          e.stopPropagation();
          actions.deleteTab(t.id);
        }}
      >
        ✕
      </button>
    </div>
  );

  const popTab = pop?.kind === "tab" && meta.tabs.find((t) => t.id === pop.id);
  const popGroup =
    pop?.kind === "group" && meta.groups.find((g) => g.id === pop.id);

  return (
    <>
      <aside
        className={clsx("ec-sidebar", `ec-sidebar--${theme}`, {
          "ec-sidebar--closed": !open,
        })}
        aria-label="Canvases"
      >
        <div
          className="ec-sidebar__list"
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => dragId.current && moveTab(dragId.current, null)}
        >
          {meta.tabs.filter((t) => !t.groupId).map(tabRow)}
          {meta.groups.map((g) => (
            <div
              key={g.id}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.stopPropagation();
                dragId.current && moveTab(dragId.current, g.id);
              }}
            >
              <div
                className="ec-group"
                style={{ background: g.color }}
                onClick={() => setGroup(g.id, { collapsed: !g.collapsed })}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setPop({ kind: "group", id: g.id, x: e.clientX, y: e.clientY });
                }}
              >
                <span className="ec-group__name">{g.name}</span>
                <button
                  className="ec-group__btn"
                  title="Edit group"
                  onPointerDown={stop}
                  onClick={(e) => {
                    e.stopPropagation();
                    setPop({ kind: "group", id: g.id, x: e.clientX, y: e.clientY });
                  }}
                >
                  ⋮
                </button>
                <span className={clsx("ec-group__chev", { "ec-group__chev--up": !g.collapsed })}>
                  {chevronDownIcon}
                </span>
              </div>
              {!g.collapsed && (
                <div
                  className="ec-group__tabs"
                  style={{ borderColor: g.color }}
                >
                  {meta.tabs.filter((t) => t.groupId === g.id).map(tabRow)}
                </div>
              )}
            </div>
          ))}
          <button
            className="ec-sidebar__add"
            title="New canvas"
            aria-label="New canvas"
            onClick={() => actions.addTab(null)}
          >
            +
          </button>
        </div>
      </aside>

      {popTab && pop && (
        <div
          className={clsx("ec-menu", `ec-menu--${theme}`)}
          style={place(pop.x, pop.y, 220, 170 + meta.groups.length * 32)}
          onPointerDown={stop}
        >
          <div className="ec-menu__item" onClick={() => (setRenaming(popTab.id), setPop(null))}>
            Rename
          </div>
          <div className="ec-menu__item" onClick={() => newGroupFor(popTab.id, pop.x, pop.y)}>
            Add to new group
          </div>
          {meta.groups
            .filter((g) => g.id !== popTab.groupId)
            .map((g) => (
              <div
                key={g.id}
                className="ec-menu__item"
                onClick={() => (moveTab(popTab.id, g.id), setPop(null))}
              >
                <i className="ec-dot" style={{ background: g.color }} />
                Add to {g.name || "unnamed group"}
              </div>
            ))}
          {popTab.groupId && (
            <div className="ec-menu__item" onClick={() => (moveTab(popTab.id, null), setPop(null))}>
              Remove from group
            </div>
          )}
          <div
            className="ec-menu__item"
            onClick={() => (setPop(null), actions.deleteTab(popTab.id))}
          >
            Delete
          </div>
        </div>
      )}

      {popGroup && pop && (
        <div
          className={clsx("ec-menu", "ec-menu--group", `ec-menu--${theme}`)}
          style={place(pop.x, pop.y, 270, 260)}
          onPointerDown={stop}
        >
          <input
            className="ec-menu__name"
            autoFocus
            placeholder="Name this group"
            value={popGroup.name}
            onChange={(e) => setGroup(popGroup.id, { name: e.target.value })}
            onKeyDown={(e) =>
              (e.key === "Enter" || e.key === "Escape") && setPop(null)
            }
          />
          <div className="ec-menu__colors">
            {COLORS.map((c) => (
              <button
                key={c}
                className={clsx("ec-color", { "ec-color--on": c === popGroup.color })}
                style={{ background: c }}
                aria-label={`Color ${c}`}
                onClick={() => setGroup(popGroup.id, { color: c })}
              />
            ))}
          </div>
          <hr />
          <div className="ec-menu__item" onClick={() => (setPop(null), actions.addTab(popGroup.id))}>
            New canvas in group
          </div>
          <div className="ec-menu__item" onClick={() => (ungroup(popGroup.id), setPop(null))}>
            Ungroup
          </div>
          <div
            className="ec-menu__item"
            onClick={() => (setPop(null), actions.deleteGroup(popGroup.id))}
          >
            Delete group
          </div>
        </div>
      )}
    </>
  );
};
