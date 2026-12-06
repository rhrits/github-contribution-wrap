export type PlatformId = "gitlab" | "leetcode" | "codeforces" | "atcoder" | "codechef" | "hackerrank";

/** One active day. Lists are sparse: days without activity are simply absent. */
export type DayCount = {
  /** YYYY-MM-DD, UTC calendar day. */
  date: string;
  count: number;
};

export type PlatformYear = {
  year: number;
  total: number;
  /** Active days only, oldest first. */
  days: DayCount[];
};

/** Body of `GET /api/platforms/[platform]?username=`. */
export type PlatformActivity = {
  platform: PlatformId;
  username: string;
  /** Newest year first; only years with activity. */
  years: PlatformYear[];
  /** Set when the source could not give the whole history. */
  partial: boolean;
  fetchedAt: string;
};

export type PlatformErrorBody = { error: string };
