import { useEffect, useState } from "react";
import type { PublishTarget } from "../ipc";
import { listFolders, type TargetFolder } from "../publish";

/** A picked folder: its id and the names on the way to it ("ACE / designs"). */
export interface PickedFolder {
  id: string;
  path: string;
}

const keyFor = (targetId: string) => `publishFolder:${targetId}`;

/** The folder last published into on `targetId` (null: the top level). */
export function lastFolder(targetId: string): PickedFolder | null {
  try {
    return JSON.parse(localStorage.getItem(keyFor(targetId)) ?? "null") as PickedFolder | null;
  } catch {
    return null;
  }
}

export function rememberFolder(targetId: string, folder: PickedFolder | null): void {
  if (folder) localStorage.setItem(keyFor(targetId), JSON.stringify(folder));
  else localStorage.removeItem(keyFor(targetId));
}

/**
 * "Folder: Root  Change…" for a new page on a target with folders. Change…
 * lists the folders; a name picks it, › opens it to pick one inside.
 */
export function FolderPicker({
  target,
  value,
  onChange,
  disabled,
}: {
  target: PublishTarget;
  value: PickedFolder | null;
  onChange: (folder: PickedFolder | null) => void;
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  // The folders being browsed, from the top: [{id, name}, …].
  const [trail, setTrail] = useState<TargetFolder[]>([]);
  const [items, setItems] = useState<TargetFolder[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const here = trail[trail.length - 1] ?? null;
  const canOpen = !!target.folders?.children;

  useEffect(() => {
    if (!open) return;
    let live = true;
    setItems(null);
    setError(null);
    listFolders(target, here?.id ?? null).then(
      (list) => live && setItems(list),
      (err) => live && setError(err instanceof Error ? err.message : String(err)),
    );
    return () => {
      live = false;
    };
  }, [open, target.id, here?.id]);

  const pathOf = (f: TargetFolder) => [...trail.map((t) => t.name), f.name].join(" / ");
  const pick = (folder: PickedFolder | null) => {
    onChange(folder);
    setOpen(false);
  };

  return (
    <div className="folder-picker">
      <div className="folder-picker-row">
        <span className="folder-picker-label">Folder</span>
        <span className="folder-picker-value" title={value?.path ?? "Top level"}>
          {value?.path ?? "Root"}
        </span>
        <button type="button" className="import-source-link" disabled={disabled} onClick={() => setOpen(!open)}>
          {open ? "Done" : "Change…"}
        </button>
      </div>
      {open && (
        <div className="folder-picker-list">
          <div className="folder-picker-crumbs">
            <button type="button" onClick={() => setTrail([])} className={trail.length ? "" : "here"}>
              Root
            </button>
            {trail.map((f, i) => (
              <span key={f.id}>
                {" / "}
                <button
                  type="button"
                  onClick={() => setTrail(trail.slice(0, i + 1))}
                  className={i === trail.length - 1 ? "here" : ""}
                >
                  {f.name}
                </button>
              </span>
            ))}
            <span className="publish-meta-spacer" />
            <button
              type="button"
              className="folder-picker-choose"
              onClick={() => pick(here ? { id: here.id, path: trail.map((t) => t.name).join(" / ") } : null)}
            >
              Put it here
            </button>
          </div>
          {error && <p className="publish-status rb-error">{error}</p>}
          {!error && items == null && <p className="rb-status">Loading folders…</p>}
          {items?.length === 0 && <p className="rb-status">No folders here.</p>}
          {items?.map((f) => (
            <div key={f.id} className={`folder-picker-item${value?.id === f.id ? " selected" : ""}`}>
              <button type="button" className="folder-picker-name" onClick={() => pick({ id: f.id, path: pathOf(f) })}>
                📁 {f.name}
              </button>
              {canOpen && (
                <button
                  type="button"
                  className="folder-picker-open"
                  data-tip="Show folders inside"
                  onClick={() => setTrail([...trail, f])}
                >
                  ›
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
