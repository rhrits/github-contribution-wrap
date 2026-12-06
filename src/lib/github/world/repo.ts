/** Loaders behind /api/github/repo and /api/github/repo/dir. */

import {
  WorldError,
  githubFetch,
  githubToken,
  isRateLimited,
  isRecord,
  list,
  num,
  rateLimitError,
  readJson,
  record,
  str,
  upstreamError,
} from "./client";
import { readmeExcerpt } from "./readme";
import type { RepoDetail, RepoDir, TreeEntry } from "./types";
import { encodeSegments, repoPath, type RepoRef } from "./validate";

export const REPO_REVALIDATE_SECONDS = 6 * 3600;
const MAX_TREE = 200;
const MAX_BRANCHES = 30;
const MAX_LANGUAGES = 8;
const MAX_PULLS = 5;
const MAX_CONTRIBUTORS = 8;
const REPO_NOT_FOUND = "That repository doesn't exist or is private.";
/** README names tried in the GraphQL query; anything else falls back to REST `/readme`. */
const README_NAMES = ["README.md", "readme.md", "Readme.md", "README", "README.rst", "README.txt", "README.markdown"];

export type LoadOptions = {
  /** Overrides `process.env.GITHUB_TOKEN`; pass null to force the anonymous path. */
  token?: string | null;
};

function sortEntries(entries: TreeEntry[]): TreeEntry[] {
  return entries
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name, "en", { sensitivity: "base" }) : a.type === "dir" ? -1 : 1))
    .slice(0, MAX_TREE);
}

function languageShares(pairs: { name: string; size: number }[]): RepoDetail["languages"] {
  const top = pairs.filter((pair) => pair.size > 0).sort((a, b) => b.size - a.size).slice(0, MAX_LANGUAGES);
  const total = top.reduce((sum, pair) => sum + pair.size, 0);
  if (total <= 0) return [];
  return top.map((pair) => ({ name: pair.name, share: pair.size / total }));
}

function licenseLabel(spdx: unknown, name: unknown): string | null {
  const id = str(spdx);
  if (id && id !== "NOASSERTION") return id;
  return str(name);
}

// --- Shared REST pieces (used by both paths) ---

async function fetchContributors(ref: RepoRef, token: string | null): Promise<RepoDetail["contributors"]> {
  try {
    const response = await githubFetch(`/repos/${repoPath(ref)}/contributors?per_page=${MAX_CONTRIBUTORS}`, {
      token,
      revalidate: REPO_REVALIDATE_SECONDS,
    });
    // 204 = empty repository, 403 = history too large to compute; neither is an error for the caller.
    if (response.status !== 200) return [];
    const out: RepoDetail["contributors"] = [];
    for (const item of list(await readJson(response))) {
      const login = str(record(item).login);
      if (login) out.push({ login, contributions: num(record(item).contributions) });
    }
    return out.slice(0, MAX_CONTRIBUTORS);
  } catch {
    return [];
  }
}

async function fetchReadmeRest(ref: RepoRef, token: string | null): Promise<RepoDetail["readme"]> {
  try {
    const response = await githubFetch(`/repos/${repoPath(ref)}/readme`, {
      token,
      revalidate: REPO_REVALIDATE_SECONDS,
      accept: "application/vnd.github.raw+json",
    });
    if (!response.ok) return null;
    const excerpt = readmeExcerpt(await response.text());
    return excerpt ? { excerpt } : null;
  } catch {
    return null;
  }
}

function contentEntries(payload: unknown): TreeEntry[] {
  const entries: TreeEntry[] = [];
  for (const item of list(payload)) {
    const row = record(item);
    const name = str(row.name);
    if (!name) continue;
    const isDir = row.type === "dir";
    entries.push({ name, type: isDir ? "dir" : "file", size: isDir || typeof row.size !== "number" ? null : row.size });
  }
  return sortEntries(entries);
}

/** Best-effort JSON GET: any failure yields null so optional sections degrade to empty. */
async function optionalJson(path: string, token: string | null): Promise<unknown> {
  try {
    const response = await githubFetch(path, { token, revalidate: REPO_REVALIDATE_SECONDS });
    if (!response.ok) return null;
    return await readJson(response);
  } catch {
    return null;
  }
}

// --- Anonymous / REST path ---

