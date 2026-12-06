import { loadOssData } from "./city-data";
import type { OssEntry } from "./types";

/**
 * The world's dataset: a manifest of shards (repositories by star tier, people by country) that are
 * fetched lazily, one JSON file per region. Falls back to the single legacy file, then to an empty city.
 */

export type RegionSource = {
  /** Shard id: "r00", a country code, or a fallback id. */
  id: string;
  kind: "repos" | "users";
  title: string;
  /** Short line under the title on the map. */
  note: string;
  tint: string;
  count: number;
  /** Island this region sits on. */
  group: string;
  /** Shard URL; null when the rows are already in memory. */
  file: string | null;
};

export type GroupSpec = { id: string; name: string; row: number };

export type SearchHit = { entry: OssEntry; regionId: string; index: number };

export type ShardStatus = "idle" | "loading" | "ready" | "failed";

const BASE = "/data/world/";
const MANIFEST_TIMEOUT_MS = 5000;
const KEEP_SHARDS = 10;

const CONTINENTS: Record<string, string> = {
  NA: "US CA MX GT CU HT DO HN NI SV CR PA JM TT BS BB BZ PR GL BM KY AG DM GD KN LC VC AW CW VI VG TC MQ GP SX AI MS BQ BL MF PM",
  SA: "BR AR CO CL PE VE EC BO PY UY GY SR GF FK",
  EU: "GB DE FR NL ES IT SE CH PL NO DK FI IE PT AT BE CZ UA RU RO GR HU BG RS HR SK SI LT LV EE BY IS LU MT CY MD BA AL MK ME XK LI MC AD SM VA FO GI IM JE GG AX SJ",
  AF: "NG ZA EG KE MA GH TN ET DZ UG TZ CM SN RW CI ZW ZM AO MZ SD LY MG ML BF NE TD SO CD CG GA BJ TG SL LR GN GM MW BW NA LS SZ MU SC CV DJ ER BI SS CF GQ GW ST KM MR EH RE YT SH",
  AS: "IN CN JP KR SG ID TR IL PK BD VN TH MY PH HK TW IR AE SA LK NP KZ UZ GE AM AZ IQ JO LB KW QA BH OM YE SY AF MM KH LA MN BT MV BN KG TJ TM KP PS MO TL",
  OC: "AU NZ FJ PG NC PF SB VU WS TO GU FM KI MH PW NR TV CK NU AS MP",
};

const CONTINENT_OF = new Map<string, string>();
for (const [continent, codes] of Object.entries(CONTINENTS)) for (const code of codes.split(" ")) CONTINENT_OF.set(code, continent);

const CONTINENT_GROUPS: GroupSpec[] = [
  { id: "NA", name: "North America", row: 0 },
  { id: "EU", name: "Europe", row: 0 },
  { id: "AS", name: "Asia", row: 0 },
  { id: "SA", name: "South America", row: 2 },
  { id: "AF", name: "Africa", row: 2 },
  { id: "OC", name: "Oceania", row: 2 },
  { id: "ZZ", name: "International Waters", row: 3 },
];

const CONTINENT_TINT: Record<string, string> = { NA: "#3b7de0", EU: "#b06ad8", AS: "#ff5b23", SA: "#2f9e6b", AF: "#ffb02e", OC: "#17b8a6", ZZ: "#8a8f98" };

const TIER_NAMES = ["Star Summit", "Galaxy Heights", "Nova Quarter", "Comet Row", "Meteor Mile", "Orbit Park", "Nebula Yard", "Lunar Lanes", "Satellite Row", "Stardust Flats"];
const TIER_TINTS = ["#ffd23f", "#ff8a3d", "#ff6fb5", "#b06ad8", "#3b7de0", "#17b8a6", "#2f9e6b", "#8fb339", "#d9a441", "#c7765a"];
const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];

export const LANGUAGE_TINT: Record<string, string> = {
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
  CSS: "#663399",
  Lua: "#000080",
  Zig: "#EC915C",
  Scala: "#C22D40",
  Elixir: "#6E4A7E",
  Haskell: "#5E5086",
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
};

function compact(value: number) {
  if (value >= 1_000_000) return `${(value / 1_000_000).toFixed(1)}M`;
  if (value >= 1000) return `${Math.round(value / 1000)}k`;
  return String(value);
}

