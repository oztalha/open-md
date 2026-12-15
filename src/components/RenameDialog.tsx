import { useEffect, useState } from "react";
import { useStore } from "../store";
import { badName, renameFile } from "../rename";
import { basename } from "../types";

/** Tab menu → Rename…: rename the document's file (on this Mac or its ssh host). */
export function RenameDialog() {
  const docId = useStore((s) => s.renaming);
  return docId ? <Rename docId={docId} /> : null;
}

function Rename({ docId }: { docId: string }) {
  const close = () => useStore.getState().setRenaming(null);
  const doc = useStore.getState().docs[docId];
  const host = doc?.remote?.host ?? null;
  const path = doc?.remote?.path ?? doc?.path ?? "";
  const [name, setName] = useState(() => basename(path));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  if (!doc || !path) return null;

  const run = async () => {
    const next = name.trim();
    const problem = badName(next);
    if (problem) return setError(problem);
    setBusy(true);
    try {
      await renameFile(host, path, next);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };

  return (
    <div className="settings-backdrop" onClick={() => !busy && close()}>
      <div className="remote-prompt publish-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="publish-head">
          <span className="remote-prompt-label">Rename{host ? ` on ${host}` : ""}</span>
        </div>
        <input
          className="remote-prompt-input"
          value={name}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoFocus
          disabled={busy}
          // Select the name without its extension, like Finder.
          onFocus={(event) => {
            const dot = event.currentTarget.value.lastIndexOf(".");
            event.currentTarget.setSelectionRange(0, dot > 0 ? dot : event.currentTarget.value.length);
          }}
          onChange={(event) => {
            setName(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void run();
            }
          }}
        />
        {error && <p className="publish-status rb-error">{error}</p>}
        <div className="remote-prompt-actions">
          <span className="rb-where">{busy ? "Renaming…" : ""}</span>
          <button className="remote-prompt-cancel" onClick={close} disabled={busy}>
            Cancel
          </button>
          <button
            className="remote-prompt-open"
            onClick={() => void run()}
            disabled={busy || !name.trim() || name.trim() === basename(path)}
          >
            Rename
          </button>
        </div>
      </div>
    </div>
  );
}