async function loadRepoRest(ref: RepoRef, token: string | null): Promise<RepoDetail> {
  const base = `/repos/${repoPath(ref)}`;
  const response = await githubFetch(base, { token, revalidate: REPO_REVALIDATE_SECONDS });
  if (!response.ok) throw upstreamError(response, REPO_NOT_FOUND);
  const repo = record(await readJson(response));
  const fullName = str(repo.full_name);
  if (!fullName) throw new WorldError(502, "GitHub sent an unreadable response. Try again in a moment.");
  const defaultBranch = str(repo.default_branch) ?? "main";

  // Anonymous callers share 60 requests an hour, so only the essentials are fetched without a token.
  const rich = token !== null;
  const [contents, readme, languages, contributors, branches, release, pulls] = await Promise.all([
    optionalJson(`${base}/contents`, token),
    fetchReadmeRest(ref, token),
    optionalJson(`${base}/languages`, token),
    fetchContributors(ref, token),
    rich ? optionalJson(`${base}/branches?per_page=${MAX_BRANCHES}`, token) : null,
    rich ? optionalJson(`${base}/releases/latest`, token) : null,
    rich ? optionalJson(`${base}/pulls?state=open&sort=created&direction=desc&per_page=${MAX_PULLS}`, token) : null,
  ]);

  const branchNames = list(branches).map((item) => str(record(item).name)).filter((name): name is string => name !== null);
  const releaseRow = isRecord(release) ? release : null;
  const releaseTag = releaseRow ? str(releaseRow.tag_name) : null;
  const openPulls: RepoDetail["openPulls"] = [];
  for (const item of list(pulls)) {
    const row = record(item);
    const title = str(row.title);
    const createdAt = str(row.created_at);
    if (typeof row.number !== "number" || !title || !createdAt) continue;
    openPulls.push({ number: row.number, title, user: str(record(row.user).login) ?? "ghost", createdAt });
  }

  return {
    fullName,
    description: str(repo.description),
    stars: num(repo.stargazers_count),
    forks: num(repo.forks_count),
    openIssues: num(repo.open_issues_count),
    watchers: num(repo.subscribers_count),
    language: str(repo.language),
    topics: list(repo.topics).filter((topic): topic is string => typeof topic === "string"),
    license: licenseLabel(record(repo.license).spdx_id, record(repo.license).name),
    defaultBranch,
    pushedAt: str(repo.pushed_at),
    createdAt: str(repo.created_at),
    homepage: str(repo.homepage),
    archived: repo.archived === true,
    branches: branchNames.length ? branchNames.slice(0, MAX_BRANCHES) : [defaultBranch],
    tree: contentEntries(contents),
    readme,
    languages: languageShares(
      Object.entries(record(languages)).map(([name, size]) => ({ name, size: num(size) })),
    ),
    latestRelease: releaseTag
      ? { tag: releaseTag, name: str(releaseRow?.name), publishedAt: str(releaseRow?.published_at) }
      : null,
    openPulls: openPulls.slice(0, MAX_PULLS),
    contributors,
  };
}

// --- Token / GraphQL path ---

const REPO_QUERY = `
query WorldRepo($owner: String!, $name: String!) {
  repository(owner: $owner, name: $name) {
    nameWithOwner
    description
    stargazerCount
    forkCount
    issues(states: OPEN) { totalCount }
    openPullCount: pullRequests(states: OPEN) { totalCount }
    watchers { totalCount }
    primaryLanguage { name }
    repositoryTopics(first: 20) { nodes { topic { name } } }
    licenseInfo { spdxId name }
    defaultBranchRef { name }
    pushedAt
    createdAt
    homepageUrl
    isArchived
    refs(refPrefix: "refs/heads/", first: ${MAX_BRANCHES}, orderBy: { field: TAG_COMMIT_DATE, direction: DESC }) { nodes { name } }
    root: object(expression: "HEAD:") { ... on Tree { entries { name type object { ... on Blob { byteSize } } } } }
    languages(first: ${MAX_LANGUAGES}, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name } } }
    latestRelease { tagName name publishedAt }
    pullRequests(states: OPEN, first: ${MAX_PULLS}, orderBy: { field: CREATED_AT, direction: DESC }) {
      nodes { number title createdAt author { login } }
    }
${README_NAMES.map((name, index) => `    readme${index}: object(expression: "HEAD:${name}") { ... on Blob { text isBinary } }`).join("\n")}
  }
}`;

