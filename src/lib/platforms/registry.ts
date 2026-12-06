import type { PlatformId } from "./types";

export type PlatformInfo = {
  id: PlatformId;
  name: string;
  /** Two-letter monogram for the chip (we draw our own marks, no third-party logos). */
  mark: string;
  /** Series colour for breakdown bars and chips; chosen to read on every paper stock. */
  color: string;
  /** What one count means on this platform. */
  unit: string;
  placeholder: string;
  /** Strict handle rule. Anything that fails this never reaches an upstream URL. */
  pattern: RegExp;
  /** What the public source covers, shown under the heatmap. */
  coverage: string;
};

export const GITHUB_COLOR = "#6E7B8B";

export const PLATFORMS: PlatformInfo[] = [
  {
    id: "gitlab",
    name: "GitLab",
    mark: "GL",
    color: "#E2622B",
    unit: "contributions",
    placeholder: "gitlab-username",
    pattern: /^[a-zA-Z0-9_](?:[a-zA-Z0-9_-]|\.(?!\.)){0,62}$/,
    coverage: "GitLab only publishes the last 12 months.",
  },
  {
    id: "leetcode",
    name: "LeetCode",
    mark: "LC",
    color: "#D99A1C",
    unit: "submissions",
    placeholder: "leetcode-username",
    pattern: /^[a-zA-Z0-9_-]{1,40}$/,
    coverage: "Up to the 10 most recent active years.",
  },
  {
    id: "codeforces",
    name: "Codeforces",
    mark: "CF",
    color: "#3F7FD0",
    unit: "submissions",
    placeholder: "handle",
    pattern: /^[a-zA-Z0-9_.-]{3,24}$/,
    coverage: "Every public submission.",
  },
  {
    id: "atcoder",
    name: "AtCoder",
    mark: "AC",
    color: "#8E6BD8",
    unit: "submissions",
    placeholder: "user_id",
    pattern: /^[a-zA-Z0-9_]{3,16}$/,
    coverage: "Submissions from the last six calendar years, via AtCoder Problems.",
  },
  {
    id: "codechef",
    name: "CodeChef",
    mark: "CC",
    color: "#A0704C",
    unit: "submissions",
    placeholder: "username",
    pattern: /^[a-zA-Z0-9_](?:[a-zA-Z0-9_]|\.(?!\.)){2,29}$/,
    coverage: "Whatever CodeChef shows on the public profile heatmap.",
  },
  {
    id: "hackerrank",
    name: "HackerRank",
    mark: "HR",
    color: "#2FA36B",
    unit: "submissions",
    placeholder: "username",
    pattern: /^[a-zA-Z0-9_]{1,40}$/,
    coverage: "Every public submission day.",
  },
];

const BY_ID = new Map<string, PlatformInfo>(PLATFORMS.map((platform) => [platform.id, platform]));

export function platformInfo(id: string): PlatformInfo | null {
  return BY_ID.get(id) ?? null;
}

/** Trims whitespace, a leading "@" and a trailing slash from a pasted handle. */
export function normalizeHandle(value: string): string {
  return value.trim().replace(/^@+/, "").replace(/\/+$/, "");
}

export function isValidHandle(id: PlatformId, handle: string): boolean {
  const info = BY_ID.get(id);
  if (!info || !info.pattern.test(handle)) return false;
  // Dotted handles must not look like a file the upstream router would treat specially.
  return !/\.(json|atom|git|html|xml)$/i.test(handle);
}
