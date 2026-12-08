/**
 * Server-only: overlays a signed-in visitor's private contribution counts onto their public wrap.
 * These requests carry the visitor's own token, so they bypass the shared fetch cache entirely
 * (`cache: "no-store"`): nothing private is kept on the server between requests.
 * Only numbers are read. Repository names, code and commit contents are never requested.
 */
import type { ContributionYear, PrivateActivity, WrapPayload } from "@/lib/wrap/types";
import { GithubDataError, isRateLimited, mapLimit, rateLimitError, restHeaders } from "./http";
import { LEVELS, yearFromDays } from "./load";

const TIMEOUT_MS = 15_000;
const YEARS_PER_BATCH = 4;
/** Generic client name; never identify the deployment or its owner upstream. */
const USER_AGENT = "commit-almanac";

/** GitHub no longer accepts the visitor's token (expired, revoked, or for another account). */
export class PrivateAccessError extends Error {
  constructor() {
    super("GitHub rejected the sign-in.");
    this.name = "PrivateAccessError";
  }
}

async function viewerFetch(token: string, url: string, init: RequestInit = {}): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      headers: { ...restHeaders(token), "User-Agent": USER_AGENT, ...init.headers },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new GithubDataError(502, "GitHub request failed. Try again in a moment.");
  }
  if (response.status === 401) throw new PrivateAccessError();
  if (isRateLimited(response)) throw rateLimitError(response, true);
  if (!response.ok) throw new GithubDataError(502, `GitHub request failed (${response.status}).`);
  return response;
}

/** One aliased collection per year for the token's own account; `viewer` cannot name anyone else. */
export function viewerYearsQuery(years: number[]): string {
  const fields = years.map((year) => `y${year}: contributionsCollection(from: "${year}-01-01T00:00:00Z", to: "${year}-12-31T23:59:59Z") {
    restrictedContributionsCount
    contributionCalendar { totalContributions weeks { contributionDays { date contributionCount contributionLevel } } }
  }`).join("\n");
  return `query WrapViewerYears { viewer { login ${fields} } }`;
}

type ViewerCalendar = {
  restrictedContributionsCount: number;
  contributionCalendar: {
    totalContributions: number;
    weeks: { contributionDays: { date: string; contributionCount: number; contributionLevel: string }[] }[];
  };
};

type ViewerYears = { data?: { viewer?: ({ login: string } & Record<string, ViewerCalendar | string>) | null } };

function count(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? Math.round(value) : null;
}

async function loadViewerYears(token: string, login: string, years: number[]): Promise<{ year: ContributionYear; restricted: number }[]> {
  const batches: number[][] = [];
  for (let index = 0; index < years.length; index += YEARS_PER_BATCH) batches.push(years.slice(index, index + YEARS_PER_BATCH));

  const results = await mapLimit(batches, 3, async (batch) => {
    const response = await viewerFetch(token, "https://api.github.com/graphql", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query: viewerYearsQuery(batch) }),
    });
    const viewer = ((await response.json()) as ViewerYears).data?.viewer;
    if (!viewer) throw new GithubDataError(502, "GitHub returned no calendar for your account.");
    // A renamed or different account must not be merged into this wrap.
    if (viewer.login.toLowerCase() !== login.toLowerCase()) throw new PrivateAccessError();
    return batch.map((year) => {
      const entry = viewer[`y${year}`];
      if (!entry || typeof entry === "string") throw new GithubDataError(502, `GitHub returned no calendar for ${year}.`);
      const calendar = entry.contributionCalendar;
      const days = calendar.weeks.flatMap((week) => week.contributionDays).map((day) => ({
        date: day.date,
        count: day.contributionCount,
        level: LEVELS[day.contributionLevel] ?? 0,
      }));
      return { year: yearFromDays(year, days, calendar.totalContributions), restricted: count(entry.restrictedContributionsCount) ?? 0 };
    });
  });
  return results.flat();
}

/** `GET /user` reports private repository counts to `read:user` tokens; only the owned total is kept. */
async function loadPrivateRepoCount(token: string): Promise<number | null> {
  const response = await viewerFetch(token, "https://api.github.com/user");
  const body = (await response.json()) as { owned_private_repos?: unknown };
  return count(body.owned_private_repos);
}

/** Returns `payload` with every year re-read as its owner sees it, marked with `privateActivity`. */
export async function withPrivateActivity(payload: WrapPayload, token: string): Promise<WrapPayload> {
  const wanted = payload.years.map((year) => year.year);
  const [years, privateRepos] = await Promise.all([
    loadViewerYears(token, payload.user.login, wanted),
    // The repository count is a bonus: the calendar still loads when GitHub withholds it.
    loadPrivateRepoCount(token).catch((error: unknown) => {
      if (error instanceof PrivateAccessError) throw error;
      return null;
    }),
  ]);
  const privateActivity: PrivateActivity = {
    privateRepos,
    restrictedByYear: Object.fromEntries(years.map((entry) => [String(entry.year.year), entry.restricted])),
  };
  return {
    ...payload,
    years: years.map((entry) => entry.year).sort((a, b) => b.year - a.year),
    privateActivity,
  };
}
