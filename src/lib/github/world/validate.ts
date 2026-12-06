/** Input validation for the world routes. Everything is checked before any upstream URL is built. */

const FULL_NAME_PATTERN = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})\/[A-Za-z0-9._-]{1,100}$/;
const MAX_PATH_LENGTH = 300;

export type RepoRef = { owner: string; name: string };

/** Returns the owner/name pair, or null when `value` is not a plausible repository full name. */
export function parseFullName(value: string): RepoRef | null {
  if (!FULL_NAME_PATTERN.test(value)) return null;
  const slash = value.indexOf("/");
  const owner = value.slice(0, slash);
  const name = value.slice(slash + 1);
  if (name === "." || name === "..") return null;
  return { owner, name };
}

/** `owner/name` with each part percent-encoded for use in an api.github.com path. */
export function repoPath(ref: RepoRef): string {
  return `${encodeURIComponent(ref.owner)}/${encodeURIComponent(ref.name)}`;
}

/**
 * Validates a repository-relative directory path. Returns the clean segments ([] for the root),
 * or null when the path is unsafe or malformed.
 */
export function parseDirPath(value: string): string[] | null {
  if (value === "") return [];
  if (value.length > MAX_PATH_LENGTH) return null;
  if (value.startsWith("/") || value.includes("\\")) return null;
  // Control characters (including NUL and newlines) never belong in a path.
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 0x20 || code === 0x7f) return null;
  }
  const segments = value.replace(/\/+$/, "").split("/");
  for (const segment of segments) {
    if (segment === "" || segment === "." || segment === "..") return null;
  }
  return segments;
}

export function encodeSegments(segments: readonly string[]): string {
  return segments.map((segment) => encodeURIComponent(segment)).join("/");
}
