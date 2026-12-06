/**
 * Minimal GitHub client for the world routes. Only ever talks to api.github.com (and github.blog for the
 * news feed); callers pass paths, never URLs. Uses GITHUB_TOKEN when present, anonymous otherwise.
 */

const API_ORIGIN = "https://api.github.com";
const TIMEOUT_MS = 9_000;
/** Generic client name; never identify the deployment or its owner upstream. */
export const USER_AGENT = "commit-almanac";

export type WorldErrorStatus = 400 | 404 | 429 | 502;

export class WorldError extends Error {
  readonly status: WorldErrorStatus;
  constructor(status: WorldErrorStatus, message: string) {
    super(message);
    this.name = "WorldError";
    this.status = status;
  }
}

export function githubToken(): string | null {
  const token = typeof process !== "undefined" ? process.env.GITHUB_TOKEN?.trim() : undefined;
  return token ? token : null;
}

type FetchOptions = {
  token: string | null;
  /** Seconds to keep a 200 response in the Next data cache; omit to skip it. Ignored outside Next. */
  revalidate?: number;
  accept?: string;
  method?: "GET" | "POST";
  body?: string;
};

function buildInit(options: FetchOptions, token: string | null): RequestInit {
  const headers: Record<string, string> = {
    Accept: options.accept ?? "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    "User-Agent": USER_AGENT,
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.body !== undefined) headers["Content-Type"] = "application/json";
  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
    body: options.body,
    redirect: "follow",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  };
  if (options.revalidate !== undefined) init.next = { revalidate: options.revalidate };
  else init.cache = "no-store";
  return init;
}

/** Fetches `path` (must start with "/") from api.github.com. Network failures become a 502 WorldError. */
export async function githubFetch(path: string, options: FetchOptions): Promise<Response> {
  if (!path.startsWith("/") || path.startsWith("//")) throw new WorldError(502, "Bad upstream path.");
  const url = `${API_ORIGIN}${path}`;
  try {
    let response = await fetch(url, buildInit(options, options.token));
    // A revoked or mistyped token should degrade to the anonymous limit, not break the route.
    if (response.status === 401 && options.token && options.method !== "POST") {
      response = await fetch(url, buildInit(options, null));
    }
    return response;
  } catch (error) {
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "failed";
    throw new WorldError(502, `GitHub request ${reason}. Try again in a moment.`);
  }
}

/** True for GitHub's primary and secondary rate-limit responses. */
export function isRateLimited(response: Response): boolean {
  if (response.status === 429) return true;
  if (response.status !== 403) return false;
  return response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after");
}

export function rateLimitError(response: Response | null): WorldError {
  const reset = Number(response?.headers.get("x-ratelimit-reset"));
  const retryAfter = Number(response?.headers.get("retry-after"));
  const seconds = Number.isFinite(retryAfter) && retryAfter > 0
    ? retryAfter
    : Number.isFinite(reset) && reset > 0
      ? reset - Date.now() / 1000
      : NaN;
  let wait = " Try again in a few minutes.";
  if (Number.isFinite(seconds) && seconds > 0) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    wait = ` Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  }
  return new WorldError(429, `GitHub is rate limiting this site right now.${wait}`);
}

/** Maps a non-OK upstream response to the error the route should return. */
export function upstreamError(response: Response, notFound: string): WorldError {
  if (response.status === 404) return new WorldError(404, notFound);
  if (isRateLimited(response)) return rateLimitError(response);
  return new WorldError(502, "GitHub didn't answer properly. Try again in a moment.");
}

/** Parses a JSON body, turning malformed payloads into a 502. */
export async function readJson(response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    throw new WorldError(502, "GitHub sent an unreadable response. Try again in a moment.");
  }
}

// --- Narrowing helpers for untyped upstream JSON ---

export type Json = Record<string, unknown>;

export function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(value: unknown): string | null {
  return typeof value === "string" && value.trim() !== "" ? value : null;
}

export function num(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export function record(value: unknown): Json {
  return isRecord(value) ? value : {};
}
