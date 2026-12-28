import { listen } from "@tauri-apps/api/event";
import { readRemoteFile, readTextFile, remoteStat, watchFiles } from "./ipc";
import { useSettings } from "./settings";
import { useStore } from "./store";
import { isGithubHost } from "./remote";
import { getEditorView } from "./editor/registry";
import { RemoteHealth } from "./remoteHealth";

/** How often the visible remote tab is checked for changes (ms). */
const REMOTE_POLL_MS = 4000;
/** GitHub tabs: each check is an API call, and the API is rate-limited. */
const GITHUB_POLL_MS = 30000;

let pollNow: (() => Promise<void>) | null = null;

/** Check the visible remote tab right away (Retry on the "Can't reach" bar). */
export async function retryRemote(): Promise<void> {
  await pollNow?.();
}

/**
 * Reload open files when they change outside the app (an agent rewriting a
 * report, another editor, `git pull`, …).
 *
 * Local files: the backend watches them with FSEvents and emits `file-changed`.
 * Remote files: there are no events over ssh, so the visible remote tab's
 * mtime+size is polled while the window is focused, and once on focus.
 *
 * A change is judged by comparing the file's new text with the editor's: equal
 * means it was our own save (nothing to do); no unsaved edits means reload in
 * place; unsaved edits means show the "changed on disk" bar instead.
 */
export function initAutoReload(): void {
  // Keep the backend watching exactly the open local files.
  let watched = "";
  const syncWatches = () => {
    const on = useSettings.getState().settings.autoReload;
    const paths = on
      ? [...new Set(Object.values(useStore.getState().docs).flatMap((d) => (d.path ? [d.path] : [])))].sort()
      : [];
    const key = paths.join("\n");
    if (key === watched) return;
    watched = key;
    void watchFiles(paths).catch(() => {});
  };
  useStore.subscribe(syncWatches);
  useSettings.subscribe(syncWatches);
  syncWatches();

  // Editors often write a file in several steps; act once it settles.
  const timers = new Map<string, ReturnType<typeof setTimeout>>();
  void listen<string>("file-changed", (event) => {
    const path = event.payload;
    clearTimeout(timers.get(path));
    timers.set(
      path,
      setTimeout(() => {
        timers.delete(path);
        const doc = Object.values(useStore.getState().docs).find((d) => d.path === path);
        if (doc) void check(doc.id);
      }, 200),
    );
  });

  // Remote: poll the visible tab only.
  const signatures = new Map<string, string>();
  const polledAt = new Map<string, number>();
  const health = new Map<string, RemoteHealth>();
  let polling = false;
  const pollRemote = async (force = false) => {
    if (polling || !useSettings.getState().settings.autoReload || !document.hasFocus()) return;
    const { activeId, docs } = useStore.getState();
    const doc = docs[activeId];
    if (!doc?.remote) return;
    const every = isGithubHost(doc.remote.host) ? GITHUB_POLL_MS : REMOTE_POLL_MS;
    const started = Date.now();
    if (!force && started - (polledAt.get(doc.id) ?? 0) < every - 500) return;
    polledAt.set(doc.id, started);
    polling = true;
    const state = health.get(doc.id) ?? new RemoteHealth();
    health.set(doc.id, state);
    try {
      const sig = await remoteStat(doc.remote.host, doc.remote.path);
      // The first check compares the text too: the file may have changed
      // since it was read. Recorded only once read, so a failed read retries.
      if (signatures.get(doc.id) !== sig) {
        if (!(await check(doc.id))) throw new Error("The file changed, but couldn't be read.");
        signatures.set(doc.id, sig);
      }
      state.ok(Date.now());
      useStore.getState().setRemoteTrouble(doc.id, null);
    } catch (err) {
      // Offline, file gone, ssh hiccup: try again next tick, and say so if it lasts.
      const trouble = state.failed(started, Date.now(), err instanceof Error ? err.message : String(err));
      if (trouble && useStore.getState().docs[doc.id]) useStore.getState().setRemoteTrouble(doc.id, trouble);
    } finally {
      polling = false;
    }
  };
  pollNow = () => pollRemote(true);
  setInterval(() => void pollRemote(), REMOTE_POLL_MS);
  window.addEventListener("focus", () => void pollRemote());
}

/**
 * Re-read a doc's file and reload it, or flag it if it has unsaved edits.
 * False when the file couldn't be read.
 */
async function check(docId: string): Promise<boolean> {
  const doc = useStore.getState().docs[docId];
  if (!doc || (!doc.path && !doc.remote)) return false;
  let disk: string;
  try {
    disk = doc.remote ? await readRemoteFile(doc.remote.host, doc.remote.path) : await readTextFile(doc.path!);
  } catch {
    return false; // deleted or mid-write; the next change event will tell us
  }
  const state = useStore.getState();
  const current = state.docs[docId];
  if (!current) return false;
  const live = getEditorView(docId)?.state.doc.toString() ?? current.content;
  if (disk === live) {
    // Our own save (or the same text): just make sure it counts as saved.
    if (current.saved !== disk) state.applyExternal(docId, disk);
    return true;
  }
  if (disk === current.saved) return true; // nothing new on disk
  if (live === current.saved) state.applyExternal(docId, disk);
  else state.setChangedOnDisk(docId, true);
  return true;
}
