/** Why the remote file on screen may be out of date (shown as a bar over it). */
export interface RemoteTrouble {
  /** The file itself is gone; otherwise its host can't be reached (or read). */
  gone: boolean;
  /** When it was last known to be current (ms), if it ever was. */
  since: number | null;
  error: string;
}

/** Failing for this long shows the bar: a blip on the network doesn't. */
const TROUBLE_AFTER_MS = 10_000;

/** The error to show, without the noise of the second (macOS-style) `stat` try. */
export function cleanError(raw: string): string {
  const lines = raw.split("\n").filter((l) => l.trim() && !l.includes("%m %z"));
  return lines.join("\n").trim() || "The file couldn't be read.";
}

/**
 * Tracks one file's checks. `failed` returns the trouble to show once checks
 * have failed for a while, counting from the start of the first failed one
 * (a single try can take a minute to time out); null before that.
 */
export class RemoteHealth {
  private okAt: number | null = null;
  private failingFrom: number | null = null;

  ok(now: number): void {
    this.okAt = now;
    this.failingFrom = null;
  }

  failed(startedAt: number, now: number, raw: string): RemoteTrouble | null {
    this.failingFrom ??= startedAt;
    if (now - this.failingFrom < TROUBLE_AFTER_MS) return null;
    const error = cleanError(raw);
    // Only `stat` says a file is gone: ssh's own errors can use the same words.
    return { gone: /^stat: .*No such file or directory/im.test(error), since: this.okAt, error };
  }
}

/** "8:20 AM", with the day when it isn't today. */
export function clockTime(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === new Date(now).toDateString()) return time;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}
