import { Menu, MenuItem, PredefinedMenuItem } from "@tauri-apps/api/menu";
import { revealItemInDir } from "@tauri-apps/plugin-opener";
import { browseRemoteAt, useStore } from "./store";
import { keybindFor, useSettings } from "./settings";
import { askToSave, copyToClipboard, pickDownloadPath, showError } from "./ipc";
import { downloadWithImages } from "./transfer";
import { isDirty } from "./types";
import { getRecents, isPinned, removeRecent, togglePin } from "./recent";
import { remoteUrl } from "./remote";
import { isGithubHost, parseOpenSpec } from "./remote";
import { basename } from "./types";
import { latestPublished } from "./publish";
import { selectionClip, writeClip } from "./copy";

/**
 * Native right-click menu for a tab/document. Built fresh each time so it
 * reflects the current document (e.g. "Reveal in Finder" only when saved to
 * disk). `docId` is the document the menu acts on (the active doc's id).
 */
export async function showTileContextMenu(docId: string): Promise<void> {
  const state = useStore.getState();
  const doc = state.docs[docId];
  if (!doc) return;
  const path = doc.path ?? null;
  // Reload/Copy Path need a backing file (local path or remote SSH ref).
  const hasFile = !!(doc.path || doc.remote);
  state.selectTab(docId);
  const published = latestPublished(doc);

  // Open spec for pinning: the same string Recents uses.
  const spec = doc.remote ? remoteUrl(doc.remote) : (doc.path ?? "");

  const separator = () => PredefinedMenuItem.new({ item: "Separator" });
  // Text selected in the preview: offer Copy (taken now, before the menu
  // opens), the same clean copy as ⌘C.
  const anchor = window.getSelection()?.anchorNode;
  const inPreview = !!(anchor instanceof Element ? anchor : anchor?.parentElement)?.closest(".preview");
  const clip = inPreview ? selectionClip() : null;
  // Show each action's shortcut (the user's current binding) in the menu.
  const settings = useSettings.getState().settings;
  const item = (text: string, action: () => void, keyId?: string) => {
    const accelerator = keyId ? keybindFor(settings, keyId) : "";
    return MenuItem.new({ text, action, ...(accelerator ? { accelerator } : {}) });
  };

  const items = await Promise.all([
    ...(clip
      ? [
          MenuItem.new({ text: "Copy", accelerator: "CmdOrCtrl+C", action: () => void writeClip(clip) }),
          separator(),
        ]
      : []),
    ...(hasFile
      ? [
          item("Reload", () => void useStore.getState().reloadDoc(docId), "reload"),
          item("Copy Path", () => void useStore.getState().copyDocPath(docId), "copy-path"),
          ...(published
            ? [item("Copy Published Link", () => void copyToClipboard(published.url), "copy-published")]
            : []),
          ...(hasFile
            ? [item("Update from Page…", () => useStore.getState().setUpdateFrom(docId), "update-from-page")]
            : []),
          // Not on GitHub: read-only there.
          ...(doc.remote && isGithubHost(doc.remote.host)
            ? []
            : [item("Rename…", () => useStore.getState().setRenaming(docId))]),
          MenuItem.new({
            text: isPinned(spec) ? "Unpin" : "Pin",
            action: () => togglePin(spec, basename(spec)),
          }),
        ]
      : []),
    // No leading separator on an untitled doc (the menu is then just Close Tab).
    ...(hasFile ? [separator()] : []),
    ...(path
      ? [
          item("Reveal in Finder", () => void revealItemInDir(path)),
          item("Upload…", () => void uploadDoc(docId)),
        ]
      : []),
    ...(doc.remote
      ? [
          // The remote twin of Reveal in Finder: the browser opens at the
          // file's folder with the file highlighted.
          item("Show in File Browser", () => useStore.getState().setRemoteBrowser("open")),
          item("Download…", () => void downloadDoc(docId)),
        ]
      : []),
    item("Close Tab", () => void useStore.getState().closeTab(docId), "close-pane"),
  ]);

  const menu = await Menu.new({ items });
  await menu.popup();
}

/**
 * Copy a remote document's file to this Mac (save dialog, then Finder shows
 * it). It's the file as saved on the remote machine; unsaved edits aren't in it.
 */
