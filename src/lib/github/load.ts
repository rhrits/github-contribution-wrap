/**
 * Server-only: builds the `WrapPayload` for a login.
 * With `GITHUB_TOKEN` it uses GraphQL (profile + repos + language bytes in one paged query, calendars in
 * batched per-year queries). Without one it scrapes the public calendar HTML (jogruber v4 as fallback) and
 * keeps REST usage to at most 10 calls per wrap, because the anonymous limit is 60/hour per egress IP.
 */
import type { ContributionDay, ContributionYear, GithubUserCard, PublicRepo, WrapPayload } from "@/lib/wrap/types";
import { completeYear, daysInYear, parseContributionHtml, parseJogruber } from "./calendar";
import {
  cachedFetch,
  GithubDataError,
  isRateLimited,
  mapLimit,
  nextLink,
  PAST_YEAR_REVALIDATE_SECONDS,
  PROFILE_REVALIDATE_SECONDS,
  rateLimitError,
  restHeaders,
  type LoadContext,
  type RequestKind,
} from "./http";
import { LanguageTally } from "./languages";
import { isValidUsername, normalizeUsername } from "./username";

export { GithubDataError } from "./http";

const MAX_REPOS = 100;
const REST_REPO_PAGES = 3;
const GRAPHQL_REPO_PAGES = 3;
const LANGUAGE_SAMPLE = 6;
const SCRAPE_CONCURRENCY = 6;
const YEARS_PER_GRAPHQL_BATCH = 4;
/** Oldest year GitHub accounts can have contributions for. */
const FIRST_GITHUB_YEAR = 2008;

export type LoadOptions = {
  /** Overrides `process.env.GITHUB_TOKEN`; pass null to force the anonymous path. */
  token?: string | null;
  /** Observes every upstream request (used by tests and logging). */
  onRequest?: (kind: RequestKind, url: string, status: number, ms: number) => void;
  now?: Date;
};

export async function loadWrapPayload(rawUsername: string, options: LoadOptions = {}): Promise<WrapPayload> {
  const login = normalizeUsername(rawUsername ?? "");
  if (!login) throw new GithubDataError(400, "Add a GitHub username.");
  if (!isValidUsername(login)) throw new GithubDataError(400, "That doesn't look like a GitHub username.");

  const envToken = typeof process !== "undefined" ? process.env.GITHUB_TOKEN?.trim() : undefined;
  const token = options.token === undefined ? envToken || null : options.token;
  const now = options.now ?? new Date();
  const ctx: LoadContext = { token, key: login.toLowerCase(), onRequest: options.onRequest };

  if (token) {
    try {
      return await loadWithGraphql(login, ctx, now);
    } catch (error) {
      if (error instanceof GithubDataError && (error.status === 404 || error.status === 400)) throw error;
      // A bad or exhausted token should not take the site down; the anonymous path still works.
    }
  }
  return loadAnonymously(login, { ...ctx, token: null }, now);
}

/* ------------------------------------------------------------------ shared */

function yearRevalidate(year: number, now: Date): number {
  return year >= now.getUTCFullYear() ? PROFILE_REVALIDATE_SECONDS : PAST_YEAR_REVALIDATE_SECONDS;
}

function yearRange(from: number, now: Date): number[] {
  const current = now.getUTCFullYear();
  const start = Math.min(current, Math.max(FIRST_GITHUB_YEAR, from));
  return Array.from({ length: current - start + 1 }, (_, index) => current - index);
}

function finishPayload(
  user: GithubUserCard,
  years: ContributionYear[],
  repos: PublicRepo[],
  tally: LanguageTally,
  now: Date,
): WrapPayload {
  const sortedRepos = [...repos].sort((a, b) => b.stars - a.stars || a.name.localeCompare(b.name));
  return {
    user,
    years: [...years].sort((a, b) => b.year - a.year),
    repos: sortedRepos.slice(0, MAX_REPOS),
    languages: tally.toShares(),
    totalStars: sortedRepos.reduce((sum, repo) => sum + repo.stars, 0),
    fetchedAt: now.toISOString(),
  };
}

export function yearFromDays(year: number, days: ContributionDay[], reported: number | null): ContributionYear {
  const complete = completeYear(year, days);
  const summed = complete.reduce((sum, day) => sum + day.count, 0);
  return { year, days: complete, total: reported !== null && reported >= summed ? reported : summed };
}

/* ----------------------------------------------------------------- GraphQL */