/** Returns null when the token is rejected, so the caller can fall back to the anonymous path. */
async function loadRepoGraphql(ref: RepoRef, token: string): Promise<RepoDetail | null> {
  const response = await githubFetch("/graphql", {
    token,
    method: "POST",
    body: JSON.stringify({ query: REPO_QUERY, variables: { owner: ref.owner, name: ref.name } }),
  });
  if (response.status === 401) return null;
  if (isRateLimited(response)) throw rateLimitError(response);
  if (!response.ok) throw upstreamError(response, REPO_NOT_FOUND);

  const payload = record(await readJson(response));
  const errors = list(payload.errors).map(record);
  if (errors.some((error) => error.type === "RATE_LIMITED")) throw rateLimitError(response);
  const repo = record(payload.data).repository;
  if (!isRecord(repo)) {
    if (errors.some((error) => error.type === "NOT_FOUND")) throw new WorldError(404, REPO_NOT_FOUND);
    throw new WorldError(502, "GitHub didn't answer properly. Try again in a moment.");
  }
  const fullName = str(repo.nameWithOwner);
  if (!fullName) throw new WorldError(502, "GitHub sent an unreadable response. Try again in a moment.");

  const tree: TreeEntry[] = [];
  for (const item of list(record(repo.root).entries)) {
    const row = record(item);
    const name = str(row.name);
    if (!name) continue;
    const isDir = row.type === "tree";
    const size = record(row.object).byteSize;
    tree.push({ name, type: isDir ? "dir" : "file", size: !isDir && typeof size === "number" ? size : null });
  }

  let readmeText: string | null = null;
  for (let index = 0; index < README_NAMES.length && readmeText === null; index += 1) {
    const blob = record(repo[`readme${index}`]);
    if (blob.isBinary !== true && typeof blob.text === "string") readmeText = blob.text;
  }
  const hasOtherReadme = readmeText === null && tree.some((entry) => entry.type === "file" && /^readme(\.|$)/i.test(entry.name));
  const [contributors, restReadme] = await Promise.all([
    fetchContributors(ref, token),
    hasOtherReadme ? fetchReadmeRest(ref, token) : null,
  ]);
  const excerpt = readmeText === null ? "" : readmeExcerpt(readmeText);

  const openPulls: RepoDetail["openPulls"] = [];
  for (const item of list(record(repo.pullRequests).nodes)) {
    const row = record(item);
    const title = str(row.title);
    const createdAt = str(row.createdAt);
    if (typeof row.number !== "number" || !title || !createdAt) continue;
    openPulls.push({ number: row.number, title, user: str(record(row.author).login) ?? "ghost", createdAt });
  }

  const defaultBranch = str(record(repo.defaultBranchRef).name) ?? "main";
  const branches = list(record(repo.refs).nodes).map((item) => str(record(item).name)).filter((name): name is string => name !== null);
  // Most recently updated first, but the default branch always leads.
  const orderedBranches = [defaultBranch, ...branches.filter((name) => name !== defaultBranch)].slice(0, MAX_BRANCHES);
  const release = isRecord(repo.latestRelease) ? repo.latestRelease : null;
  const releaseTag = release ? str(release.tagName) : null;

  return {
    fullName,
    description: str(repo.description),
    stars: num(repo.stargazerCount),
    forks: num(repo.forkCount),
    // REST's open_issues_count includes pull requests; keep both paths consistent.
    openIssues: num(record(repo.issues).totalCount) + num(record(repo.openPullCount).totalCount),
    watchers: num(record(repo.watchers).totalCount),
    language: str(record(repo.primaryLanguage).name),
    topics: list(record(repo.repositoryTopics).nodes)
      .map((item) => str(record(record(item).topic).name))
      .filter((name): name is string => name !== null),
    license: licenseLabel(record(repo.licenseInfo).spdxId, record(repo.licenseInfo).name),
    defaultBranch,
    pushedAt: str(repo.pushedAt),
    createdAt: str(repo.createdAt),
    homepage: str(repo.homepageUrl),
    archived: repo.isArchived === true,
    branches: orderedBranches,
    tree: sortEntries(tree),
    readme: excerpt ? { excerpt } : restReadme,
    languages: languageShares(
      list(record(repo.languages).edges).map((edge) => ({
        name: str(record(record(edge).node).name) ?? "Other",
        size: num(record(edge).size),
      })),
    ),
    latestRelease: releaseTag ? { tag: releaseTag, name: str(release?.name), publishedAt: str(release?.publishedAt) } : null,
    openPulls: openPulls.slice(0, MAX_PULLS),
    contributors,
  };
}

export async function loadRepoDetail(ref: RepoRef, options: LoadOptions = {}): Promise<RepoDetail> {
  const token = options.token === undefined ? githubToken() : options.token;
  if (token) {
    const detail = await loadRepoGraphql(ref, token);
    if (detail) return detail;
  }
  return loadRepoRest(ref, null);
}

export async function loadRepoDir(ref: RepoRef, segments: readonly string[], options: LoadOptions = {}): Promise<RepoDir> {
  const token = options.token === undefined ? githubToken() : options.token;
  const suffix = segments.length ? `/${encodeSegments(segments)}` : "";
  const response = await githubFetch(`/repos/${repoPath(ref)}/contents${suffix}`, { token, revalidate: REPO_REVALIDATE_SECONDS });
  if (!response.ok) throw upstreamError(response, "That folder doesn't exist in this repository.");
  const payload = await readJson(response);
  // The contents API answers with an object for files, symlinks and submodules.
  if (!Array.isArray(payload)) throw new WorldError(404, "That path is a file, not a folder.");
  return { path: segments.join("/"), entries: contentEntries(payload) };
}