async function downloadDoc(docId: string): Promise<void> {
  const doc = useStore.getState().docs[docId];
  if (doc?.remote) await downloadFile(doc.remote.host, doc.remote.path);
}

/** Download… a remote file (and the images it shows) to a place picked on this Mac. */
async function downloadFile(host: string, remotePath: string): Promise<void> {
  const name = remotePath.split("/").pop() || "download.md";
  const local = await pickDownloadPath(name);
  if (!local) return;
  try {
    const done = await downloadWithImages(host, remotePath, local);
    const images = done.images ? ` with ${done.images} image${done.images === 1 ? "" : "s"}` : "";
    useStore.getState().setNotice({
      text: `Downloaded to ${local}${images}`,
      detail: done.missing.length
        ? `${done.missing.length} image${done.missing.length === 1 ? "" : "s"} not copied:\n${done.missing.slice(0, 3).join("\n")}`
        : undefined,
      actions: [
        { label: "Open", run: () => void useStore.getState().openPaths([local]) },
        { label: "Reveal in Finder", run: () => void revealItemInDir(local) },
      ],
    });
  } catch (err) {
    await showError(String(err));
  }
}

/** Upload… a document's file on this Mac: unsaved edits are saved first (asked). */
async function uploadDoc(docId: string): Promise<void> {
  const s = useStore.getState();
  const doc = s.docs[docId];
  if (!doc?.path) return;
  if (isDirty(doc)) {
    if (!(await askToSave(doc.title))) return;
    if (!(await s.saveDoc(docId))) return;
  }
  s.startUpload(doc.path);
}

/** Right-click on a Recent entry in the sidebar. */
export async function showRecentContextMenu(spec: string): Promise<void> {
  const parsed = parseOpenSpec(spec, "");
  // Same rules as Copy Path (⇧⌘C): bare path unless "include host" is on.
  const withHost = useSettings.getState().settings.copyPathWithHost;
  const path =
    parsed.kind === "remote"
      ? withHost
        ? `${parsed.ref.host}:${parsed.ref.path}`
        : parsed.ref.path
      : parsed.path;

  const pinned = isPinned(spec);
  const label = basename(parsed.kind === "remote" ? parsed.ref.path : parsed.path);
  const inRecents = pinned || getRecents().some((e) => e.spec === spec);
  // The file as a document, to look up where it was published.
  const asDoc = {
    id: "",
    title: label,
    content: "",
    saved: "",
    path: parsed.kind === "remote" ? null : parsed.path,
    remote: parsed.kind === "remote" ? parsed.ref : null,
  };
  const published = latestPublished(asDoc);
  const settings = useSettings.getState().settings;
  const item = (text: string, action: () => void, keyId?: string) => {
    const accelerator = keyId ? keybindFor(settings, keyId) : "";
    return MenuItem.new({ text, action, ...(accelerator ? { accelerator } : {}) });
  };
  const dirOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

  const items = await Promise.all([
    item("Open", () => void useStore.getState().openPaths([spec])),
    item("Copy Path", () => void copyToClipboard(path), "copy-path"),
    ...(published ? [item("Copy Published Link", () => void copyToClipboard(published.url), "copy-published")] : []),
    item(pinned ? "Unpin" : "Pin", () => togglePin(spec, label)),
    PredefinedMenuItem.new({ item: "Separator" }),
    ...(parsed.kind === "remote"
      ? [
          item("Show in File Browser", () => browseRemoteAt(parsed.ref.host, dirOf(parsed.ref.path))),
          ...(isGithubHost(parsed.ref.host)
            ? []
            : [item("Download…", () => void downloadFile(parsed.ref.host, parsed.ref.path))]),
        ]
      : [
          item("Reveal in Finder", () => void revealItemInDir(parsed.path)),
          item("Upload…", () => useStore.getState().startUpload(parsed.path)),
        ]),
    ...(inRecents
      ? [
          PredefinedMenuItem.new({ item: "Separator" }),
          item(pinned ? "Remove" : "Remove from Recents", () => removeRecent(spec)),
        ]
      : []),
  ]);
  const menu = await Menu.new({ items });
  await menu.popup();
}