type GqlRepo = {
  name: string;
  description: string | null;
  url: string;
  stargazerCount: number;
  forkCount: number;
  createdAt: string;
  updatedAt: string;
  primaryLanguage: { name: string } | null;
  repositoryTopics: { nodes: { topic: { name: string } }[] };
  languages: { edges: { size: number; node: { name: string; color: string | null } }[] };
};

type GqlRepoPage = { pageInfo: { hasNextPage: boolean; endCursor: string | null }; nodes: GqlRepo[] };

const REPO_FIELDS = `
  pageInfo { hasNextPage endCursor }
  nodes {
    name description url stargazerCount forkCount createdAt updatedAt
    primaryLanguage { name }
    repositoryTopics(first: 6) { nodes { topic { name } } }
    languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
  }`;

const REPO_ARGS = `first: 100, after: $cursor, privacy: PUBLIC, ownerAffiliations: OWNER, isFork: false,
  orderBy: { field: STARGAZERS, direction: DESC }`;

export const PROFILE_QUERY = `query WrapProfile($login: String!, $cursor: String) {
  user(login: $login) {
    login name avatarUrl bio url createdAt location company websiteUrl
    followers { totalCount }
    following { totalCount }
    publicRepos: repositories(privacy: PUBLIC, ownerAffiliations: OWNER) { totalCount }
    contributionsCollection { contributionYears }
    repositories(${REPO_ARGS}) { ${REPO_FIELDS} }
  }
}`;

export const REPO_PAGE_QUERY = `query WrapRepos($login: String!, $cursor: String) {
  user(login: $login) { repositories(${REPO_ARGS}) { ${REPO_FIELDS} } }
}`;

/** One aliased `contributionsCollection` per year; GitHub caps each collection at a one-year span. */
export function yearsQuery(years: number[]): string {
  const fields = years.map((year) => `y${year}: contributionsCollection(from: "${year}-01-01T00:00:00Z", to: "${year}-12-31T23:59:59Z") {
    contributionCalendar { totalContributions weeks { contributionDays { date contributionCount contributionLevel } } }
  }`).join("\n");
  return `query WrapYears($login: String!) { user(login: $login) { ${fields} } }`;
}

export const LEVELS: Record<string, number> = {
  NONE: 0,
  FIRST_QUARTILE: 1,
  SECOND_QUARTILE: 2,
  THIRD_QUARTILE: 3,
  FOURTH_QUARTILE: 4,
};

type GqlError = { type?: string; message?: string };

async function graphql<T>(ctx: LoadContext, query: string, variables: Record<string, unknown>, revalidate: number): Promise<T> {
  const response = await cachedFetch(ctx, "graphql", "https://api.github.com/graphql", {
    method: "POST",
    headers: { ...restHeaders(ctx.token), "Content-Type": "application/json" },
    body: JSON.stringify({ query, variables }),
  }, { revalidate });
  if (isRateLimited(response)) throw rateLimitError(response, true);
  if (!response.ok) throw new GithubDataError(502, `GitHub GraphQL failed (${response.status}).`);
  const body = (await response.json()) as { data?: T; errors?: GqlError[] };
  const errors = body.errors ?? [];
  if (errors.some((error) => error.type === "RATE_LIMITED")) throw rateLimitError(response, true);
  if (errors.some((error) => error.type === "NOT_FOUND")) throw new GithubDataError(404, "GitHub user not found.");
  if (!body.data) throw new GithubDataError(502, errors[0]?.message ?? "GitHub GraphQL returned no data.");
  return body.data;
}

