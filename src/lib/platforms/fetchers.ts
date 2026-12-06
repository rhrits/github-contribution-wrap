/** Server only: imported by the route handler, never by client components. */
import { platformInfo } from "./registry";
import type { DayCount, PlatformActivity, PlatformId, PlatformYear } from "./types";

/** `status` is what our route answers with: 404 = no such public profile, 502 = the platform let us down. */
export class PlatformError extends Error {
  constructor(
    readonly status: 404 | 502,
    message: string,
  ) {
    super(message);
    this.name = "PlatformError";
  }
}

const USER_AGENT = "Mozilla/5.0 (compatible; wrap-almanac/1.0)";
const TIMEOUT_MS = 20_000;
const REVALIDATE_S = 3600;
const FIRST_YEAR = 2008;

type Tally = Map<string, number>;

function notFound(name: string): PlatformError {
  return new PlatformError(404, `No public ${name} profile with that handle.`);
}

function unavailable(name: string): PlatformError {
  return new PlatformError(502, `${name} didn't answer. Try again in a moment.`);
}

/** Upstream fetch with our generic UA, a timeout, 1 h data cache and redirects left unfollowed. */
async function request(name: string, url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, {
      ...init,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json, text/html;q=0.9", ...init.headers },
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      next: { revalidate: REVALIDATE_S },
    });
  } catch {
    throw unavailable(name);
  }
}

