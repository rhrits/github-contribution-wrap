"use client";

import { useMemo, useState } from "react";
import { formatCount, searchDirectory, urlOf } from "@/game/city-data";
import type { OssData } from "@/game/types";
import styles from "./game.module.css";

const LIMIT = 60;

/** Every repository, person and organisation in the dataset, searchable, each with its GitHub link. */
export function Directory({ data, onClose }: { data: OssData | null; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const results = useMemo(() => (data ? searchDirectory(data, query, LIMIT) : []), [data, query]);
  const total = data ? data.repos.length + data.accounts.length : 0;

  return (
    <div className={styles.overlay} role="dialog" aria-modal="true" aria-label="City directory">
      <section className={`${styles.glass} ${styles.directory}`}>
        <p className={styles.mono}>City directory · {total.toLocaleString("en-US")} addresses</p>
        <h2 style={{ margin: 0, fontFamily: "var(--font-display), Georgia, serif", fontWeight: 400, fontSize: 28, lineHeight: 1 }}>Who lives here</h2>
        {data ? (
          <input
            className={styles.search}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search a repo, person, org or language"
            aria-label="Search the directory"
            autoComplete="off"
            spellCheck={false}
          />
        ) : (
          <p className={styles.lede}>The open-source directory did not load, so this city has plain buildings. Try again on the next run.</p>
        )}
        <ul className={styles.list}>
          {results.map((entry) => {
            const url = urlOf(entry);
            const meta = entry.kind === "repo" ? `★ ${formatCount(entry.count)}${entry.lang ? ` · ${entry.lang}` : ""}` : `${formatCount(entry.count)} followers · ${entry.kind === "org" ? "Organisation" : "Person"}`;
            const body = (
              <>
                <b>{entry.name}</b>
                <span>{meta}</span>
                {entry.desc ? <span>{entry.desc}</span> : null}
              </>
            );
            return (
              <li key={`${entry.kind}:${entry.name}`}>
                {url ? (
                  <a className={styles.entry} href={url} target="_blank" rel="noopener noreferrer">
                    {body}
                  </a>
                ) : (
                  <div className={styles.entry}>{body}</div>
                )}
              </li>
            );
          })}
          {data && !results.length ? <li className={styles.lede}>Nothing by that name in this city.</li> : null}
        </ul>
        <div className={styles.actions}>
          <span className={styles.mono} style={{ alignSelf: "center", flex: "1 1 auto" }}>
            {results.length >= LIMIT ? `Showing the top ${LIMIT}. Search to narrow.` : `${results.length} shown`}
          </span>
          <button type="button" className={`${styles.btn} ${styles.primary}`} style={{ flex: "0 0 auto" }} onClick={onClose}>
            Back
          </button>
        </div>
      </section>
    </div>
  );
}
