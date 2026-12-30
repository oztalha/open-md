import type { RemoteRef } from "./types";

export type OpenSpec = (
  | { kind: "local"; path: string }
  | { kind: "remote"; ref: RemoteRef }
) & {
  /** 1-based line to jump to, from a `path:LINE[:COL]` suffix or `line=`. */
  line?: number;
};

/**
 * Split a trailing `:LINE` or `:LINE:COL` (as printed by compilers, grep and
 * agents) off a path. A real filename ending in ":<digits>" is rare enough.
 */
export function splitLineSuffix(path: string): { path: string; line?: number } {
  const m = /^(.*?):(\d+)(?::\d+)?$/.exec(path);
  if (!m || !m[1] || m[1].endsWith("/")) return { path };
  return { path: m[1], line: Number(m[2]) };
}

/**
 * A safe `[user@]host` token. Must match the backend's `validate_host` — most
 * importantly, no leading `-` (which ssh would treat as an option, e.g.
 * `-oProxyCommand=…`). Defense-in-depth for openmd:// deep-link hosts; the
 * Rust command is the authoritative gate.
 */
export function isValidHost(host: string): boolean {
  if (isGithubHost(host)) return true;
  return host.length > 0 && !host.startsWith("-") && /^[A-Za-z0-9._@:[\]-]+$/.test(host);
}

/**
 * A GitHub repo as a read-only remote host: `github:OWNER/REPO@REF`, with paths
 * inside the repo. Mirrors `parse_host` in src-tauri/src/github.rs, which is
 * the authoritative gate.
 */
export function isGithubHost(host: string): boolean {
  const m = /^github:([A-Za-z0-9-]+)\/([A-Za-z0-9._-]+)@(.+)$/.exec(host);
  if (!m) return false;
  const [, owner, repo, ref] = m;
  return (
    !owner.startsWith("-") &&
    !repo.startsWith("-") &&
    repo !== "." &&
    repo !== ".." &&
    !/^[-/]|\/$|\.\.|\/\/|[\s~^:?*[\\%#]/.test(ref)
  );
}

/** `github:OWNER/REPO@REF:/path` (a ref never contains ":"). */
export function splitGithubSpec(spec: string): RemoteRef | null {
  const m = /^(github:[^:\s]+):(\/.*)?$/.exec(spec.trim());
  return m && isGithubHost(m[1]) ? { host: m[1], path: m[2] || "/" } : null;
}

/** A github.com link (repo, folder or file); resolved by the backend. */
export function isGithubUrl(spec: string): boolean {
  return /^(?:https?:\/\/)?(?:www\.)?github\.com\/[^/\s]+\/[^/\s]+/i.test(spec.trim());
}

/**
 * Classify a string passed to "open" — a local path, a remote `host:/path`
 * spec, or an `openmd://` deep link. An empty host falls back to the
 * configured default remote host.
 *
 * Accepted remote forms:
 *   openmd://open?host=HOST&path=/abs/path
 *   openmd://HOST/abs/path
 *   HOST:/abs/path        HOST:~/rel/path        :/abs/path (default host)
 */
export function parseOpenSpec(spec: string, defaultHost: string): OpenSpec {
  const parsed = parseOpenSpecRaw(spec, defaultHost);
  if (parsed.line) return parsed;
  if (parsed.kind === "local") {
    const { path, line } = splitLineSuffix(parsed.path);
    return line ? { kind: "local", path, line } : parsed;
  }
  const { path, line } = splitLineSuffix(parsed.ref.path);
  return line ? { kind: "remote", ref: { ...parsed.ref, path }, line } : parsed;
}

function parseOpenSpecRaw(spec: string, defaultHost: string): OpenSpec {
  const trimmed = spec.trim();

  if (/^openmd:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      let host = url.searchParams.get("host") ?? "";
      let path = url.searchParams.get("path") ?? "";
      if (!path) {
        // Path-style: openmd://HOST/abs/path
        host = host || decodeURIComponent(url.hostname);
        path = decodeURIComponent(url.pathname);
      }
      host = host || defaultHost;
      const lineParam = Number(url.searchParams.get("line")) || undefined;
      if (host && path && isValidHost(host)) return { kind: "remote", ref: { host, path }, line: lineParam };
    } catch {
      // fall through to local
    }
    return { kind: "local", path: trimmed };
  }

  const github = splitGithubSpec(trimmed);
  if (github) return { kind: "remote", ref: github };

  // HOST:/path or :/path — a colon that is not part of a "scheme://" and comes
  // before any slash. Local absolute paths (/Users/…) never match.
  const match = /^([A-Za-z0-9._@-]*):(?!\/\/)(.+)$/.exec(trimmed);
  if (match) {
    const host = match[1] || defaultHost;
    if (host && isValidHost(host)) return { kind: "remote", ref: { host, path: match[2] } };
  }

  return { kind: "local", path: trimmed };
}

/**
 * What to say about a link that can't be opened (null for a plain path):
 * otherwise it'd be looked up as a file and reported as moved or deleted.
 */
export function linkProblem(spec: string): string | null {
  if (/^mdviewer:\/\//i.test(spec)) {
    return `This link uses the old mdviewer:// format. Change it to openmd:// to open it:\n\n${spec.replace(/^mdviewer/i, "openmd")}`;
  }
  if (/^openmd:\/\//i.test(spec)) {
    return `This link can't be opened: it needs a valid host and a path, like openmd://open?host=HOST&path=/abs/file.md\n\n${spec}`;
  }
  return null;
}

/** Build an openmd:// deep link for a remote file (for docs / sharing). */
export function remoteUrl(ref: RemoteRef): string {
  const params = new URLSearchParams({ host: ref.host, path: ref.path });
  return `openmd://open?${params.toString()}`;
}

/**
 * A path as pasted from a chat or a web page, with the look-alike characters
 * they slip in made plain: zero-width spaces and soft hyphens dropped,
 * non-breaking and Unicode hyphens turned into "-", non-breaking spaces into
 * spaces, and surrounding whitespace trimmed. Tried when the path as given
 * isn't found (a real file name rarely holds these).
 */
export function plainPath(path: string): string {
  return path
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "")
    .replace(/[\u2010-\u2013\u2212\ufe63\uff0d]/g, "-")
    .replace(/[\u00a0\u202f\u2007]/g, " ")
    .trim();
}
