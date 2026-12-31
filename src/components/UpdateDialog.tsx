import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { useStore } from "../store";
import { publishTargets, showError } from "../ipc";
import {
  importFromLink,
  importTargets,
  pageForDoc,
  pageForLink,
  placeImportedImages,
  replaceDocText,
  type PageForDoc,
} from "../publish";
import { keyForDoc } from "../annotations";
import { getEditorView } from "../editor/registry";
import { setImportSource, type ImportSource } from "../importSource";
import { updateSourceFor } from "../updateFromPage";
import { diffLines, mergeWithPage, type DiffLine } from "../textDiff";

/**
 * Update from Page: fetch the page a file came from, show what would change
 * (a git-style diff, this file → the page), then replace the file's text
 * with the page's or merge the page's changes into it. Nothing is published,
 * and the result is an unsaved change: ⌘S keeps it, ⌘Z undoes it.
 */
export function UpdateDialog() {
  const docId = useStore((s) => s.updateFrom);
  return docId ? <Update docId={docId} /> : null;
}

type State =
  | { kind: "loading"; label: string }
  | { kind: "ask" }
  | { kind: "error"; message: string }
  | {
      kind: "ready";
      source: ImportSource;
      label: string;
      page: PageForDoc;
      diff: { lines: DiffLine[]; added: number; removed: number };
    };

