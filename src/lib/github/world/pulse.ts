/**
 * Loader behind /api/github/pulse: trending, rising and AI repositories, public events, blog and changelog
 * news, releases and Hacker News. Every source is cached on its own and may fail without breaking the rest.
 */

import { USER_AGENT, WorldError, githubFetch, githubToken, isRateLimited, list, readJson, record, str } from "./client";
import { fetchAiStories, fetchChangelog, fetchFrontPage, fetchReleases } from "./feeds";
import { decodeEntities, truncate } from "./readme";
import type { Pulse, PulseEvent, PulseNews, RepoSummary } from "./types";
import { repoSummary } from "./user";

export const PULSE_REVALIDATE_SECONDS = 600;
const MAX_REPOS = 20;
const MAX_EVENTS = 30;
const MAX_NEWS = 10;
const BLOG_FEED_URL = "https://github.blog/feed/";
/**
 * github.blog currently answers with a redirect to blog.github.com, so that one host is accepted as well,
 * both as a redirect target and for article links. Nothing else is ever followed.
 */
const BLOG_HOSTS: ReadonlySet<string> = new Set(["github.blog", "blog.github.com"]);
const BLOG_TIMEOUT_MS = 8_000;
const DAY_MS = 86_400_000;

/** A sub-source that failed; `limited` records whether GitHub's rate limit was the cause. */
class SourceFailure extends Error {
  readonly limited: boolean;
  constructor(limited: boolean) {
    super("pulse source failed");
    this.limited = limited;
  }
}

function isoDay(msAgo: number, now: number): string {
  return new Date(now - msAgo).toISOString().slice(0, 10);
}

async function searchRepos(query: string, token: string | null): Promise<RepoSummary[]> {
  const response = await githubFetch(
    `/search/repositories?q=${encodeURIComponent(query)}&sort=stars&order=desc&per_page=${MAX_REPOS}`,
    { token, revalidate: PULSE_REVALIDATE_SECONDS },
  );
  if (!response.ok) throw new SourceFailure(isRateLimited(response));
  const out: RepoSummary[] = [];
  for (const item of list(record(await readJson(response)).items)) {
    const summary = repoSummary(item);
    if (summary) out.push(summary);
  }
  return out.slice(0, MAX_REPOS);
}

// --- Events ---

