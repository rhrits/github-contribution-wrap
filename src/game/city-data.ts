import type { OssData, OssEntry } from "./types";

const DATA_URL = "/data/oss-city.json";

type RawData = {
  langs?: unknown;
  repos?: unknown;
  users?: unknown;
};

function isTuple(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function parse(raw: RawData): OssData | null {
  const langs = isTuple(raw.langs) ? raw.langs.map((lang) => (typeof lang === "string" ? lang : "")) : [];
  const repos: OssEntry[] = [];
  const accounts: OssEntry[] = [];
  if (isTuple(raw.repos)) {
    for (const row of raw.repos) {
      if (!isTuple(row) || typeof row[0] !== "string" || !row[0].includes("/")) continue;
      repos.push({
        kind: "repo",
        name: row[0],
        count: typeof row[1] === "number" ? row[1] : 0,
        lang: typeof row[2] === "number" ? (langs[row[2]] ?? "") : "",
        desc: typeof row[3] === "string" ? row[3] : "",
      });
    }
  }
  if (isTuple(raw.users)) {
    for (const row of raw.users) {
      if (!isTuple(row) || typeof row[0] !== "string" || !row[0]) continue;
      accounts.push({
        kind: row[2] === 1 ? "org" : "user",
        name: row[0],
        count: typeof row[1] === "number" ? row[1] : 0,
        lang: "",
        desc: "",
      });
    }
  }
  if (!repos.length && !accounts.length) return null;
  return { repos, accounts };
}

let cached: Promise<OssData | null> | null = null;

/** Fetches the dataset once per page. Resolves to null on any failure; the city then uses plain buildings. */
export function loadOssData(): Promise<OssData | null> {
  if (!cached) {
    cached = fetch(DATA_URL)
      .then((response) => (response.ok ? (response.json() as Promise<RawData>) : null))
      .then((raw) => (raw ? parse(raw) : null))
      .catch(() => null);
    // A failed load may be a flaky network; let the next run try again.
    cached.then((data) => {
      if (!data) cached = null;
    });
  }
  return cached;
}

/** GitHub names are `[A-Za-z0-9-_.]` with one slash for repositories; anything else never becomes a link. */
export function urlOf(entry: OssEntry): string | null {
  const ok = entry.kind === "repo" ? /^[\w.-]+\/[\w.-]+$/.test(entry.name) : /^[\w-]+$/.test(entry.name);
  return ok ? `https://github.com/${entry.name}` : null;
}

export function shortName(entry: OssEntry) {
  return entry.kind === "repo" ? entry.name.slice(entry.name.indexOf("/") + 1) : entry.name;
}

export function formatCount(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 10_000) return `${Math.round(value / 1000)}k`;
  if (value >= 1000) return `${(value / 1000).toFixed(1)}k`;
  return String(value);
}