function Update({ docId }: { docId: string }) {
  const close = () => useStore.getState().setUpdateFrom(null);
  const [state, setState] = useState<State>({ kind: "loading", label: "the page" });
  const [busy, setBusy] = useState(false);
  // A file with no known page (e.g. imported before pages were remembered): its link, pasted.
  const [link, setLink] = useState("");
  const [asked, setAsked] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      close();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const targets = await publishTargets();
        const doc = useStore.getState().docs[docId];
        if (!doc || !keyForDoc(doc)) throw new Error("Save this file first: it isn't on disk yet.");
        let source = updateSourceFor(doc, targets);
        if (!source && asked) {
          const found = pageForLink(targets, asked);
          if (!found) throw new Error(`That isn't a link to ${importTargets(targets).map((t) => t.label).join(" or ")}.`);
          source = { target: found.target.id, id: found.id, url: asked.trim(), at: Date.now() };
        }
        if (!source) {
          if (live) setState({ kind: "ask" });
          return;
        }
        const targetId = source.target;
        const target = targets.find((t) => t.id === targetId)!;
        if (live) setState({ kind: "loading", label: target.label });
        const imported = await importFromLink([target], source.url);
        const view = getEditorView(docId);
        const page = await pageForDoc(doc, imported, view ? view.state.doc.toString() : doc.content);
        // The last text brought in, written the same way, so only real changes merge.
        if (source.base != null) source = { ...source, base: page.adapt(source.base) };
        // A pasted link is kept (no merge base yet: the file may differ from the page).
        if (asked) setImportSource(keyForDoc(doc)!, { target: source.target, id: source.id, url: source.url });
        if (live)
          setState({ kind: "ready", source, label: target.label, page, diff: diffLines(page.local, page.text) });
      } catch (err) {
        if (live) setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
      }
    })();
    return () => {
      live = false;
    };
  }, [docId, asked]);

  const apply = async (how: "replace" | "merge") => {
    if (state.kind !== "ready") return;
    const doc = useStore.getState().docs[docId];
    const key = keyForDoc(doc);
    if (!doc || !key) return;
    setBusy(true);
    const merged =
      how === "merge" && state.source.base != null ? mergeWithPage(state.page.local, state.source.base, state.page.text) : null;
    try {
      await replaceDocText(docId, merged ? merged.text : state.page.text);
      await placeImportedImages(doc, state.page.images);
      const { at: _at, ...source } = state.source;
      setImportSource(key, { ...source, base: state.page.text });
      close();
      if (merged?.conflicts)
        void showError(
          "Some lines changed both here and on the page. They're marked with <<<<<<< / ======= / >>>>>>> in the file: pick what to keep, then save.",
        );
    } catch (err) {
      setBusy(false);
      setState({ kind: "error", message: err instanceof Error ? err.message : String(err) });
    }
  };

  const ready = state.kind === "ready" ? state : null;
  const sameText = !!ready && ready.diff.lines.length === 0;
  const toSave = ready?.page.imagesFromSite ?? 0;
  const same = sameText && toSave === 0;
  const base = ready?.source.base;
  // Merging only differs from replacing when this file changed since it was last brought in.
  const canMerge = !!ready && base != null && ready.page.local !== base && ready.page.text !== base;

  return (
    <div className="settings-backdrop" onClick={() => !busy && close()}>
      <div className="remote-prompt publish-dialog update-dialog" onClick={(event) => event.stopPropagation()}>
        <div className="publish-head">
          <span className="remote-prompt-label">Update from {ready?.label ?? (state.kind === "loading" ? state.label : "Page")}</span>
          {ready && (
            <button type="button" className="import-source-link" onClick={() => void openUrl(ready.source.url)}>
              Open page
            </button>
          )}
        </div>

        {state.kind === "loading" && <p className="rb-status">Fetching the {state.label} page…</p>}
        {state.kind === "ask" && (
          <>
            <p className="publish-status">Which page does this file come from? Paste its link; it's remembered for next time.</p>
            <input
              className="remote-prompt-input"
              placeholder="Paste the page's link"
              value={link}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              autoFocus
              onChange={(event) => setLink(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && link.trim()) {
                  event.preventDefault();
                  setAsked(link.trim());
                }
              }}
            />
          </>
        )}
        {state.kind === "error" && <p className="publish-status rb-error">{state.message}</p>}
        {ready && same && <p className="publish-status">This file already matches the page.</p>}
        {ready && toSave > 0 && (
          <p className="publish-status">
            {sameText ? "The text already matches the page. " : ""}
            {toSave} image{toSave === 1 ? "" : "s"} shown from {ready.label} will be saved next to this file.
          </p>
        )}
        {ready && !sameText && (
          <>
            <p className="publish-status">
              Changes the page would make to this file:{" "}
              <span className="diff-added">+{ready.diff.added}</span>{" "}
              <span className="diff-removed">−{ready.diff.removed}</span>
              {canMerge ? ". This file also changed since it was last brought in: Merge keeps those edits." : "."}
            </p>
            <div className="diff-view" role="table">
              {ready.diff.lines.map((l, i) => (
                <div key={i} className={`diff-line diff-${l.kind}`} role="row">
                  <span className="diff-num">{l.old ?? ""}</span>
                  <span className="diff-num">{l.new ?? ""}</span>
                  <span className="diff-sign">{l.kind === "add" ? "+" : l.kind === "del" ? "−" : ""}</span>
                  <span className="diff-text">{l.text || " "}</span>
                </div>
              ))}
            </div>
          </>
        )}

        <div className="remote-prompt-actions">
          <span className="rb-where">{busy ? "Updating…" : ready && !same ? "Applied as unsaved changes: ⌘S keeps, ⌘Z undoes." : ""}</span>
          <button className="remote-prompt-cancel" onClick={close} disabled={busy}>
            {same || state.kind === "error" ? "Close" : "Cancel"}
          </button>
          {state.kind === "ask" && (
            <button className="remote-prompt-open" onClick={() => setAsked(link.trim())} disabled={!link.trim()}>
              Compare
            </button>
          )}
          {ready && !same && canMerge && (
            <button className="remote-prompt-cancel" onClick={() => void apply("merge")} disabled={busy}>
              Merge
            </button>
          )}
          {ready && !same && (
            <button className="remote-prompt-open" onClick={() => void apply("replace")} disabled={busy}>
              {sameText ? `Save image${toSave === 1 ? "" : "s"}` : "Replace with page"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