async function loadWithGraphql(login: string, ctx: LoadContext, now: Date): Promise<WrapPayload> {
  type Profile = {
    user: null | {
      login: string;
      name: string | null;
      avatarUrl: string;
      bio: string | null;
      url: string;
      createdAt: string;
      location: string | null;
      company: string | null;
      websiteUrl: string | null;
      followers: { totalCount: number };
      following: { totalCount: number };
      publicRepos: { totalCount: number };
      contributionsCollection: { contributionYears: number[] };
      repositories: GqlRepoPage;
    };
  };
  const profile = await graphql<Profile>(ctx, PROFILE_QUERY, { login, cursor: null }, PROFILE_REVALIDATE_SECONDS);
  const user = profile.user;
  if (!user) throw new GithubDataError(404, "GitHub user not found.");

  const repoNodes = [...user.repositories.nodes];
  let page = user.repositories;
  for (let index = 1; index < GRAPHQL_REPO_PAGES && page.pageInfo.hasNextPage; index += 1) {
    const next = await graphql<{ user: { repositories: GqlRepoPage } | null }>(
      ctx, REPO_PAGE_QUERY, { login: user.login, cursor: page.pageInfo.endCursor }, PROFILE_REVALIDATE_SECONDS,
    );
    if (!next.user) break;
    page = next.user.repositories;
    repoNodes.push(...page.nodes);
  }

  const createdYear = new Date(user.createdAt).getUTCFullYear();
  const earliest = Math.min(createdYear, ...user.contributionsCollection.contributionYears);
  const years = await loadGraphqlYears(user.login, yearRange(earliest, now), ctx, now);

  const tally = new LanguageTally();
  for (const repo of repoNodes) {
    for (const edge of repo.languages.edges) tally.add(edge.node.name, edge.size, edge.node.color);
  }
  const repos: PublicRepo[] = repoNodes.map((repo) => ({
    name: repo.name,
    description: repo.description,
    htmlUrl: repo.url,
    stars: repo.stargazerCount,
    forks: repo.forkCount,
    language: repo.primaryLanguage?.name ?? null,
    topics: repo.repositoryTopics.nodes.map((node) => node.topic.name),
    createdAt: repo.createdAt,
    updatedAt: repo.updatedAt,
  }));

  const card: GithubUserCard = {
    login: user.login,
    name: user.name || null,
    avatarUrl: user.avatarUrl,
    bio: user.bio || null,
    htmlUrl: user.url,
    createdAt: user.createdAt,
    followers: user.followers.totalCount,
    following: user.following.totalCount,
    publicRepos: user.publicRepos.totalCount,
    location: user.location || null,
    company: user.company || null,
    blog: user.websiteUrl || null,
  };
  return finishPayload(card, years, repos, tally, now);
}

async function loadGraphqlYears(login: string, years: number[], ctx: LoadContext, now: Date): Promise<ContributionYear[]> {
  type Calendar = {
    contributionCalendar: {
      totalContributions: number;
      weeks: { contributionDays: { date: string; contributionCount: number; contributionLevel: string }[] }[];
    };
  };
  // The current year changes hourly; past years are immutable, so they get their own long-lived batches.
  const current = now.getUTCFullYear();
  const batches: number[][] = years.includes(current) ? [[current]] : [];
  const past = years.filter((year) => year !== current);
  for (let index = 0; index < past.length; index += YEARS_PER_GRAPHQL_BATCH) {
    batches.push(past.slice(index, index + YEARS_PER_GRAPHQL_BATCH));
  }

  const results = await mapLimit(batches, 3, async (batch) => {
    const data = await graphql<{ user: Record<string, Calendar> | null }>(
      ctx, yearsQuery(batch), { login }, Math.min(...batch.map((year) => yearRevalidate(year, now))),
    );
    if (!data.user) throw new GithubDataError(404, "GitHub user not found.");
    return batch.map((year) => {
      const calendar = data.user?.[`y${year}`]?.contributionCalendar;
      if (!calendar) throw new GithubDataError(502, `GitHub returned no calendar for ${year}.`);
      const days = calendar.weeks.flatMap((week) => week.contributionDays).map((day) => ({
        date: day.date,
        count: day.contributionCount,
        level: LEVELS[day.contributionLevel] ?? 0,
      }));
      return yearFromDays(year, days, calendar.totalContributions);
    });
  });
  return results.flat();
}

/* --------------------------------------------------------------- anonymous */

type RestUser = {
  login: string;
  type: string;
  name: string | null;
  avatar_url: string;
  bio: string | null;
  html_url: string;
  created_at: string;
  followers: number;
  following: number;
  public_repos: number;
  location: string | null;
  company: string | null;
  blog: string | null;
};

type RestRepo = {
  name: string;
  full_name: string;
  fork: boolean;
  description: string | null;
  html_url: string;
  stargazers_count: number;
  forks_count: number;
  language: string | null;
  topics?: string[];
  size: number;
  created_at: string;
  updated_at: string;
  pushed_at: string | null;
};

type RestUserResult = { kind: "ok"; user: RestUser } | { kind: "limited"; response: Response } | { kind: "missing" };

