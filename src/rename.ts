import { useStore } from "./store";
import { renamePath } from "./ipc";
import { getPins, getRecents, renameRecent } from "./recent";
import { moveAnnotations } from "./annotations";
import { movePublished } from "./publish";
import { moveImportSource } from "./importSource";
import { parseOpenSpec, remoteUrl } from "./remote";
import { basename } from "./types";

/** Why `name` can't be a new file name, or null if it can. */
export function badName(name: string): string | null {
  if (!name) return "Type a name.";
  if (name.includes("/")) return "A name can't contain “/”.";
  if (name === "." || name === "..") return "That name is reserved.";
  return null;
}

const keyOf = (host: string | null, path: string) => (host ? `${host}:${path}` : path);
const specOf = (host: string | null, path: string) => (host ? remoteUrl({ host, path }) : path);

/** `p` moved along with `from` → `to` (the item itself, or something inside a folder). */
function moved(p: string, from: string, to: string): string | null {
  if (p === from) return to;
  return p.startsWith(`${from}/`) ? to + p.slice(from.length) : null;
}

/**
 * Rename a file or folder (on this Mac when `host` is null) to `name` in the
 * same folder. Open tabs, Recent / Pinned, highlights and publish records
 * follow it. Throws the reason it couldn't.
 */
export async function renameFile(host: string | null, from: string, name: string): Promise<string> {
  const problem = badName(name);
  if (problem) throw new Error(problem);
  const dir = from.slice(0, from.lastIndexOf("/"));
  const to = `${dir}/${name}`;
  if (to === from) return to;
  await renamePath(host, from, to);

  // Open documents (a renamed folder takes the files in it along).
  const h = host;
  useStore.setState((s) => {
    const docs = { ...s.docs };
    for (const [id, d] of Object.entries(docs)) {
      const local = !host && d.path ? moved(d.path, from, to) : null;
      const remote = h && d.remote?.host === h ? moved(d.remote.path, from, to) : null;
      if (local) docs[id] = { ...d, path: local, title: basename(local) };
      else if (remote) docs[id] = { ...d, remote: { host: h!, path: remote }, title: basename(remote) };
    }
    return { docs };
  });

  for (const e of [...getPins(), ...getRecents()]) {
    const ref = parseOpenSpec(e.spec, "");
    const p = ref.kind === "remote" ? (ref.ref.host === host ? ref.ref.path : null) : host ? null : ref.path;
    const next = p ? moved(p, from, to) : null;
    if (!p || !next) continue;
    const label = host ? `${basename(next)} — ${host}` : basename(next);
    renameRecent(e.spec, specOf(host, next), label);
    moveAnnotations(keyOf(host, p), keyOf(host, next));
    movePublished(keyOf(host, p), keyOf(host, next));
    moveImportSource(keyOf(host, p), keyOf(host, next));
  }
  // Highlights / records of the item itself, if it wasn't in Recent.
  moveAnnotations(keyOf(host, from), keyOf(host, to));
  movePublished(keyOf(host, from), keyOf(host, to));
  moveImportSource(keyOf(host, from), keyOf(host, to));
  return to;
}