function isBot(login: string): boolean {
  return /\[bot\]$/i.test(login) || /(?:^|[-_])bot$/i.test(login) || /^(?:dependabot|renovate|github-actions)/i.test(login);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** The verb phrase for an event ("pushed 3 commits to"), or null for event types not worth showing. */
function eventPhrase(type: string, payload: Record<string, unknown>): string | null {
  const action = str(payload.action);
  switch (type) {
    case "PushEvent": {
      // Newer API versions omit the commit count from public push events.
      const count = typeof payload.size === "number" ? payload.size : list(payload.commits).length;
      return count > 0 ? `pushed ${plural(count, "commit")} to` : "pushed to";
    }
    case "WatchEvent":
      return "starred";
    case "ForkEvent":
      return "forked";
    case "PullRequestEvent": {
      const pull = record(payload.pull_request);
      const number = typeof payload.number === "number" ? payload.number : pull.number;
      const label = typeof number === "number" ? `PR #${number}` : "a pull request";
      if (action === "opened") return `opened ${label} in`;
      if (action === "reopened") return `reopened ${label} in`;
      if (action === "merged" || (action === "closed" && pull.merged === true)) return `merged ${label} in`;
      if (action === "closed") return `closed ${label} in`;
      return null;
    }
    case "PullRequestReviewEvent": {
      const number = record(payload.pull_request).number;
      return `reviewed ${typeof number === "number" ? `PR #${number}` : "a pull request"} in`;
    }
    case "IssuesEvent": {
      const number = record(payload.issue).number;
      const label = typeof number === "number" ? `issue #${number}` : "an issue";
      if (action === "opened" || action === "closed" || action === "reopened") return `${action} ${label} in`;
      return null;
    }
    case "IssueCommentEvent": {
      const number = record(payload.issue).number;
      return `commented on ${typeof number === "number" ? `#${number}` : "an issue"} in`;
    }
    case "ReleaseEvent": {
      const tag = str(record(payload.release).tag_name);
      return tag ? `released ${truncate(tag, 40)} of` : "published a release of";
    }
    case "CreateEvent": {
      const ref = str(payload.ref);
      if (payload.ref_type === "repository") return "created repository";
      if (payload.ref_type === "tag") return ref ? `tagged ${truncate(ref, 40)} in` : "created a tag in";
      if (payload.ref_type === "branch") return ref ? `created branch ${truncate(ref, 40)} in` : "created a branch in";
      return null;
    }
    case "DeleteEvent":
      return payload.ref_type === "tag" ? "deleted a tag in" : "deleted a branch in";
    case "PublicEvent":
      return "open-sourced";
    case "MemberEvent":
      return "added a collaborator to";
    case "GollumEvent":
      return "updated the wiki of";
    case "CommitCommentEvent":
      return "commented on a commit in";
    default:
      return null;
  }
}

/** How many of each type to keep, so pushes don't crowd out everything else. */
const TYPE_CAPS: Record<string, number> = { PushEvent: 8, CreateEvent: 5, DeleteEvent: 2, IssueCommentEvent: 4 };
const DEFAULT_TYPE_CAP = 6;

export function summariseEvents(payload: unknown): PulseEvent[] {
  const perType = new Map<string, number>();
  const seen = new Set<string>();
  const out: PulseEvent[] = [];
  const overflow: PulseEvent[] = [];
  for (const item of list(payload)) {
    const row = record(item);
    const type = str(row.type);
    const actor = str(record(row.actor).login);
    const repo = str(record(row.repo).name);
    const createdAt = str(row.created_at);
    if (!type || !actor || !repo || !createdAt || isBot(actor)) continue;
    const phrase = eventPhrase(type, record(row.payload));
    if (!phrase) continue;
    const summary = `${actor} ${phrase} ${repo}`;
    if (seen.has(summary)) continue;
    seen.add(summary);
    const event: PulseEvent = { type, actor, repo, createdAt, summary };
    const used = perType.get(type) ?? 0;
    if (used >= (TYPE_CAPS[type] ?? DEFAULT_TYPE_CAP)) {
      overflow.push(event);
      continue;
    }
    perType.set(type, used + 1);
    out.push(event);
  }
  // A quiet feed is mostly pushes; top up with the ones the caps held back.
  if (out.length < MAX_EVENTS) out.push(...overflow.slice(0, MAX_EVENTS - out.length));
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, MAX_EVENTS);
}

async function fetchEvents(token: string | null): Promise<PulseEvent[]> {
  const response = await githubFetch("/events?per_page=100", { token, revalidate: PULSE_REVALIDATE_SECONDS });
  if (!response.ok) throw new SourceFailure(isRateLimited(response));
  return summariseEvents(await readJson(response));
}

// --- Blog feed (RSS) ---

function tagText(block: string, tag: string): string | null {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  if (!match) return null;
  const cdata = match[1].match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  const raw = cdata ? cdata[1] : decodeEntities(match[1]);
  const text = raw.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
  return text || null;
}

/** Only links back to the blog itself are passed on to the client. */
function blogUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !BLOG_HOSTS.has(url.hostname)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function parseFeed(xml: string): PulseNews[] {
  const news: PulseNews[] = [];
  const items = xml.slice(0, 2_000_000).match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
  for (const item of items) {
    const title = tagText(item, "title");
    const url = blogUrl(tagText(item, "link"));
    if (!title || !url) continue;
    const stamp = Date.parse(tagText(item, "pubDate") ?? "");
    news.push({ title: truncate(title, 200), url, publishedAt: Number.isFinite(stamp) ? new Date(stamp).toISOString() : null });
    if (news.length >= MAX_NEWS) break;
  }
  return news;
}