async function fetchRestUser(login: string, ctx: LoadContext): Promise<RestUserResult> {
  const response = await cachedFetch(ctx, "rest", `https://api.github.com/users/${encodeURIComponent(login)}`, {
    headers: restHeaders(null),
  }, { revalidate: PROFILE_REVALIDATE_SECONDS });
  if (response.status === 404) return { kind: "missing" };
  if (isRateLimited(response)) return { kind: "limited", response };
  if (!response.ok) throw new GithubDataError(502, `GitHub profile request failed (${response.status}).`);
  return { kind: "ok", user: (await response.json()) as RestUser };
}

function cardFromRest(user: RestUser): GithubUserCard {
  return {
    login: user.login,
    name: user.name || null,
    avatarUrl: user.avatar_url,
    bio: user.bio || null,
    htmlUrl: user.html_url,
    createdAt: user.created_at,
    followers: user.followers,
    following: user.following,
    publicRepos: user.public_repos,
    location: user.location || null,
    company: user.company || null,
    blog: user.blog || null,
  };
}

/** Profile card when the REST quota is spent but the public calendar still loads. */
function minimalCard(login: string): GithubUserCard {
  return {
    login,
    name: null,
    avatarUrl: `https://avatars.githubusercontent.com/${login}`,
    bio: null,
    htmlUrl: `https://github.com/${login}`,
    createdAt: null,
    followers: 0,
    following: 0,
    publicRepos: 0,
    location: null,
    company: null,
    blog: null,
  };
}

async function loadAnonymously(login: string, ctx: LoadContext, now: Date): Promise<WrapPayload> {
  const restUser = await fetchRestUser(login, ctx);
  if (restUser.kind === "missing") throw new GithubDataError(404, "GitHub user not found.");
  if (restUser.kind === "ok" && restUser.user.type !== "User") {
    throw new GithubDataError(404, "That's an organization. Contribution calendars only exist for people.");
  }

  if (restUser.kind === "limited") {
    // Calendar pages are not covered by the REST quota, so the wrap can still be built without repos.
    const years = await loadCalendarYears(login, null, ctx, now).catch((error: unknown) => {
      if (error instanceof GithubDataError && error.status === 404) throw error;
      throw rateLimitError(restUser.response, false);
    });
    return finishPayload(minimalCard(login), years, [], new LanguageTally(), now);
  }

  const user = restUser.user;
  const createdYear = new Date(user.created_at).getUTCFullYear();
  const [years, repoData] = await Promise.all([
    loadCalendarYears(user.login, createdYear, ctx, now),
    loadRestRepos(user.login, ctx),
  ]);
  return finishPayload(cardFromRest(user), years, repoData.repos, repoData.tally, now);
}

type CalendarResult = { status: "ok"; year: ContributionYear } | { status: "failed"; code: number };

async function scrapeYear(login: string, year: number, ctx: LoadContext, now: Date): Promise<CalendarResult> {
  const url = `https://github.com/users/${encodeURIComponent(login)}/contributions?from=${year}-01-01&to=${year}-12-31`;
  let response: Response;
  try {
    response = await cachedFetch(ctx, "html", url, { headers: { Accept: "text/html" } }, { revalidate: yearRevalidate(year, now) });
  } catch {
    return { status: "failed", code: 0 };
  }
  if (!response.ok) return { status: "failed", code: response.status };
  const parsed = parseContributionHtml(await response.text());
  const inYear = parsed.days.filter((day) => day.date.startsWith(`${year}-`));
  // A shortened or unreadable calendar means the markup changed: let the fallback handle the year.
  if (inYear.length < daysInYear(year) - 7 || parsed.unreadCells > inYear.length / 10) {
    return { status: "failed", code: 200 };
  }
  return { status: "ok", year: yearFromDays(year, inYear, parsed.headingTotal) };
}

async function fetchJogruber(login: string, ctx: LoadContext): Promise<{ years: ContributionYear[] } | { code: number }> {
  try {
    const response = await cachedFetch(
      ctx, "jogruber", `https://github-contributions-api.jogruber.de/v4/${encodeURIComponent(login)}?y=all`,
      { headers: { Accept: "application/json" } }, { revalidate: PROFILE_REVALIDATE_SECONDS },
    );
    if (!response.ok) return { code: response.status };
    return { years: parseJogruber(await response.json()) };
  } catch {
    return { code: 0 };
  }
}

/**
 * Scrapes each year from `fromYear`; years that fail come from one jogruber call.
 * With `fromYear` null (profile unknown) the jogruber payload decides which years exist.
 */
