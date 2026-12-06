"use client";

import { Car, DoorOpen, ExternalLink } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { formatCount, urlOf } from "@/game/city-data";
import type { Place } from "@/game/storage";
import type { SearchHit, WorldData } from "@/game/world-data";
import type { WorldMap } from "@/game/world-map";
import styles from "./game.module.css";

const LIMIT = 60;
const DEBOUNCE_MS = 380;

type Props = {
  data: WorldData;
  world: WorldMap;
  /** False while a month's clock is running. */
  canTravel: boolean;
  onEnter: (place: Place) => void;
  onDrive: (hit: SearchHit) => void;
  onClose: () => void;
};

type Remote = { query: string; hits: SearchHit[]; done: number; total: number; failed: number; finished: boolean };

/**
 * Every repository, person and organisation in the world, searchable. What is already in memory answers at
 * once; the other shard files are then fetched one by one and searched too.
 */
export function Directory({ data, world, canTravel, onEnter, onDrive, onClose }: Props) {
  const [query, setQuery] = useState("");
  const [remote, setRemote] = useState<Remote | null>(null);
  const needle = query.trim();
  const local = useMemo(() => data.searchLoaded(needle, LIMIT), [data, needle]);
  const pending = useMemo(() => data.unloaded().length, [data, needle]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (needle.length < 2 || !data.unloaded().length) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      data
        .searchAll(needle, LIMIT, controller.signal, (hits, done, total, failed) => {
          if (!controller.signal.aborted) setRemote({ query: needle, hits, done, total, failed, finished: done >= total });
        })
        .catch(() => undefined);
    }, DEBOUNCE_MS);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [data, needle]);

  const live = remote && remote.query === needle ? remote : null;
  const results = live ? live.hits : local;
  const shards = data.sources.filter((source) => source.file).length;
  const total = data.totalRepos + data.totalAccounts;

  let status: string;
  if (data.mode === "empty") status = "The directory did not load, so this city has plain buildings.";
  else if (!needle) status = `The biggest names near you. Type to search all ${total.toLocaleString("en-US")} addresses.`;
  else if (needle.length < 2) status = "Keep typing…";
  else if (live && !live.finished) status = `Searching the rest of the world… ${live.done} of ${live.total} files`;
  else if (live) status = `${results.length >= LIMIT ? `Top ${LIMIT} matches` : `${results.length} matches`} across the whole world${live.failed ? ` (${live.failed} files could not be loaded)` : ""}`;
  else if (pending) status = `${results.length} nearby so far. Searching ${pending} more files…`;
  else status = results.length >= LIMIT ? `Top ${LIMIT} matches. Search to narrow.` : `${results.length} matches`;

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="World directory">
      <section className={`${styles.glass} ${styles.directory}`}>
        <p className={styles.mono}>
          World directory · {data.totalRepos.toLocaleString("en-US")} repositories · {data.totalAccounts.toLocaleString("en-US")} people
          {shards ? ` · ${shards} files` : ""}
        </p>
        <h2 className={styles.sheetTitle}>Who lives here</h2>
        <input
          className={styles.search}
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search a repo, person, org or language"
          aria-label="Search the directory"
          autoComplete="off"
          spellCheck={false}
          disabled={data.mode === "empty"}
        />
        <ul className={styles.list}>
          {results.map((hit) => {
            const { entry } = hit;
            const url = urlOf(entry);
            const region = world.region(hit.regionId);
            const meta = entry.kind === "repo" ? `★ ${formatCount(entry.count)}${entry.lang ? ` · ${entry.lang}` : ""}` : `${formatCount(entry.count)} followers · ${entry.kind === "org" ? "Organisation" : "Person"}`;
            const housed = region !== null && hit.index < region.capacity;
            return (
              <li key={`${entry.kind}:${entry.name}`} className={styles.row}>
                <div className={styles.rowText}>
                  <b>{entry.name}</b>
                  <span>
                    {meta}
                    {region ? ` · ${region.source.title}` : ""}
                  </span>
                  {entry.desc ? <span>{entry.desc}</span> : null}
                </div>
                <div className={styles.rowActions}>
                  {url ? (
                    <button type="button" className={styles.rowBtn} onClick={() => onEnter({ kind: entry.kind, name: entry.name })} aria-label={`Enter ${entry.name}`}>
                      <DoorOpen size={14} aria-hidden /> Enter
                    </button>
                  ) : null}
                  {region ? (
                    <button
                      type="button"
                      className={styles.rowBtn}
                      onClick={() => onDrive(hit)}
                      disabled={!canTravel}
                      title={canTravel ? undefined : "Finish the month on the clock first"}
                      aria-label={`${housed ? "Drive to" : "Drive to the district of"} ${entry.name}`}
                    >
                      <Car size={14} aria-hidden /> {housed ? "Drive there" : "To district"}
                    </button>
                  ) : null}
                  {url ? (
                    <a className={styles.rowBtn} href={url} target="_blank" rel="noopener noreferrer" aria-label={`${entry.name} on GitHub`}>
                      <ExternalLink size={14} aria-hidden />
                    </a>
                  ) : null}
                </div>
              </li>
            );
          })}
          {needle.length >= 2 && !results.length && (!pending || live?.finished) ? <li className={styles.lede}>Nothing by that name in this world.</li> : null}
        </ul>
        <div className={styles.actions}>
          <span className={styles.mono} style={{ alignSelf: "center", flex: "1 1 auto" }} role="status">
            {status}
          </span>
          <button type="button" className={`${styles.btn} ${styles.primary}`} style={{ flex: "0 0 auto" }} onClick={onClose}>
            Back
          </button>
        </div>
      </section>
    </div>
  );
}