async function fetchNews(): Promise<PulseNews[]> {
  const signal = AbortSignal.timeout(BLOG_TIMEOUT_MS);
  const request = (url: string): Promise<Response> => {
    const init: RequestInit = {
      headers: { Accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8", "User-Agent": USER_AGENT },
      // Redirects are handled by hand so the target host can be checked before anything is requested.
      redirect: "manual",
      signal,
      next: { revalidate: PULSE_REVALIDATE_SECONDS },
    };
    return fetch(url, init);
  };
  let response = await request(BLOG_FEED_URL);
  if (response.status >= 300 && response.status < 400) {
    const target = blogUrl(response.headers.get("location"));
    if (!target) throw new SourceFailure(false);
    response = await request(target);
  }
  if (!response.ok) throw new SourceFailure(false);
  return parseFeed(await response.text());
}

// --- AI beat ---

const AI_TOPICS = ["ai", "llm", "ai-agents"];

/** Young repositories tagged with an AI topic, most stars first. Rejects only when every search failed. */
async function fetchAiRepos(token: string | null, now: number): Promise<RepoSummary[]> {
  const since = isoDay(45 * DAY_MS, now);
  const settled = await Promise.allSettled(AI_TOPICS.map((topic) => searchRepos(`topic:${topic} created:>${since}`, token)));
  const failures = settled.filter((result) => result.status === "rejected");
  if (failures.length === settled.length) throw new SourceFailure(failures.some((result) => result.reason instanceof SourceFailure && result.reason.limited));
  const seen = new Set<string>();
  const out: RepoSummary[] = [];
  for (const result of settled) {
    if (result.status !== "fulfilled") continue;
    for (const repo of result.value) {
      const key = repo.fullName.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(repo);
    }
  }
  return out.sort((a, b) => b.stars - a.stars).slice(0, MAX_REPOS);
}

// --- Last good copy of each source ---

const STALE_MS = 6 * 3_600_000;
const lastGood = new Map<string, { at: number; rows: unknown[] }>();

/**
 * The rows a source just returned, or its last good rows (for up to six hours) when it failed or came back
 * empty, so one flaky upstream does not blank a tab. The copy lives in this server instance only.
 */
function settle<T>(key: string, result: PromiseSettledResult<T[]>, now: number): T[] {
  if (result.status === "fulfilled" && result.value.length) {
    lastGood.set(key, { at: now, rows: result.value });
    return result.value;
  }
  const kept = lastGood.get(key);
  return kept && now - kept.at < STALE_MS ? (kept.rows as T[]) : [];
}

export async function loadPulse(options: { token?: string | null; now?: number } = {}): Promise<Pulse> {
  const token = options.token === undefined ? githubToken() : options.token;
  const now = options.now ?? Date.now();
  const [trending, rising, events, news, releases, changelog, hn, aiRepos, aiStories] = await Promise.allSettled([
    searchRepos(`created:>${isoDay(30 * DAY_MS, now)}`, token),
    searchRepos(`pushed:>${isoDay(7 * DAY_MS, now)} stars:>5000 archived:false`, token),
    fetchEvents(token),
    fetchNews(),
    fetchReleases(),
    fetchChangelog(),
    fetchFrontPage(),
    fetchAiRepos(token, now),
    fetchAiStories(now),
  ]);
  const results = [trending, rising, events, news, releases, changelog, hn, aiRepos, aiStories];
  const pulse: Pulse = {
    fetchedAt: new Date(now).toISOString(),
    releases: settle("releases", releases, now),
    changelog: settle("changelog", changelog, now),
    hn: settle("hn", hn, now),
    ai: { repos: settle("aiRepos", aiRepos, now), stories: settle("aiStories", aiStories, now) },
    trending: settle("trending", trending, now),
    rising: settle("rising", rising, now),
    events: settle("events", events, now),
    news: settle("news", news, now),
  };
  const empty = [pulse.releases, pulse.changelog, pulse.hn, pulse.ai.repos, pulse.ai.stories, pulse.trending, pulse.rising, pulse.events, pulse.news].every((rows) => rows.length === 0);
  if (empty && results.every((result) => result.status === "rejected")) {
    const limited = results.some((result) => result.status === "rejected" && result.reason instanceof SourceFailure && result.reason.limited);
    throw limited
      ? new WorldError(429, "GitHub is rate limiting this site right now. Try again in a few minutes.")
      : new WorldError(502, "Could not reach GitHub. Try again in a moment.");
  }
  return pulse;
}