async function json(name: string, response: Response): Promise<unknown> {
  try {
    return (await response.json()) as unknown;
  } catch {
    throw unavailable(name);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function dayOfEpoch(seconds: number): string | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  return new Date(seconds * 1000).toISOString().slice(0, 10);
}

/** Accepts "2025-3-9" as well as "2025-03-09". */
function normalizeDate(value: string): string | null {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(value);
  if (!match) return null;
  const iso = `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  return Number.isNaN(Date.parse(`${iso}T00:00:00Z`)) ? null : iso;
}

function add(tally: Tally, date: string | null, count: number) {
  if (!date || !Number.isFinite(count) || count <= 0) return;
  tally.set(date, (tally.get(date) ?? 0) + Math.round(count));
}

function addDateMap(tally: Tally, map: Record<string, unknown>) {
  for (const [date, count] of Object.entries(map)) add(tally, normalizeDate(date), Number(count));
}

function toYears(tally: Tally): PlatformYear[] {
  const today = new Date().toISOString().slice(0, 10);
  const byYear = new Map<number, DayCount[]>();
  for (const [date, count] of tally) {
    const year = Number(date.slice(0, 4));
    if (year < FIRST_YEAR || date > today) continue;
    const list = byYear.get(year);
    if (list) list.push({ date, count });
    else byYear.set(year, [{ date, count }]);
  }
  return [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, days]) => {
      days.sort((a, b) => a.date.localeCompare(b.date));
      return { year, total: days.reduce((sum, day) => sum + day.count, 0), days };
    });
}

type Fetched = { tally: Tally; partial: boolean };

async function gitlab(user: string): Promise<Fetched> {
  const response = await request("GitLab", `https://gitlab.com/users/${encodeURIComponent(user)}/calendar.json`);
  // Unknown and private profiles both bounce to the sign-in page.
  if (response.status === 404 || (response.status >= 300 && response.status < 400)) {
    throw new PlatformError(404, "No public GitLab profile with that handle (or its activity is private).");
  }
  if (!response.ok) throw unavailable("GitLab");
  const body = await json("GitLab", response);
  if (!isRecord(body)) throw unavailable("GitLab");
  const tally: Tally = new Map();
  addDateMap(tally, body);
  return { tally, partial: true };
}

const LEETCODE_QUERY =
  "query($u:String!,$y:Int){matchedUser(username:$u){userCalendar(year:$y){activeYears submissionCalendar}}}";
const LEETCODE_MAX_YEARS = 10;

async function leetcodeYear(user: string, year: number): Promise<{ activeYears: number[]; calendar: Record<string, unknown> }> {
  const response = await request("LeetCode", "https://leetcode.com/graphql", {
    method: "POST",
    headers: { "Content-Type": "application/json", Referer: "https://leetcode.com/" },
    body: JSON.stringify({ query: LEETCODE_QUERY, variables: { u: user, y: year } }),
  });
  if (!response.ok) throw unavailable("LeetCode");
  const body = await json("LeetCode", response);
  const data = isRecord(body) && isRecord(body.data) ? body.data : null;
  if (!data) throw unavailable("LeetCode");
  if (data.matchedUser === null) throw notFound("LeetCode");
  const calendar = isRecord(data.matchedUser) && isRecord(data.matchedUser.userCalendar) ? data.matchedUser.userCalendar : null;
  if (!calendar || typeof calendar.submissionCalendar !== "string") throw unavailable("LeetCode");
  let parsed: unknown;
  try {
    parsed = JSON.parse(calendar.submissionCalendar);
  } catch {
    throw unavailable("LeetCode");
  }
  const activeYears = Array.isArray(calendar.activeYears)
    ? calendar.activeYears.filter((value): value is number => typeof value === "number" && Number.isInteger(value))
    : [];
  return { activeYears, calendar: isRecord(parsed) ? parsed : {} };
}

async function leetcode(user: string): Promise<Fetched> {
  const thisYear = new Date().getUTCFullYear();
  const first = await leetcodeYear(user, thisYear);
  const active = first.activeYears.filter((year) => year >= FIRST_YEAR && year < thisYear).sort((a, b) => b - a);
  const wanted = active.slice(0, LEETCODE_MAX_YEARS - 1);
  const rest = await Promise.all(wanted.map((year) => leetcodeYear(user, year)));
  const tally: Tally = new Map();
  for (const { calendar } of [first, ...rest]) {
    for (const [seconds, count] of Object.entries(calendar)) add(tally, dayOfEpoch(Number(seconds)), Number(count));
  }
  return { tally, partial: active.length > wanted.length };
}

async function codeforces(user: string): Promise<Fetched> {
  const response = await request("Codeforces", `https://codeforces.com/api/user.status?handle=${encodeURIComponent(user)}`);
  if (response.status === 400) {
    const body = await json("Codeforces", response);
    if (isRecord(body) && typeof body.comment === "string" && /not found/i.test(body.comment)) throw notFound("Codeforces");
    throw unavailable("Codeforces");
  }
  if (!response.ok) throw unavailable("Codeforces");
  const body = await json("Codeforces", response);
  if (!isRecord(body) || body.status !== "OK" || !Array.isArray(body.result)) throw unavailable("Codeforces");
  const tally: Tally = new Map();
  for (const item of body.result as unknown[]) {
    if (isRecord(item)) add(tally, dayOfEpoch(Number(item.creationTimeSeconds)), 1);
  }
  return { tally, partial: false };
}

const ATCODER_PAGE = 500;
const ATCODER_MAX_PAGES = 24;
const ATCODER_YEARS_BACK = 5;

async function atcoder(user: string): Promise<Fetched> {
  const startYear = new Date().getUTCFullYear() - ATCODER_YEARS_BACK;
  let from = Date.UTC(startYear, 0, 1) / 1000;
  const seen = new Set<number>();
  const tally: Tally = new Map();
  for (let page = 0; page < ATCODER_MAX_PAGES; page += 1) {
    const response = await request(
      "AtCoder",
      `https://kenkoooo.com/atcoder/atcoder-api/v3/user/submissions?user=${encodeURIComponent(user)}&from_second=${from}`,
    );
    if (!response.ok) throw unavailable("AtCoder");
    const body = await json("AtCoder", response);
    if (!Array.isArray(body)) throw unavailable("AtCoder");
    let last = from;
    for (const item of body as unknown[]) {
      if (!isRecord(item)) continue;
      const id = Number(item.id);
      const seconds = Number(item.epoch_second);
      if (!Number.isFinite(id) || !Number.isFinite(seconds) || seen.has(id)) continue;
      seen.add(id);
      add(tally, dayOfEpoch(seconds), 1);
      if (seconds > last) last = seconds;
    }
    // The next page restarts at the last second seen (ids de-duplicate the overlap).
    if (body.length < ATCODER_PAGE || last === from) break;
    from = last;
  }
  if (!seen.size) {
    // The submissions mirror answers [] for unknown users too, so ask AtCoder itself whether the user exists.
    const profile = await request("AtCoder", `https://atcoder.jp/users/${encodeURIComponent(user)}`, { method: "HEAD" });
    if (profile.status === 404) throw notFound("AtCoder");
  }
  // Older years are outside the window we ask for, so the history is never claimed to be complete.
  return { tally, partial: true };
}

async function codechef(user: string): Promise<Fetched> {
  const response = await request("CodeChef", `https://www.codechef.com/users/${encodeURIComponent(user)}`);
  // Unknown users are redirected to the home page.
  if (response.status === 404 || (response.status >= 300 && response.status < 400)) throw notFound("CodeChef");
  if (!response.ok) throw unavailable("CodeChef");
  let html: string;
  try {
    html = await response.text();
  } catch {
    throw unavailable("CodeChef");
  }
  const match = /var\s+userDailySubmissionsStats\s*=\s*(\[[^\]]*\])\s*;/.exec(html);
  if (!match) throw unavailable("CodeChef");
  let parsed: unknown;
  try {
    parsed = JSON.parse(match[1]);
  } catch {
    throw unavailable("CodeChef");
  }
  const tally: Tally = new Map();
  if (Array.isArray(parsed)) {
    for (const item of parsed as unknown[]) {
      if (isRecord(item) && typeof item.date === "string") add(tally, normalizeDate(item.date), Number(item.value));
    }
  }
  return { tally, partial: true };
}

async function hackerrank(user: string): Promise<Fetched> {
  const response = await request(
    "HackerRank",
    `https://www.hackerrank.com/rest/hackers/${encodeURIComponent(user)}/submission_histories`,
  );
  if (response.status === 404) throw notFound("HackerRank");
  if (!response.ok) throw unavailable("HackerRank");
  const body = await json("HackerRank", response);
  if (!isRecord(body)) throw unavailable("HackerRank");
  const tally: Tally = new Map();
  addDateMap(tally, body);
  return { tally, partial: false };
}

const FETCHERS: Record<PlatformId, (user: string) => Promise<Fetched>> = {
  gitlab,
  leetcode,
  codeforces,
  atcoder,
  codechef,
  hackerrank,
};

/** `username` must already have passed `isValidHandle` for the platform. */
export async function loadPlatformActivity(platform: PlatformId, username: string): Promise<PlatformActivity> {
  const info = platformInfo(platform);
  if (!info || !info.pattern.test(username)) throw new PlatformError(404, "Unknown platform or handle.");
  const { tally, partial } = await FETCHERS[platform](username);
  return { platform, username, years: toYears(tally), partial, fetchedAt: new Date().toISOString() };
}
