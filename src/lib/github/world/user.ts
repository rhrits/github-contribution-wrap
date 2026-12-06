/** Loader behind /api/github/user. */

import { WorldError, githubFetch, githubToken, list, num, readJson, record, str, upstreamError } from "./client";
import type { RepoSummary, UserDetail } from "./types";

export const USER_REVALIDATE_SECONDS = 6 * 3600;
const MAX_TOP_REPOS = 6;

export function repoSummary(item: unknown): RepoSummary | null {
  const row = record(item);
  const fullName = str(row.full_name);
  if (!fullName) return null;
  return { fullName, stars: num(row.stargazers_count), description: str(row.description), language: str(row.language) };
}

/** Most-starred own repositories. Uses the search API, which has its own (separate) rate limit. */
async function fetchTopRepos(login: string, isOrg: boolean, token: string | null): Promise<RepoSummary[]> {
  try {
    const qualifier = `${isOrg ? "org" : "user"}:${login}`;
    const response = await githubFetch(
      `/search/repositories?q=${encodeURIComponent(qualifier)}&sort=stars&order=desc&per_page=${MAX_TOP_REPOS}`,
      { token, revalidate: USER_REVALIDATE_SECONDS },
    );
    if (!response.ok) return [];
    const out: RepoSummary[] = [];
    for (const item of list(record(await readJson(response)).items)) {
      const summary = repoSummary(item);
      if (summary) out.push(summary);
    }
    return out.slice(0, MAX_TOP_REPOS);
  } catch {
    return [];
  }
}

export async function loadUserDetail(login: string, options: { token?: string | null } = {}): Promise<UserDetail> {
  const token = options.token === undefined ? githubToken() : options.token;
  const response = await githubFetch(`/users/${encodeURIComponent(login)}`, { token, revalidate: USER_REVALIDATE_SECONDS });
  if (!response.ok) throw upstreamError(response, "That GitHub account doesn't exist.");
  const user = record(await readJson(response));
  const canonical = str(user.login);
  if (!canonical) throw new WorldError(502, "GitHub sent an unreadable response. Try again in a moment.");
  const type = user.type === "Organization" ? "Organization" : "User";

  return {
    login: canonical,
    name: str(user.name),
    bio: str(user.bio),
    followers: num(user.followers),
    following: num(user.following),
    publicRepos: num(user.public_repos),
    location: str(user.location),
    company: str(user.company),
    blog: str(user.blog),
    twitter: str(user.twitter_username),
    type,
    createdAt: str(user.created_at),
    topRepos: await fetchTopRepos(canonical, type === "Organization", token),
  };
}
