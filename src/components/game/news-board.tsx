"use client";

import { ExternalLink, MessageSquare, RefreshCw, X } from "lucide-react";
import { useCallback, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { fetchPulse, type Pulse, type PulseEvent, type PulseNews, type PulseRelease, type PulseStory, type RepoSummary } from "@/game/api";
import { formatCount } from "@/game/city-data";
import type { Place } from "@/game/storage";
import styles from "./game.module.css";
import { githubRepoUrl, relativeTime, useLoad } from "./lobby";
import n from "./news-board.module.css";
import o from "./overlays.module.css";

export type NewsBoardProps = { onClose: () => void; onVisit: (place: Place) => void };

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;
const HEADLINE_MAX = 70;
const HEADLINE_COUNT = 8;
/** How many headlines the billboards cycle through, eight at a time. */
const HEADLINE_POOL = 32;

const TABS = [
  { id: "trending", label: "Trending" },
  { id: "releases", label: "Releases" },
  { id: "ai", label: "AI" },
  { id: "hn", label: "Hacker News" },
  { id: "blog", label: "GitHub Blog" },
] as const;

type TabId = (typeof TABS)[number]["id"];

/** The first load may reuse a recent copy; every refresh asks the server again. */
function loadPulse(turn: string) {
  return fetchPulse(turn !== "0");
}

/** Any https link without credentials. Used for stories, whose articles live anywhere on the web. */
function safeHttpsUrl(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password && url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

/** Only links that really are GitHub's: https on github.com, github.blog or a subdomain of github.blog. */
function safeNewsUrl(raw: string): string | null {
  const href = safeHttpsUrl(raw);
  if (!href) return null;
  const host = new URL(href).hostname.toLowerCase();
  return host === "github.com" || host === "github.blog" || host.endsWith(".github.blog") ? href : null;
}

function hostOf(href: string): string {
  return new URL(href).hostname.replace(/^www\./, "");
}

function clip(text: string, max = HEADLINE_MAX): string {
  const flat = text.replace(/\s+/g, " ").trim();
  const chars = Array.from(flat);
  return chars.length <= max ? flat : `${chars.slice(0, max - 1).join("").trimEnd()}…`;
}

function labelled(label: string, text: string, tail = ""): string {
  const head = `${label} · `;
  return `${head}${clip(text, HEADLINE_MAX - head.length - tail.length)}${tail}`;
}

/** Newest first; entries without a date keep their order at the end. */
function freshest<T extends { publishedAt: string | null }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => (b.publishedAt ?? "").localeCompare(a.publishedAt ?? ""));
}

/**
 * Up to 8 short plain strings for the 3D billboards, each at most 70 characters. The sources take turns
 * (freshest of each first), and a higher `turn` moves the window along the pool so the boards rotate.
 */
export function pulseHeadlines(pulse: Pulse, turn = 0): string[] {
  const repoLine = (label: string) => (repo: RepoSummary) => labelled(label, repo.fullName, ` · ★ ${formatCount(repo.stars)}`);
  const lanes = [
    freshest(pulse.releases).map((release) => labelled("RELEASED", `${release.repo} ${release.tag}`)),
    freshest(pulse.ai.stories).map((story) => labelled("AI", story.title)),
    pulse.trending.map(repoLine("TRENDING")),
    freshest(pulse.hn).map((story) => labelled("HN", story.title)),
    freshest(pulse.changelog).map((item) => labelled("SHIPPED", item.title)),
    pulse.ai.repos.map(repoLine("AI REPO")),
    freshest(pulse.news).map((item) => clip(item.title)),
    pulse.rising.map(repoLine("RISING")),
  ];
  const pool: string[] = [];
  const longest = Math.max(...lanes.map((lane) => lane.length));
  for (let i = 0; i < longest && pool.length < HEADLINE_POOL; i += 1) {
    for (const lane of lanes) {
      const line = lane[i];
      if (line && pool.length < HEADLINE_POOL && !pool.includes(line)) pool.push(line);
    }
  }
  if (pool.length <= HEADLINE_COUNT) return pool;
  const start = (Math.max(0, Math.floor(turn)) * HEADLINE_COUNT) % pool.length;
  return Array.from({ length: HEADLINE_COUNT }, (_, i) => pool[(start + i) % pool.length]);
}

