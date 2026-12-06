"use client";

import { ExternalLink, X } from "lucide-react";
import type { CSSProperties } from "react";
import { fetchPulse, type Pulse, type PulseEvent, type PulseNews, type RepoSummary } from "@/game/api";
import { formatCount } from "@/game/city-data";
import type { Place } from "@/game/storage";
import styles from "./game.module.css";
import { githubRepoUrl, relativeTime, useLoad } from "./lobby";
import o from "./overlays.module.css";

export type NewsBoardProps = { onClose: () => void; onVisit: (place: Place) => void };

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;
const HEADLINE_MAX = 70;
const HEADLINE_COUNT = 8;

function loadPulse() {
  return fetchPulse();
}

/** Only links that really are GitHub's: https on github.com, github.blog or a subdomain of github.blog. */
function safeNewsUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    return host === "github.com" || host === "github.blog" || host.endsWith(".github.blog") ? url.href : null;
  } catch {
    return null;
  }
}

function clip(text: string, max = HEADLINE_MAX): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length <= max ? flat : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

/** Up to 8 short plain strings for the 3D billboards, each at most 70 characters. */
export function pulseHeadlines(pulse: Pulse): string[] {
  const repoLine = (label: string) => (repo: RepoSummary) => {
    const tail = ` · ★ ${formatCount(repo.stars)}`;
    const head = `${label} · `;
    return `${head}${clip(repo.fullName, HEADLINE_MAX - head.length - tail.length)}${tail}`;
  };
  const lanes = [pulse.trending.map(repoLine("TRENDING")), pulse.rising.map(repoLine("RISING")), pulse.news.map((item) => clip(item.title))];
  const out: string[] = [];
  const longest = Math.max(...lanes.map((lane) => lane.length));
  for (let i = 0; i < longest && out.length < HEADLINE_COUNT; i += 1) {
    for (const lane of lanes) {
      const line = lane[i];
      if (line && out.length < HEADLINE_COUNT && !out.includes(line)) out.push(line);
    }
  }
  return out;
}

function clock(iso: string): { label: string; dateTime: string | undefined } {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return { label: "just now", dateTime: undefined };
  return { label: date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }), dateTime: date.toISOString() };
}

function shortDate(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null;
}

function Wire() {
  return <p className={o.wire}>Nothing on the wire</p>;
}

function Ticker({ events, now }: { events: PulseEvent[]; now: number }) {
  if (!events.length) return <Wire />;
  const items = events.map((event, index) => {
    const when = relativeTime(event.createdAt, now);
    return (
      <li key={index}>
        <span>{event.summary}</span>
        {when ? <small>{when}</small> : null}
      </li>
    );
  });
  const style = { "--ticker-seconds": `${Math.max(30, events.length * 6)}s` } as CSSProperties;
  return (
    <div className={o.ticker} role="region" aria-label="Live public events on GitHub" tabIndex={0} style={style}>
      <ul className={o.track}>{items}</ul>
      <ul className={`${o.track} ${o.trackDup}`} aria-hidden="true">
        {items}
      </ul>
    </div>
  );
}

function RepoColumn({ title, repos, onVisit }: { title: string; repos: RepoSummary[]; onVisit: (place: Place) => void }) {
  return (
    <section className={o.column}>
      <h3 className={o.columnTitle}>{title}</h3>
      {repos.length ? (
        <ol className={o.stories}>
          {repos.map((repo) => {
            const url = githubRepoUrl(repo.fullName);
            return (
              <li key={repo.fullName} className={o.story}>
                <div className={o.storyText}>
                  <b>{repo.fullName}</b>
                  <span className={o.storyMeta}>
                    ★ {formatCount(repo.stars)}
                    {repo.language ? ` · ${repo.language}` : ""}
                  </span>
                  {repo.description ? <span className={o.storyDesc}>{repo.description}</span> : null}
                </div>
                {url ? (
                  <div className={o.storyActions}>
                    <button type="button" className={o.enter} onClick={() => onVisit({ kind: "repo", name: repo.fullName })} aria-label={`Enter ${repo.fullName}`}>
                      Enter
                    </button>
                    <a className={o.paperIcon} href={url} {...EXTERNAL} aria-label={`Open ${repo.fullName} on GitHub`}>
                      <ExternalLink size={15} aria-hidden="true" />
                    </a>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      ) : (
        <Wire />
      )}
    </section>
  );
}

function BlogColumn({ news }: { news: PulseNews[] }) {
  return (
    <section className={o.column}>
      <h3 className={o.columnTitle}>From the GitHub blog</h3>
      {news.length ? (
        <ul className={o.stories}>
          {news.map((item, index) => {
            const url = safeNewsUrl(item.url);
            const date = shortDate(item.publishedAt);
            return (
              <li key={index} className={o.headline}>
                {url ? (
                  <a className={o.headlineLink} href={url} {...EXTERNAL}>
                    {item.title}
                    <ExternalLink size={13} aria-hidden="true" />
                  </a>
                ) : (
                  <span className={o.headlineLink}>{item.title}</span>
                )}
                {date ? <span className={o.storyMeta}>{date}</span> : null}
              </li>
            );
          })}
        </ul>
      ) : (
        <Wire />
      )}
    </section>
  );
}

/** "GitHub Today": what is trending, rising and being written about right now, as a newspaper front page. */
export function NewsBoard({ onClose, onVisit }: NewsBoardProps) {
  const [state, retry] = useLoad(loadPulse, "pulse");
  const fetched = state.status === "ready" ? clock(state.data.fetchedAt) : null;

  return (
    <div className={`${styles.overlay} ${o.shell}`} role="dialog" aria-modal="true" aria-label="GitHub Today">
      <section className={o.paper}>
        <header className={o.masthead}>
          <p className={styles.mono}>
            The city&apos;s daily ·{" "}
            {fetched ? (
              <>
                Off the press at <time dateTime={fetched.dateTime}>{fetched.label}</time>
              </>
            ) : state.status === "loading" ? (
              "On the press"
            ) : (
              "Press stopped"
            )}
          </p>
          <h2 className={o.mastheadTitle}>GitHub Today</h2>
        </header>

        {state.status === "ready" ? (
          <>
            <Ticker events={state.data.events} now={state.at} />
            <div className={o.paperScroll}>
              <div className={o.columns}>
                <RepoColumn title="Trending new repos" repos={state.data.trending} onVisit={onVisit} />
                <RepoColumn title="Rising this week" repos={state.data.rising} onVisit={onVisit} />
                <BlogColumn news={state.data.news} />
              </div>
            </div>
          </>
        ) : state.status === "loading" ? (
          <div className={o.paperState} role="status" aria-live="polite">
            <p className={o.stateTitle}>Setting the type…</p>
          </div>
        ) : (
          <div className={o.paperState} role="alert">
            <p className={o.stateTitle}>Couldn&apos;t load today&apos;s news</p>
            <p className={o.small}>{state.error.status === 429 ? "GitHub's rate limit is used up for now. Try again in a little while." : state.error.message}</p>
            <div>
              <button type="button" className={`${styles.btn} ${o.action} ${o.inkBtn}`} onClick={retry}>
                Try again
              </button>
            </div>
          </div>
        )}

        <footer className={o.paperFooter}>
          <button type="button" className={`${styles.btn} ${styles.primary} ${o.action}`} onClick={onClose} autoFocus>
            <X size={15} aria-hidden="true" />
            Close
          </button>
        </footer>
      </section>
    </div>
  );
}
