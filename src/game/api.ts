import type { Pulse, RepoDetail, RepoDir, UserDetail } from "@/lib/github/world/types";

export type { Pulse, PulseEvent, PulseNews, PulseRelease, PulseStory, RepoDetail, RepoDir, RepoSummary, TreeEntry, UserDetail } from "@/lib/github/world/types";

/** A failed call to one of the /api/github world routes. `status` is 0 when the request never got a response. */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

const cache = new Map<string, Promise<unknown>>();

async function request<T>(url: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { accept: "application/json" } });
  } catch {
    throw new ApiError("The network request failed.", 0);
  }
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  if (!response.ok || body === null || typeof body !== "object") {
    const message = body && typeof body === "object" && typeof (body as { error?: unknown }).error === "string" ? (body as { error: string }).error : `Request failed (${response.status}).`;
    throw new ApiError(message, response.status);
  }
  return body as T;
}

/** One request per URL per page; failures are forgotten so "Try again" really retries. */
function cached<T>(url: string): Promise<T> {
  const hit = cache.get(url);
  if (hit) return hit as Promise<T>;
  const pending = request<T>(url);
  cache.set(url, pending);
  pending.catch(() => {
    if (cache.get(url) === pending) cache.delete(url);
  });
  return pending;
}

export const REPO_NAME = /^[\w.-]+\/[\w.-]+$/;
export const LOGIN_NAME = /^[\w-]+$/;

export function fetchRepo(fullName: string): Promise<RepoDetail> {
  if (!REPO_NAME.test(fullName)) return Promise.reject(new ApiError("That is not a repository name.", 400));
  return cached<RepoDetail>(`/api/github/repo?full_name=${encodeURIComponent(fullName)}`);
}

export function fetchRepoDir(fullName: string, path: string): Promise<RepoDir> {
  if (!REPO_NAME.test(fullName)) return Promise.reject(new ApiError("That is not a repository name.", 400));
  return cached<RepoDir>(`/api/github/repo/dir?full_name=${encodeURIComponent(fullName)}&path=${encodeURIComponent(path)}`);
}

export function fetchUser(login: string): Promise<UserDetail> {
  if (!LOGIN_NAME.test(login)) return Promise.reject(new ApiError("That is not a GitHub login.", 400));
  return cached<UserDetail>(`/api/github/user?login=${encodeURIComponent(login)}`);
}

let pulseAt = 0;

function rows<T>(value: T[] | undefined): T[] {
  return Array.isArray(value) ? value : [];
}

/** Fills in any list a cached older response does not carry, so readers can rely on the shape. */
function completePulse(raw: Pulse): Pulse {
  const ai = (raw.ai ?? {}) as Partial<Pulse["ai"]>;
  return {
    fetchedAt: typeof raw.fetchedAt === "string" ? raw.fetchedAt : new Date().toISOString(),
    releases: rows(raw.releases),
    changelog: rows(raw.changelog),
    hn: rows(raw.hn),
    ai: { repos: rows(ai.repos), stories: rows(ai.stories) },
    trending: rows(raw.trending),
    rising: rows(raw.rising),
    events: rows(raw.events),
    news: rows(raw.news),
  };
}

let pulse: Promise<Pulse> | null = null;

/** The pulse is refetched at most every two minutes, or at once when `force` is set (at most every 15 s). */
export function fetchPulse(force = false): Promise<Pulse> {
  const url = "/api/github/pulse";
  const age = Date.now() - pulseAt;
  if (!pulse || age > 120_000 || (force && age > 15_000)) {
    cache.delete(url);
    pulseAt = Date.now();
    const pending = cached<Pulse>(url).then(completePulse);
    pulse = pending;
    pending.catch(() => {
      if (pulse === pending) pulse = null;
    });
  }
  return pulse;
}
