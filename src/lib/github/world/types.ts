/** Response shapes of the /api/github/{repo,repo/dir,user,pulse} routes. Shared with the game client. */

export type TreeEntry = { name: string; type: "dir" | "file"; size: number | null };

export type RepoDetail = {
  fullName: string;
  description: string | null;
  stars: number;
  forks: number;
  openIssues: number;
  watchers: number;
  language: string | null;
  topics: string[];
  license: string | null;
  defaultBranch: string;
  pushedAt: string | null;
  createdAt: string | null;
  homepage: string | null;
  archived: boolean;
  /** Up to 30 branch names. */
  branches: string[];
  /** Repository root, directories first, up to 200 entries. */
  tree: TreeEntry[];
  /** Plain text (markdown/HTML stripped), at most 1500 characters. Untrusted: render as text only. */
  readme: { excerpt: string } | null;
  /** Shares sum to 1, up to 8 languages. */
  languages: { name: string; share: number }[];
  latestRelease: { tag: string; name: string | null; publishedAt: string | null } | null;
  /** Up to 5 newest open pull requests. */
  openPulls: { number: number; title: string; user: string; createdAt: string }[];
  /** Up to 8 top contributors. */
  contributors: { login: string; contributions: number }[];
};

export type RepoDir = { path: string; entries: TreeEntry[] };

export type RepoSummary = { fullName: string; stars: number; description: string | null; language: string | null };

export type UserDetail = {
  login: string;
  name: string | null;
  bio: string | null;
  followers: number;
  following: number;
  publicRepos: number;
  location: string | null;
  company: string | null;
  blog: string | null;
  twitter: string | null;
  type: "User" | "Organization";
  createdAt: string | null;
  /** Up to 6 most-starred repositories. */
  topRepos: RepoSummary[];
};

export type PulseEvent = { type: string; actor: string; repo: string; createdAt: string; summary: string };

export type PulseNews = { title: string; url: string; publishedAt: string | null };

export type Pulse = {
  fetchedAt: string;
  /** Up to 20 repositories created in the last 30 days, by stars. */
  trending: RepoSummary[];
  /** Up to 20 repositories pushed in the last 7 days, by stars. */
  rising: RepoSummary[];
  /** Up to 30 entries from the public events feed. */
  events: PulseEvent[];
  /** Up to 10 posts from the GitHub blog feed. */
  news: PulseNews[];
};

export type WorldErrorBody = { error: string };