function clock(iso: string): { label: string; dateTime: string | undefined } {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return { label: "just now", dateTime: undefined };
  return { label: date.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }), dateTime: date.toISOString() };
}

/** "3 hours ago" with the exact moment available to assistive tech and on hover. */
function When({ iso, now }: { iso: string | null; now: number }) {
  const label = relativeTime(iso, now);
  if (!iso || !label) return null;
  return (
    <time dateTime={iso} title={new Date(iso).toLocaleString()}>
      {label}
    </time>
  );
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

function NewsColumn({ title, news, now }: { title: string; news: PulseNews[]; now: number }) {
  return (
    <section className={o.column}>
      <h3 className={o.columnTitle}>{title}</h3>
      {news.length ? (
        <ul className={o.stories}>
          {news.map((item, index) => {
            const url = safeNewsUrl(item.url);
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
                <span className={o.storyMeta}>
                  <When iso={item.publishedAt} now={now} />
                </span>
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

function StoryColumn({ title, stories, now }: { title: string; stories: PulseStory[]; now: number }) {
  return (
    <section className={o.column}>
      <h3 className={o.columnTitle}>{title}</h3>
      {stories.length ? (
        <ol className={o.stories}>
          {stories.map((story) => {
            const discuss = safeHttpsUrl(story.discussUrl);
            const url = safeHttpsUrl(story.url) ?? discuss;
            return (
              <li key={story.discussUrl} className={o.story}>
                <div className={o.storyText}>
                  {url ? (
                    <a className={n.storyLink} href={url} {...EXTERNAL}>
                      {story.title}
                    </a>
                  ) : (
                    <b>{story.title}</b>
                  )}
                  <span className={o.storyMeta}>
                    ▲ {formatCount(story.points)}
                    {url && url !== discuss ? ` · ${hostOf(url)}` : ""}
                    {story.publishedAt ? " · " : ""}
                    <When iso={story.publishedAt} now={now} />
                  </span>
                </div>
                {discuss ? (
                  <a className={`${o.paperIcon} ${n.talk}`} href={discuss} {...EXTERNAL} aria-label={`${story.comments} comments on Hacker News: ${story.title}`}>
                    <MessageSquare size={15} aria-hidden="true" />
                    <small aria-hidden="true">{formatCount(story.comments)}</small>
                  </a>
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

function ReleaseColumn({ releases, now, onVisit }: { releases: PulseRelease[]; now: number; onVisit: (place: Place) => void }) {
  return (
    <section className={o.column}>
      <h3 className={o.columnTitle}>Fresh releases</h3>
      {releases.length ? (
        <ol className={o.stories}>
          {releases.map((release) => {
            const url = safeNewsUrl(release.url);
            const known = githubRepoUrl(release.repo) !== null;
            return (
              <li key={release.repo} className={o.story}>
                <div className={o.storyText}>
                  <b>
                    {release.repo} <span className={n.tag}>{release.tag}</span>
                  </b>
                  <span className={o.storyMeta}>
                    <When iso={release.publishedAt} now={now} />
                  </span>
                </div>
                <div className={o.storyActions}>
                  {known ? (
                    <button type="button" className={o.enter} onClick={() => onVisit({ kind: "repo", name: release.repo })} aria-label={`Enter ${release.repo}`}>
                      Enter
                    </button>
                  ) : null}
                  {url ? (
                    <a className={o.paperIcon} href={url} {...EXTERNAL} aria-label={`Open the ${release.tag} release notes of ${release.repo} on GitHub`}>
                      <ExternalLink size={15} aria-hidden="true" />
                    </a>
                  ) : null}
                </div>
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

function Panel({ tab, pulse, now, onVisit }: { tab: TabId; pulse: Pulse; now: number; onVisit: (place: Place) => void }) {
  if (tab === "trending") {
    return (
      <div className={`${o.columns} ${n.two}`}>
        <RepoColumn title="Trending new repos" repos={pulse.trending} onVisit={onVisit} />
        <RepoColumn title="Rising this week" repos={pulse.rising} onVisit={onVisit} />
      </div>
    );
  }
  if (tab === "releases") {
    return (
      <div className={`${o.columns} ${n.one}`}>
        <ReleaseColumn releases={pulse.releases} now={now} onVisit={onVisit} />
      </div>
    );
  }
  if (tab === "ai") {
    return (
      <div className={`${o.columns} ${n.two}`}>
        <StoryColumn title="AI stories people are reading" stories={pulse.ai.stories} now={now} />
        <RepoColumn title="New AI repos" repos={pulse.ai.repos} onVisit={onVisit} />
      </div>
    );
  }
  if (tab === "hn") {
    return (
      <div className={`${o.columns} ${n.one}`}>
        <StoryColumn title="Hacker News front page" stories={pulse.hn} now={now} />
      </div>
    );
  }
  return (
    <div className={`${o.columns} ${n.two}`}>
      <NewsColumn title="From the GitHub blog" news={pulse.news} now={now} />
      <NewsColumn title="Changelog: just shipped" news={pulse.changelog} now={now} />
    </div>
  );
}

/** "GitHub Today": releases, trending and AI repositories, Hacker News and GitHub's own news, as a newspaper. */
export function NewsBoard({ onClose, onVisit }: NewsBoardProps) {
  const [turn, setTurn] = useState(0);
  const [state] = useLoad(loadPulse, String(turn));
  const [tab, setTab] = useState<TabId>("trending");
  const tabsRef = useRef<HTMLDivElement>(null);
  const refresh = useCallback(() => setTurn((value) => value + 1), []);
  const fetched = state.status === "ready" ? clock(state.data.fetchedAt) : null;

  const onTabKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = TABS.findIndex((item) => item.id === tab);
    const next = event.key === "ArrowRight" ? at + 1 : event.key === "ArrowLeft" ? at - 1 : event.key === "Home" ? 0 : event.key === "End" ? TABS.length - 1 : -2;
    if (next === -2) return;
    event.preventDefault();
    const target = TABS[(next + TABS.length) % TABS.length];
    setTab(target.id);
    tabsRef.current?.querySelector<HTMLButtonElement>(`#news-tab-${target.id}`)?.focus();
  };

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
            <div ref={tabsRef} className={n.tabs} role="tablist" aria-label="Sections" onKeyDown={onTabKey}>
              {TABS.map((item) => (
                <button
                  key={item.id}
                  id={`news-tab-${item.id}`}
                  type="button"
                  role="tab"
                  className={n.tab}
                  aria-selected={item.id === tab}
                  aria-controls="news-panel"
                  tabIndex={item.id === tab ? 0 : -1}
                  onClick={() => setTab(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <div id="news-panel" className={o.paperScroll} role="tabpanel" aria-labelledby={`news-tab-${tab}`} tabIndex={0}>
              <Panel tab={tab} pulse={state.data} now={state.at} onVisit={onVisit} />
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
              <button type="button" className={`${styles.btn} ${o.action} ${o.inkBtn}`} onClick={refresh}>
                Try again
              </button>
            </div>
          </div>
        )}

        <footer className={`${o.paperFooter} ${n.footer}`}>
          <button type="button" className={`${styles.btn} ${o.action} ${o.inkBtn}`} onClick={refresh} disabled={state.status === "loading"}>
            <RefreshCw size={15} aria-hidden="true" />
            Refresh
          </button>
          <button type="button" className={`${styles.btn} ${styles.primary} ${o.action}`} onClick={onClose} autoFocus>
            <X size={15} aria-hidden="true" />
            Close
          </button>
        </footer>
      </section>
    </div>
  );
}
