import type { DistrictSpec, OssData, OssEntry } from "./types";

export const LOTS_PER_BLOCK = 3;
export const BLOCKS_PER_DISTRICT = 8;
export const LOTS_PER_DISTRICT = LOTS_PER_BLOCK * BLOCKS_PER_DISTRICT;

const DATA_URL = "/data/oss-city.json";
const ANCHORS = 6;

type RawData = {
  langs?: unknown;
  repos?: unknown;
  users?: unknown;
};

const LANGUAGE_TINT: Record<string, string> = {
  Python: "#3572A5",
  TypeScript: "#3178C6",
  JavaScript: "#E8D44D",
  Go: "#00ADD8",
  Rust: "#DEA584",
  "C++": "#F34B7D",
  Java: "#B07219",
  C: "#8A8F98",
  "C#": "#178600",
  "Jupyter Notebook": "#DA5B0B",
  Shell: "#89E051",
  HTML: "#E34C26",
  Swift: "#F05138",
  Kotlin: "#A97BFF",
  Ruby: "#A01F2D",
  PHP: "#6E7BB8",
  Dart: "#00B4AB",
  Vue: "#41B883",
};

const DISTRICT_NAME: Record<string, string> = {
  Python: "Python Park",
  TypeScript: "TypeScript Terrace",
  JavaScript: "JavaScript Junction",
  Go: "Gopher Grove",
  Rust: "Rust Row",
  "C++": "C++ Quarter",
  Java: "Java Heights",
  C: "C Side",
  "C#": "Sharp Corner",
  "Jupyter Notebook": "Notebook Wharf",
  Shell: "Shell Harbour",
  HTML: "Markup Market",
  Swift: "Swift Strand",
  Kotlin: "Kotlin Court",
  Ruby: "Ruby Rise",
};

const FALLBACK_TINTS = ["#3572A5", "#E8D44D", "#00ADD8", "#FFD23F", "#DEA584", "#F34B7D", "#B07219", "#FF6FB5", "#8A8F98", "#DA5B0B", "#41B883", "#A97BFF"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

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

/** Fixed anchors (the biggest names) plus a window of the rest that moves with `edition`. */
function pick(pool: OssEntry[], edition: number): (OssEntry | null)[] {
  let chosen: OssEntry[];
  if (pool.length <= LOTS_PER_DISTRICT) {
    chosen = pool.slice();
  } else {
    const rest = pool.slice(ANCHORS);
    const window = LOTS_PER_DISTRICT - ANCHORS;
    const start = (edition * window) % rest.length;
    chosen = pool.slice(0, ANCHORS);
    for (let i = 0; i < window; i += 1) chosen.push(rest[(start + i) % rest.length]);
  }
  chosen.sort((a, b) => b.count - a.count);
  // Lot 0 of every block is the large plot: hand those to the biggest entries.
  const slots: (OssEntry | null)[] = Array.from({ length: LOTS_PER_DISTRICT }, () => null);
  const big = chosen.slice(0, BLOCKS_PER_DISTRICT);
  const small = chosen.slice(BLOCKS_PER_DISTRICT);
  big.forEach((entry, i) => {
    slots[((i * 3) % BLOCKS_PER_DISTRICT) * LOTS_PER_BLOCK] = entry;
  });
  let cursor = 0;
  for (let i = 0; i < LOTS_PER_DISTRICT && cursor < small.length; i += 1) {
    if (i % LOTS_PER_BLOCK === 0) continue;
    slots[i] = small[cursor];
    cursor += 1;
  }
  return slots;
}

/**
 * Twelve districts, one per month. Nine follow the dataset's most common languages; the others
 * hold organisations ("offices"), people and every remaining language.
 */
export function buildDistricts(data: OssData | null, edition: number): DistrictSpec[] {
  if (!data) {
    return MONTHS.map((month, index) => ({
      title: `${month} Quarter`,
      tint: FALLBACK_TINTS[index],
      entries: Array.from({ length: LOTS_PER_DISTRICT }, () => null),
    }));
  }
  const byLang = new Map<string, OssEntry[]>();
  for (const repo of data.repos) {
    const list = byLang.get(repo.lang);
    if (list) list.push(repo);
    else byLang.set(repo.lang, [repo]);
  }
  const top = [...byLang.entries()]
    .filter(([lang, list]) => lang !== "" && list.length >= 12)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, 9)
    .map(([lang]) => lang);
  const topSet = new Set(top);
  const others = data.repos.filter((repo) => !topSet.has(repo.lang));
  const orgs = data.accounts.filter((account) => account.kind === "org");
  const users = data.accounts.filter((account) => account.kind === "user");
  const byCount = (list: OssEntry[]) => list.slice().sort((a, b) => b.count - a.count);

  const language = (index: number, fallback: number): DistrictSpec => {
    const lang = top[index];
    if (!lang) return { title: `${MONTHS[fallback]} Quarter`, tint: FALLBACK_TINTS[fallback], entries: pick(byCount(others), edition + fallback) };
    return {
      title: DISTRICT_NAME[lang] ?? `${lang} Quarter`,
      tint: LANGUAGE_TINT[lang] ?? FALLBACK_TINTS[fallback],
      entries: pick(byCount(byLang.get(lang) ?? []), edition),
    };
  };

  return [
    language(0, 0),
    language(1, 1),
    language(2, 2),
    { title: "Org Offices", tint: "#FFD23F", entries: pick(byCount(orgs), edition) },
    language(3, 4),
    language(4, 5),
    language(5, 6),
    { title: "Maintainers' Mile", tint: "#FF6FB5", entries: pick(byCount(users), edition) },
    language(6, 8),
    language(7, 9),
    language(8, 10),
    { title: "Polyglot Plaza", tint: "#41B883", entries: pick(byCount(others), edition) },
  ];
}

/** Case-insensitive search over every entry in the dataset, best matches first. */
export function searchDirectory(data: OssData, query: string, limit: number): OssEntry[] {
  const needle = query.trim().toLowerCase();
  const all = [...data.repos, ...data.accounts];
  if (!needle) return all.sort((a, b) => b.count - a.count).slice(0, limit);
  const scored: { entry: OssEntry; rank: number }[] = [];
  for (const entry of all) {
    const name = entry.name.toLowerCase();
    const at = name.indexOf(needle);
    let rank = -1;
    if (at === 0 || name.slice(name.indexOf("/") + 1).startsWith(needle)) rank = 0;
    else if (at > 0) rank = 1;
    else if (entry.lang.toLowerCase() === needle) rank = 2;
    else if (entry.desc.toLowerCase().includes(needle)) rank = 3;
    if (rank >= 0) scored.push({ entry, rank });
  }
  scored.sort((a, b) => a.rank - b.rank || b.entry.count - a.entry.count);
  return scored.slice(0, limit).map((item) => item.entry);
}