async function loadCalendarYears(login: string, fromYear: number | null, ctx: LoadContext, now: Date): Promise<ContributionYear[]> {
  if (fromYear === null) {
    const fallback = await fetchJogruber(login, ctx);
    if ("years" in fallback && fallback.years.length) {
      const earliest = Math.min(...fallback.years.map((year) => year.year));
      const known = new Map(fallback.years.map((year) => [year.year, year]));
      return yearRange(earliest, now).map((year) => known.get(year) ?? yearFromDays(year, [], 0));
    }
    if ("code" in fallback && fallback.code === 404) throw new GithubDataError(404, "GitHub user not found.");
    fromYear = now.getUTCFullYear() - 4;
  }

  const wanted = yearRange(fromYear, now);
  const scraped = await mapLimit(wanted, SCRAPE_CONCURRENCY, (year) => scrapeYear(login, year, ctx, now));
  const years = new Map<number, ContributionYear>();
  const codes: number[] = [];
  scraped.forEach((result, index) => {
    if (result.status === "ok") years.set(wanted[index], result.year);
    else codes.push(result.code);
  });
  if (years.size === wanted.length) return [...years.values()];
  if (years.size === 0 && codes.every((code) => code === 404)) throw new GithubDataError(404, "GitHub user not found.");

  const fallback = await fetchJogruber(login, ctx);
  if ("years" in fallback) {
    const known = new Map(fallback.years.map((year) => [year.year, year]));
    // jogruber omits years with no activity, so a missing year there is a genuinely empty one.
    for (const year of wanted) if (!years.has(year)) years.set(year, known.get(year) ?? yearFromDays(year, [], 0));
    return [...years.values()];
  }
  if (codes.includes(429) || fallback.code === 429) throw rateLimitError(null, false);
  throw new GithubDataError(502, "GitHub's contribution calendar could not be read right now. Try again shortly.");
}

async function loadRestRepos(login: string, ctx: LoadContext): Promise<{ repos: PublicRepo[]; tally: LanguageTally }> {
  const all: RestRepo[] = [];
  let url: string | null = `https://api.github.com/users/${encodeURIComponent(login)}/repos?per_page=100&sort=pushed&type=owner`;
  for (let page = 0; url && page < REST_REPO_PAGES; page += 1) {
    const response = await cachedFetch(ctx, "rest", url, { headers: restHeaders(null) }, { revalidate: PROFILE_REVALIDATE_SECONDS });
    if (!response.ok) break;
    const batch = (await response.json()) as unknown;
    if (!Array.isArray(batch)) break;
    all.push(...(batch as RestRepo[]));
    url = nextLink(response);
  }

  const owned = all.filter((repo) => !repo.fork);
  const repos: PublicRepo[] = owned.map((repo) => ({
    name: repo.name,
    description: repo.description,
    htmlUrl: repo.html_url,
    stars: repo.stargazers_count,
    forks: repo.forks_count,
    language: repo.language,
    topics: repo.topics ?? [],
    createdAt: repo.created_at,
    updatedAt: repo.updated_at,
  }));

  const tally = new LanguageTally();
  const sample = owned
    .filter((repo) => repo.language && repo.size > 0)
    .sort((a, b) => (b.pushed_at ?? "").localeCompare(a.pushed_at ?? ""))
    .slice(0, LANGUAGE_SAMPLE);
  const sampled = await Promise.all(sample.map(async (repo) => {
    const response = await cachedFetch(ctx, "rest", `https://api.github.com/repos/${repo.full_name}/languages`, {
      headers: restHeaders(null),
    }, { revalidate: PROFILE_REVALIDATE_SECONDS }).catch(() => null);
    if (!response?.ok) return null;
    const bytes = (await response.json()) as Record<string, number>;
    return { repo, bytes };
  }));

  // Repo `size` (KB) includes history and assets; calibrate it against the repos measured in bytes.
  const ratios: number[] = [];
  const measured = new Set<string>();
  for (const entry of sampled) {
    if (!entry) continue;
    measured.add(entry.repo.full_name);
    let sum = 0;
    for (const [name, value] of Object.entries(entry.bytes)) {
      tally.add(name, value);
      sum += value;
    }
    if (sum > 0) ratios.push(sum / (entry.repo.size * 1024));
  }
  ratios.sort((a, b) => a - b);
  const ratio = ratios.length ? Math.min(1.5, Math.max(0.02, ratios[Math.floor(ratios.length / 2)])) : 0.25;
  for (const repo of owned) {
    if (measured.has(repo.full_name) || !repo.language || repo.size <= 0) continue;
    tally.add(repo.language, repo.size * 1024 * ratio);
  }
  return { repos, tally };
}