function num(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

function str(value: unknown) {
  return typeof value === "string" ? value : "";
}

function parseRows(kind: RegionSource["kind"], raw: unknown): OssEntry[] {
  const rows = raw && typeof raw === "object" ? (raw as { rows?: unknown }).rows : null;
  if (!Array.isArray(rows)) return [];
  const out: OssEntry[] = [];
  for (const row of rows) {
    if (!Array.isArray(row) || typeof row[0] !== "string" || !row[0]) continue;
    if (kind === "repos") {
      if (!row[0].includes("/")) continue;
      out.push({ kind: "repo", name: row[0], count: num(row[1]), lang: str(row[2]), desc: str(row[3]) });
    } else {
      out.push({ kind: row[2] === 1 ? "org" : "user", name: row[0], count: num(row[1]), lang: "", desc: str(row[3]) });
    }
  }
  return out;
}

type Manifest = { sources: RegionSource[]; groups: GroupSpec[] };

function parseManifest(raw: unknown): Manifest | null {
  if (!raw || typeof raw !== "object") return null;
  const m = raw as { repos?: { shards?: unknown }; users?: { shards?: unknown }; countries?: unknown };
  const sources: RegionSource[] = [];
  const groups: GroupSpec[] = [];
  const safeFile = (file: unknown) => (typeof file === "string" && /^[\w.-]+\.json$/.test(file) ? BASE + file : null);

  const repoShards = Array.isArray(m.repos?.shards) ? m.repos.shards : [];
  let tier = 0;
  for (const item of repoShards) {
    if (!item || typeof item !== "object") continue;
    const shard = item as { id?: unknown; file?: unknown; count?: unknown; minStars?: unknown; maxStars?: unknown };
    const file = safeFile(shard.file);
    const count = Math.floor(num(shard.count));
    if (typeof shard.id !== "string" || !file || count <= 0) continue;
    const isle = Math.floor(tier / 4);
    const group = `OS${isle}`;
    if (!groups.some((g) => g.id === group)) groups.push({ id: group, name: `Open Source Isle ${ROMAN[isle] ?? isle + 1}`, row: isle < 3 ? 1 : 4 });
    sources.push({
      id: shard.id,
      kind: "repos",
      title: TIER_NAMES[tier] ?? `Tier ${tier + 1} Blocks`,
      note: `★ ${compact(num(shard.minStars))} to ${compact(num(shard.maxStars))}`,
      tint: TIER_TINTS[tier % TIER_TINTS.length],
      count,
      group,
      file,
    });
    tier += 1;
  }

  const names = new Map<string, string>();
  if (Array.isArray(m.countries)) {
    for (const item of m.countries) {
      if (!item || typeof item !== "object") continue;
      const country = item as { code?: unknown; name?: unknown };
      if (typeof country.code === "string" && typeof country.name === "string") names.set(country.code, country.name);
    }
  }
  const userShards = Array.isArray(m.users?.shards) ? m.users.shards : [];
  for (const item of userShards) {
    if (!item || typeof item !== "object") continue;
    const shard = item as { id?: unknown; file?: unknown; count?: unknown };
    const file = safeFile(shard.file);
    const count = Math.floor(num(shard.count));
    if (typeof shard.id !== "string" || !file || count <= 0) continue;
    const code = shard.id.toUpperCase();
    const continent = code === "ZZ" ? "ZZ" : (CONTINENT_OF.get(code) ?? "ZZ");
    const spec = CONTINENT_GROUPS.find((g) => g.id === continent) ?? CONTINENT_GROUPS[CONTINENT_GROUPS.length - 1];
    if (!groups.some((g) => g.id === spec.id)) groups.push(spec);
    sources.push({
      id: shard.id,
      kind: "users",
      title: code === "ZZ" ? "International" : (names.get(code) ?? code),
      note: `${count.toLocaleString("en-US")} people`,
      tint: CONTINENT_TINT[continent],
      count,
      group: spec.id,
      file,
    });
  }
  return sources.length ? { sources, groups } : null;
}

async function fetchManifest(): Promise<Manifest | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), MANIFEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${BASE}manifest.json`, { signal: controller.signal });
    if (!response.ok) return null;
    return parseManifest((await response.json()) as unknown);
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

const QUARTERS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const FALLBACK_TINTS = ["#3572A5", "#E8D44D", "#00ADD8", "#FFD23F", "#DEA584", "#F34B7D", "#B07219", "#FF6FB5", "#8A8F98", "#DA5B0B", "#41B883", "#A97BFF"];

function rank(entry: OssEntry, needle: string) {
  const name = entry.name.toLowerCase();
  const at = name.indexOf(needle);
  if (at === 0 || name.slice(name.indexOf("/") + 1).startsWith(needle)) return name.length === needle.length || name.endsWith(`/${needle}`) ? 0 : 1;
  if (at > 0) return 2;
  if (entry.lang && entry.lang.toLowerCase() === needle) return 3;
  if (entry.desc && entry.desc.toLowerCase().includes(needle)) return 4;
  return -1;
}

export class WorldData {
  readonly sources: RegionSource[];
  readonly groups: GroupSpec[];
  /** "world": sharded dataset. "legacy": the single fallback file. "empty": nothing loaded, plain buildings. */
  readonly mode: "world" | "legacy" | "empty";
  readonly totalRepos: number;
  readonly totalAccounts: number;

  private readonly byId = new Map<string, RegionSource>();
  private readonly rows = new Map<string, OssEntry[]>();
  private readonly pending = new Map<string, Promise<OssEntry[] | null>>();
  private readonly failed = new Set<string>();
  /** Least recently used first. */
  private readonly order: string[] = [];

  private constructor(mode: WorldData["mode"], sources: RegionSource[], groups: GroupSpec[], inline: Map<string, OssEntry[]>) {
    this.mode = mode;
    this.sources = sources;
    this.groups = groups;
    for (const source of sources) this.byId.set(source.id, source);
    for (const [id, list] of inline) this.rows.set(id, list);
    this.totalRepos = sources.filter((s) => s.kind === "repos").reduce((sum, s) => sum + s.count, 0);
    this.totalAccounts = sources.filter((s) => s.kind === "users").reduce((sum, s) => sum + s.count, 0);
  }

  static async load(): Promise<WorldData> {
    const manifest = await fetchManifest();
    if (manifest) return new WorldData("world", manifest.sources, manifest.groups, new Map());

    const legacy = await Promise.race([loadOssData(), new Promise<null>((resolve) => window.setTimeout(() => resolve(null), MANIFEST_TIMEOUT_MS))]);
    const inline = new Map<string, OssEntry[]>();
    const sources: RegionSource[] = [];
    if (!legacy) {
      QUARTERS.forEach((month, i) => {
        sources.push({ id: `q${i}`, kind: "repos", title: `${month} Quarter`, note: "Unlisted", tint: FALLBACK_TINTS[i], count: 0, group: "CI", file: null });
        inline.set(`q${i}`, []);
      });
      return new WorldData("empty", sources, [{ id: "CI", name: "Commit Isle", row: 0 }], inline);
    }
    const byLang = new Map<string, OssEntry[]>();
    for (const repo of legacy.repos) {
      const list = byLang.get(repo.lang);
      if (list) list.push(repo);
      else byLang.set(repo.lang, [repo]);
    }
    const top = [...byLang.entries()]
      .filter(([lang, list]) => lang !== "" && list.length >= 12)
      .sort((a, b) => b[1].length - a[1].length)
      .slice(0, 9);
    const topSet = new Set(top.map(([lang]) => lang));
    const add = (id: string, kind: RegionSource["kind"], title: string, tint: string, group: string, list: OssEntry[]) => {
      if (!list.length) return;
      list.sort((a, b) => b.count - a.count);
      sources.push({ id, kind, title, note: kind === "repos" ? "Ranked by stars" : "Ranked by followers", tint, count: list.length, group, file: null });
      inline.set(id, list);
    };
    top.forEach(([lang, list], i) => add(`lang${i}`, "repos", DISTRICT_NAME[lang] ?? `${lang} Quarter`, LANGUAGE_TINT[lang] ?? FALLBACK_TINTS[i], "CI", list));
    add("polyglot", "repos", "Polyglot Plaza", "#41B883", "CI", legacy.repos.filter((repo) => !topSet.has(repo.lang)));
    add("orgs", "users", "Org Offices", "#FFD23F", "PI", legacy.accounts.filter((account) => account.kind === "org"));
    add("people", "users", "Maintainers' Mile", "#FF6FB5", "PI", legacy.accounts.filter((account) => account.kind === "user"));
    return new WorldData("legacy", sources, [
      { id: "CI", name: "Commit Isle", row: 0 },
      { id: "PI", name: "People's Isle", row: 0 },
    ], inline);
  }

  source(id: string) {
    return this.byId.get(id) ?? null;
  }

  status(id: string): ShardStatus {
    if (this.rows.has(id)) return "ready";
    if (this.pending.has(id)) return "loading";
    return this.failed.has(id) ? "failed" : "idle";
  }

  /** Rows when the shard is in memory. */
  peek(id: string): OssEntry[] | null {
    return this.rows.get(id) ?? null;
  }

  get loadedCount() {
    return this.rows.size;
  }

  private touch(id: string) {
    const at = this.order.indexOf(id);
    if (at >= 0) this.order.splice(at, 1);
    this.order.push(id);
  }

  /** Resolves to the shard's rows, or null when it could not be loaded. Never rejects. */
  ensure(id: string, retry = false): Promise<OssEntry[] | null> {
    const have = this.rows.get(id);
    if (have) {
      this.touch(id);
      return Promise.resolve(have);
    }
    const running = this.pending.get(id);
    if (running) return running;
    const source = this.byId.get(id);
    if (!source || !source.file || (this.failed.has(id) && !retry)) return Promise.resolve(null);
    const file = source.file;
    const job = fetch(file)
      .then((response) => (response.ok ? (response.json() as Promise<unknown>) : null))
      .then((raw) => (raw ? parseRows(source.kind, raw) : null))
      .catch(() => null)
      .then((list) => {
        this.pending.delete(id);
        if (!list || !list.length) {
          this.failed.add(id);
          return null;
        }
        this.failed.delete(id);
        this.rows.set(id, list);
        this.touch(id);
        return list;
      });
    this.pending.set(id, job);
    return job;
  }

  /** Drops the least recently used file-backed shards, never one named in `keep`. */
  evict(keep: Set<string>, limit = KEEP_SHARDS) {
    let at = 0;
    while (this.order.length > limit && at < this.order.length) {
      const id = this.order[at];
      if (keep.has(id) || !this.byId.get(id)?.file) {
        at += 1;
        continue;
      }
      this.order.splice(at, 1);
      this.rows.delete(id);
    }
  }

  /** Where a place lives, searching only what is in memory. */
  locate(kind: OssEntry["kind"], name: string): SearchHit | null {
    const needle = name.toLowerCase();
    const wantRepo = kind === "repo";
    for (const [regionId, list] of this.rows) {
      if ((this.byId.get(regionId)?.kind === "repos") !== wantRepo) continue;
      const index = list.findIndex((entry) => entry.name.toLowerCase() === needle);
      if (index >= 0) return { entry: list[index], regionId, index };
    }
    return null;
  }

  private scan(regionId: string, list: OssEntry[], needle: string, into: { hit: SearchHit; rank: number }[]) {
    for (let index = 0; index < list.length; index += 1) {
      const r = needle ? rank(list[index], needle) : 5;
      if (r >= 0) into.push({ hit: { entry: list[index], regionId, index }, rank: r });
    }
  }

  private best(found: { hit: SearchHit; rank: number }[], limit: number) {
    found.sort((a, b) => a.rank - b.rank || b.hit.entry.count - a.hit.entry.count);
    if (found.length > limit * 4) found.length = limit * 4;
    return found.slice(0, limit).map((item) => item.hit);
  }

  /** Best matches among the shards already in memory. An empty query lists the biggest names. */
  searchLoaded(query: string, limit: number): SearchHit[] {
    const needle = query.trim().toLowerCase();
    const found: { hit: SearchHit; rank: number }[] = [];
    for (const [regionId, list] of this.rows) this.scan(regionId, needle ? list : list.slice(0, limit), needle, found);
    return this.best(found, limit);
  }

  /** Ids of shards a full search would still have to fetch. */
  unloaded(): string[] {
    return this.sources.filter((source) => source.file && !this.rows.has(source.id)).map((source) => source.id);
  }

  /**
   * Searches every shard, fetching the ones not in memory one at a time. `onProgress` gets the running
   * best list after each file. Fetched shards are scanned and dropped again unless there is room to keep them.
   */
  async searchAll(query: string, limit: number, signal: AbortSignal, onProgress: (hits: SearchHit[], done: number, total: number, failed: number) => void): Promise<void> {
    const needle = query.trim().toLowerCase();
    if (!needle) return;
    const found: { hit: SearchHit; rank: number }[] = [];
    for (const [regionId, list] of this.rows) this.scan(regionId, list, needle, found);
    const rest = this.unloaded();
    let failed = 0;
    for (let i = 0; i < rest.length; i += 1) {
      if (signal.aborted) return;
      const id = rest[i];
      const source = this.byId.get(id);
      if (!source?.file) continue;
      let list: OssEntry[] | null = this.rows.get(id) ?? null;
      if (!list) {
        try {
          const response = await fetch(source.file, { signal });
          list = response.ok ? parseRows(source.kind, (await response.json()) as unknown) : null;
        } catch {
          list = null;
        }
      }
      if (signal.aborted) return;
      if (list && list.length) this.scan(id, list, needle, found);
      else failed += 1;
      onProgress(this.best(found, limit), i + 1, rest.length, failed);
    }
    if (!rest.length) onProgress(this.best(found, limit), 0, 0, 0);
  }
}
