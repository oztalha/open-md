import { downloadRemote, pathExists, readRemoteFile, readTextFile, uploadFile } from "./ipc";
import { localImageRefs } from "./docLinks";

/** `ref` (as written in a document) resolved against `dir`, `.` and `..` collapsed; null if absolute. */
export function resolveRef(dir: string, ref: string): string | null {
  let raw: string;
  try {
    raw = decodeURI(ref.split(/[?#]/)[0]);
  } catch {
    raw = ref.split(/[?#]/)[0];
  }
  if (!raw || raw.startsWith("/") || raw.startsWith("~")) return null;
  const out: string[] = [];
  for (const part of `${dir}/${raw}`.split("/")) {
    if (part === "..") out.pop();
    else if (part !== "." && (part !== "" || out.length === 0)) out.push(part);
  }
  return out.join("/") || "/";
}

const dirOf = (p: string) => p.slice(0, p.lastIndexOf("/")) || "/";

/** The images a document shows by relative path, as (path from here, path there). */
function imagePairs(markdown: string, fromDir: string, toDir: string): [string, string][] {
  const pairs: [string, string][] = [];
  for (const ref of localImageRefs(markdown)) {
    const from = resolveRef(fromDir, ref);
    const to = resolveRef(toDir, ref);
    if (from && to) pairs.push([from, to]);
  }
  return pairs;
}

export interface TransferResult {
  images: number;
  /** Images the document shows that couldn't be copied, with why. */
  missing: string[];
}

/** Upload… a file on this Mac to `host:remotePath`, with the images it shows. */
export async function uploadWithImages(localPath: string, host: string, remotePath: string): Promise<TransferResult> {
  await uploadFile(host, localPath, remotePath);
  const text = /\.(md|markdown|mdown|mkd|txt)$/i.test(localPath) ? await readTextFile(localPath).catch(() => "") : "";
  const result: TransferResult = { images: 0, missing: [] };
  for (const [from, to] of imagePairs(text, dirOf(localPath), dirOf(remotePath))) {
    try {
      if (!(await pathExists(from))) throw new Error("not on this Mac");
      await uploadFile(host, from, to);
      result.images++;
    } catch (err) {
      result.missing.push(`${from}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return result;
}

/** Download… `host:remotePath` to `localPath`, with the images it shows. */
export async function downloadWithImages(host: string, remotePath: string, localPath: string): Promise<TransferResult> {
  await downloadRemote(host, remotePath, localPath);
  const text = /\.(md|markdown|mdown|mkd|txt)$/i.test(remotePath) ? await readRemoteFile(host, remotePath).catch(() => "") : "";
  const result: TransferResult = { images: 0, missing: [] };
  for (const [from, to] of imagePairs(text, dirOf(remotePath), dirOf(localPath))) {
    try {
      await downloadRemote(host, from, to);
      result.images++;
    } catch (err) {
      result.missing.push(`${host}:${from}: ${(err instanceof Error ? err.message : String(err)).split("\n").pop()}`);
    }
  }
  return result;
}
