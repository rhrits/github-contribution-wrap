/** Server-only fetch helpers shared by the GitHub loaders. */

export const PROFILE_REVALIDATE_SECONDS = 3600;
/** A finished calendar year never changes, so keep it for a month. */
export const PAST_YEAR_REVALIDATE_SECONDS = 30 * 86_400;
const REQUEST_TIMEOUT_MS = 15_000;
/** Generic client name; never identify the deployment or its owner upstream. */
const USER_AGENT = "commit-almanac";

export type GithubErrorStatus = 400 | 404 | 429 | 502;

export class GithubDataError extends Error {
  readonly status: GithubErrorStatus;
  constructor(status: GithubErrorStatus, message: string) {
    super(message);
    this.name = "GithubDataError";
    this.status = status;
  }
}

export type RequestKind = "rest" | "graphql" | "html" | "jogruber";

export type LoadContext = {
  token: string | null;
  /** Lowercased login, used for cache tags. */
  key: string;
  onRequest?: (kind: RequestKind, url: string, status: number, ms: number) => void;
};

type CachePlan = { revalidate: number; tags?: string[] };

export async function cachedFetch(
  ctx: LoadContext,
  kind: RequestKind,
  url: string,
  init: RequestInit,
  plan: CachePlan,
): Promise<Response> {
  const started = Date.now();
  const headers = new Headers(init.headers);
  headers.set("User-Agent", USER_AGENT);
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      next: { revalidate: plan.revalidate, tags: plan.tags ?? [`github:${ctx.key}`] },
    });
  } catch (error) {
    ctx.onRequest?.(kind, url, 0, Date.now() - started);
    const reason = error instanceof Error && error.name === "TimeoutError" ? "timed out" : "failed";
    throw new GithubDataError(502, `GitHub request ${reason}. Try again in a moment.`);
  }
  ctx.onRequest?.(kind, url, response.status, Date.now() - started);
  return response;
}

export function restHeaders(token: string | null): HeadersInit {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  return headers;
}

/** True for GitHub's primary and secondary rate-limit responses. */
export function isRateLimited(response: Response): boolean {
  if (response.status === 429) return true;
  if (response.status !== 403) return false;
  return response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after");
}

export function rateLimitError(response: Response | null, authenticated: boolean): GithubDataError {
  let wait = "";
  const reset = Number(response?.headers.get("x-ratelimit-reset"));
  const retryAfter = Number(response?.headers.get("retry-after"));
  const seconds = Number.isFinite(retryAfter) && retryAfter > 0
    ? retryAfter
    : Number.isFinite(reset) && reset > 0
      ? reset - Date.now() / 1000
      : NaN;
  if (Number.isFinite(seconds) && seconds > 0) {
    const minutes = Math.max(1, Math.ceil(seconds / 60));
    wait = ` Try again in about ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  } else {
    wait = " Try again in a few minutes.";
  }
  const why = authenticated
    ? "GitHub is rate limiting this site right now."
    : "GitHub's public API limit for this site has been reached (no token is configured).";
  return new GithubDataError(429, `${why}${wait}`);
}

/** Parses `Link: <…>; rel="next"` into the next page URL. */
export function nextLink(response: Response): string | null {
  const link = response.headers.get("link");
  if (!link) return null;
  for (const part of link.split(",")) {
    const match = part.match(/<([^>]+)>\s*;\s*rel="next"/);
    if (match) return match[1];
  }
  return null;
}

/** Runs `task` over `items` with at most `limit` in flight, preserving order. */
export async function mapLimit<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      results[index] = await task(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}
