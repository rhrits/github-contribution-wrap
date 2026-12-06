"use client";

import { ArrowLeft, Bookmark, Car, ChevronRight, DoorOpen, ExternalLink, FileText, Folder, GitBranch, GitPullRequest, Star, User } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ApiError, LOGIN_NAME, REPO_NAME, fetchRepo, fetchRepoDir, fetchUser, type RepoDetail, type TreeEntry, type UserDetail } from "@/game/api";
import { formatCount } from "@/game/city-data";
import { getSaved, getSavedServer, isSaved, subscribeSaved, toggleSaved, type Place } from "@/game/storage";
import styles from "./game.module.css";
import o from "./overlays.module.css";

export type LobbyProps = {
  /** Repo name is `owner/name`, otherwise a login. */
  place: Place;
  /** A previous lobby is on the stack. */
  canGoBack: boolean;
  onBack: () => void;
  onClose: () => void;
  /** Open another place's lobby. */
  onVisit: (place: Place) => void;
  /** Fast travel; the button only renders when provided. */
  onDriveThere?: (place: Place) => void;
};

/* ---------- shared helpers (also used by news-board.tsx) ---------- */

export type Loaded<T> = { status: "loading" } | { status: "ready"; data: T; at: number } | { status: "error"; error: ApiError };

const LOADING: { status: "loading" } = { status: "loading" };

/**
 * Runs `fetcher(key)` and re-runs it when the key changes or `retry` is called. Loading is derived
 * (no synchronous setState in the effect) and nothing is set after unmount. `at` is when the data arrived.
 * `fetcher` must be referentially stable (module-level or useCallback).
 */
export function useLoad<T>(fetcher: (key: string) => Promise<T>, key: string): [Loaded<T>, () => void] {
  const [attempt, setAttempt] = useState(0);
  const [settled, setSettled] = useState<{ token: string; value: Exclude<Loaded<T>, { status: "loading" }> } | null>(null);
  const token = `${attempt}:${key}`;

  useEffect(() => {
    let live = true;
    fetcher(key).then(
      (data) => {
        if (live) setSettled({ token, value: { status: "ready", data, at: Date.now() } });
      },
      (reason: unknown) => {
        if (live) setSettled({ token, value: { status: "error", error: reason instanceof ApiError ? reason : new ApiError("Something went wrong.", 0) } });
      },
    );
    return () => {
      live = false;
    };
  }, [fetcher, key, token]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return [settled && settled.token === token ? settled.value : LOADING, retry];
}

function plural(n: number, unit: string) {
  return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
}

/** "3 days ago" for an ISO date, or null when the date is missing or unreadable. */
export function relativeTime(iso: string | null | undefined, now: number): string | null {
  if (!iso) return null;
  const then = Date.parse(iso);
  if (!Number.isFinite(then)) return null;
  const seconds = Math.floor((now - then) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return plural(hours, "hour");
  const days = Math.floor(hours / 24);
  if (days < 30) return plural(days, "day");
  const months = Math.floor(days / 30.44);
  if (months < 12) return plural(Math.max(1, months), "month");
  return plural(Math.max(1, Math.floor(days / 365.25)), "year");
}

/** A stable colour for any language name. */
export function languageColor(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  return `hsl(${hash % 360} 68% 60%)`;
}

/** https://github.com/owner/name, only for a well-formed repository name. */
export function githubRepoUrl(fullName: string): string | null {
  return REPO_NAME.test(fullName) ? `https://github.com/${fullName}` : null;
}

function githubUserUrl(login: string): string | null {
  return LOGIN_NAME.test(login) ? `https://github.com/${login}` : null;
}

/** Encodes each segment of a path or branch name; null when it could climb out (`.`/`..`) or is empty. */
function encodePath(path: string): string | null {
  const parts = path.split("/");
  if (parts.some((part) => !part || part === "." || part === "..")) return null;
  return parts.map(encodeURIComponent).join("/");
}

/** A website typed by a stranger: only http(s), no credentials, otherwise null (render it as text). */
function safeWebUrl(raw: string): string | null {
  const text = raw.trim();
  if (!text || /\s/.test(text)) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password || !url.hostname.includes(".")) return null;
    return url.href;
  } catch {
    return null;
  }
}

function formatBytes(size: number | null): string {
  if (size === null || !Number.isFinite(size) || size < 0) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(size < 10 * 1024 ? 1 : 0)} kB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function year(iso: string | null): string | null {
  if (!iso) return null;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? String(date.getUTCFullYear()) : null;
}

function errorHeadline(error: ApiError): string {
  if (error.status === 404) return "GitHub has nobody by that name any more";
  if (error.status === 429) return "GitHub's rate limit is used up for now. Try again in a little while.";
  return "Couldn't load this lobby.";
}

const EXTERNAL = { target: "_blank", rel: "noopener noreferrer" } as const;

/* ---------- small pieces ---------- */

function Chip({ children }: { children: ReactNode }) {
  return <li className={`${styles.mono} ${styles.chip}`}>{children}</li>;
}

function Section({ title, icon, children }: { title: string; icon?: ReactNode; children: ReactNode }) {
  return (
    <section className={o.section}>
      <h3 className={o.sectionTitle}>
        {icon}
        {title}
      </h3>
      {children}
    </section>
  );
}

/** A login that opens that person's lobby, or plain text for bots and anything malformed. */
function LoginLink({ login, onVisit, children }: { login: string; onVisit: (place: Place) => void; children?: ReactNode }) {
  if (!LOGIN_NAME.test(login)) return <span className={o.plainLogin}>{children ?? login}</span>;
  return (
    <button type="button" className={o.textBtn} onClick={() => onVisit({ kind: "user", name: login })} aria-label={`Visit ${login}'s lobby`}>
      {children ?? login}
    </button>
  );
}

function Knocking() {
  return (
    <div className={o.state} role="status" aria-live="polite">
      <p className={o.stateTitle}>Knocking on the door…</p>
      <div className={o.skeleton} aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}

function LobbyError({ error, onRetry }: { error: ApiError; onRetry: () => void }) {
  return (
    <div className={o.state} role="alert">
      <p className={o.stateTitle}>{errorHeadline(error)}</p>
      <p className={o.small}>{error.status ? `${error.message} (${error.status})` : error.message}</p>
      <div>
        <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={onRetry}>
          Try again
        </button>
      </div>
    </div>
  );
}

/* ---------- rooms: walking the repository's folders ---------- */

type RoomsProps = { repoName: string; repoUrl: string | null; branch: string; root: TreeEntry[] };

function RoomList({ entries, path, blobBase, onEnter }: { entries: TreeEntry[]; path: string; blobBase: string | null; onEnter: (path: string) => void }) {
  if (!entries.length) return <p className={o.quiet}>An empty room.</p>;
  return (
    <ul className={o.rooms}>
      {entries.map((entry) => {
        const full = path ? `${path}/${entry.name}` : entry.name;
        if (entry.type === "dir") {
          return (
            <li key={`d:${entry.name}`}>
              <button type="button" className={o.door} onClick={() => onEnter(full)} aria-label={`Walk into folder ${entry.name}`}>
                <Folder size={16} aria-hidden="true" />
                <span className={o.roomName}>{entry.name}</span>
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </li>
          );
        }
        const encoded = blobBase ? encodePath(full) : null;
        return (
          <li key={`f:${entry.name}`} className={o.file}>
            <FileText size={16} aria-hidden="true" />
            <span className={o.roomName}>{entry.name}</span>
            <span className={o.fileSize}>{formatBytes(entry.size)}</span>
            {blobBase && encoded ? (
              <a className={o.fileLink} href={`${blobBase}/${encoded}`} {...EXTERNAL} aria-label={`Open ${entry.name} on GitHub`}>
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

function FolderRoom({ repoName, path, blobBase, onEnter, onUp }: { repoName: string; path: string; blobBase: string | null; onEnter: (path: string) => void; onUp: () => void }) {
  const loadDir = useCallback((dir: string) => fetchRepoDir(repoName, dir), [repoName]);
  const [dir, retry] = useLoad(loadDir, path);

  if (dir.status === "loading") {
    return (
      <p className={o.quiet} role="status">
        Opening the door…
      </p>
    );
  }
  if (dir.status === "error") {
    return (
      <div className={o.roomError} role="alert">
        <p className={o.quiet}>
          {dir.error.status === 429 ? "GitHub's rate limit is used up for now." : "This door is stuck."} <span className={o.small}>{dir.error.message}</span>
        </p>
        <div className={o.rowActions}>
          <button type="button" className={`${styles.btn} ${styles.secondary}`} onClick={retry}>
            Try again
          </button>
          <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={onUp}>
            Back up a floor
          </button>
        </div>
      </div>
    );
  }
  return <RoomList entries={dir.data.entries} path={path} blobBase={blobBase} onEnter={onEnter} />;
}

function Rooms({ repoName, repoUrl, branch, root }: RoomsProps) {
  const [path, setPath] = useState("");
  const crumbs = useRef<HTMLElement>(null);
  const moved = useRef(false);
  const encodedBranch = encodePath(branch);
  const blobBase = repoUrl && encodedBranch ? `${repoUrl}/blob/${encodedBranch}` : null;
  const parts = path ? path.split("/") : [];

  const go = useCallback((next: string) => {
    moved.current = true;
    setPath(next);
  }, []);

  // The door that was clicked is gone after a move: keep keyboard focus on the breadcrumb.
  useEffect(() => {
    if (moved.current) crumbs.current?.focus();
  }, [path]);

  return (
    <Section title="Rooms" icon={<DoorOpen size={15} aria-hidden="true" />}>
      <nav ref={crumbs} className={o.crumbs} aria-label="Folder path" tabIndex={-1}>
        {parts.length ? (
          <button type="button" className={o.crumb} onClick={() => go("")}>
            root
          </button>
        ) : (
          <span className={o.crumbHere} aria-current="location">
            root
          </span>
        )}
        {parts.map((part, index) => {
          const upTo = parts.slice(0, index + 1).join("/");
          return (
            <span key={upTo} className={o.crumbStep}>
              <span aria-hidden="true">/</span>
              {index === parts.length - 1 ? (
                <span className={o.crumbHere} aria-current="location">
                  {part}
                </span>
              ) : (
                <button type="button" className={o.crumb} onClick={() => go(upTo)}>
                  {part}
                </button>
              )}
            </span>
          );
        })}
      </nav>
      {path ? (
        <FolderRoom key={path} repoName={repoName} path={path} blobBase={blobBase} onEnter={go} onUp={() => go(parts.slice(0, -1).join("/"))} />
      ) : (
        <RoomList entries={root} path="" blobBase={blobBase} onEnter={go} />
      )}
    </Section>
  );
}

/* ---------- repository lobby ---------- */

const README_CLAMP = 500;

function About({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const long = text.length > README_CLAMP;
  return (
    <Section title="About">
      <p className={o.readme}>{long && !open ? `${text.slice(0, README_CLAMP).trimEnd()}…` : text}</p>
      {long ? (
        <button type="button" className={o.textBtn} aria-expanded={open} onClick={() => setOpen((value) => !value)}>
          {open ? "Read less" : "Read more"}
        </button>
      ) : null}
    </Section>
  );
}

function RepoBody({ detail, now, place, onVisit }: { detail: RepoDetail; now: number; place: Place; onVisit: (place: Place) => void }) {
  const fullName = REPO_NAME.test(detail.fullName) ? detail.fullName : place.name;
  const repoUrl = githubRepoUrl(fullName);
  const [owner, ...rest] = fullName.split("/");
  const pushed = relativeTime(detail.pushedAt, now);
  const released = detail.latestRelease ? relativeTime(detail.latestRelease.publishedAt, now) : null;
  const languages = detail.languages.filter((language) => language.share > 0);

  return (
    <>
      <header className={o.desk}>
        <p className={styles.mono}>Lobby desk · Repository</p>
        <h2 className={o.name}>
          <small>{owner}/</small>
          {rest.join("/")}
          {detail.archived ? <span className={o.badge}>Archived</span> : null}
        </h2>
        {detail.description ? <p className={styles.lede}>{detail.description}</p> : null}
        <ul className={o.chips} aria-label="Repository facts">
          <Chip>★ {formatCount(detail.stars)} stars</Chip>
          <Chip>{formatCount(detail.forks)} forks</Chip>
          <Chip>{formatCount(detail.openIssues)} open issues</Chip>
          <Chip>{formatCount(detail.watchers)} watchers</Chip>
          {detail.language ? <Chip>{detail.language}</Chip> : null}
          {detail.license ? <Chip>{detail.license}</Chip> : null}
          <Chip>Branch {detail.defaultBranch}</Chip>
          {pushed ? <Chip>Pushed {pushed}</Chip> : null}
        </ul>
        {languages.length ? (
          <div className={o.langs}>
            <div className={o.langBar} role="img" aria-label={`Languages: ${languages.map((l) => `${l.name} ${Math.round(l.share * 100)}%`).join(", ")}`}>
              {languages.map((language) => (
                <i key={language.name} style={{ flexGrow: language.share, background: languageColor(language.name) }} />
              ))}
            </div>
            <ul className={o.legend}>
              {languages.map((language) => (
                <li key={language.name}>
                  <i style={{ background: languageColor(language.name) }} aria-hidden="true" />
                  {language.name} <span>{language.share < 0.001 ? "<0.1" : (language.share * 100).toFixed(1)}%</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        {detail.topics.length ? (
          <ul className={o.topics} aria-label="Topics">
            {detail.topics.map((topic) => (
              <li key={topic}>{topic}</li>
            ))}
          </ul>
        ) : null}
      </header>

      <div className={o.cols}>
        <div className={o.col}>
          {detail.readme?.excerpt ? <About text={detail.readme.excerpt} /> : null}
          {detail.latestRelease ? (
            <Section title="Latest release">
              <p className={o.release}>
                <b>{detail.latestRelease.tag}</b>
                {detail.latestRelease.name && detail.latestRelease.name !== detail.latestRelease.tag ? <span>{detail.latestRelease.name}</span> : null}
                {released ? <span className={o.small}>{released}</span> : null}
              </p>
            </Section>
          ) : null}
          <Rooms repoName={place.name} repoUrl={repoUrl} branch={detail.defaultBranch} root={detail.tree} />
        </div>

        <aside className={o.col}>
          <Section title="Branches" icon={<GitBranch size={15} aria-hidden="true" />}>
            {detail.branches.length ? (
              <ul className={o.rows}>
                {detail.branches.map((branch) => {
                  const encoded = repoUrl ? encodePath(branch) : null;
                  const label = (
                    <>
                      <span className={o.roomName}>{branch}</span>
                      {branch === detail.defaultBranch ? <span className={o.badge}>default</span> : null}
                    </>
                  );
                  return (
                    <li key={branch}>
                      {repoUrl && encoded ? (
                        <a className={o.rowLink} href={`${repoUrl}/tree/${encoded}`} {...EXTERNAL}>
                          {label}
                          <ExternalLink size={14} aria-hidden="true" />
                        </a>
                      ) : (
                        <span className={o.rowLink}>{label}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={o.quiet}>No branches listed.</p>
            )}
          </Section>

          <Section title="Open pull requests" icon={<GitPullRequest size={15} aria-hidden="true" />}>
            {detail.openPulls.length ? (
              <ul className={o.rows}>
                {detail.openPulls.map((pull) => {
                  const numbered = Number.isSafeInteger(pull.number) && pull.number > 0;
                  const when = relativeTime(pull.createdAt, now);
                  return (
                    <li key={pull.number} className={o.pull}>
                      {repoUrl && numbered ? (
                        <a className={o.rowLink} href={`${repoUrl}/pull/${pull.number}`} {...EXTERNAL}>
                          <span className={o.pullTitle}>
                            <b>#{pull.number}</b> {pull.title}
                          </span>
                          <ExternalLink size={14} aria-hidden="true" />
                        </a>
                      ) : (
                        <span className={o.rowLink}>
                          <span className={o.pullTitle}>
                            <b>#{pull.number}</b> {pull.title}
                          </span>
                        </span>
                      )}
                      <span className={o.pullMeta}>
                        by <LoginLink login={pull.user} onVisit={onVisit} />
                        {when ? ` · ${when}` : null}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={o.quiet}>No open pull requests.</p>
            )}
          </Section>

          <Section title="Contributors" icon={<User size={15} aria-hidden="true" />}>
            {detail.contributors.length ? (
              <ul className={o.people}>
                {detail.contributors.map((person) => (
                  <li key={person.login}>
                    {LOGIN_NAME.test(person.login) ? (
                      <button type="button" className={o.person} onClick={() => onVisit({ kind: "user", name: person.login })} aria-label={`Visit ${person.login}'s lobby, ${person.contributions} contributions`}>
                        <b>{person.login}</b>
                        <span>{formatCount(person.contributions)}</span>
                      </button>
                    ) : (
                      <span className={`${o.person} ${o.personPlain}`}>
                        <b>{person.login}</b>
                        <span>{formatCount(person.contributions)}</span>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={o.quiet}>Nobody listed.</p>
            )}
          </Section>
        </aside>
      </div>
    </>
  );
}

/* ---------- profile lobby ---------- */

function ProfileBody({ detail, place, onVisit }: { detail: UserDetail; place: Place; onVisit: (place: Place) => void }) {
  const login = LOGIN_NAME.test(detail.login) ? detail.login : place.name;
  const profileUrl = githubUserUrl(login);
  const blog = detail.blog?.trim() || null;
  const blogUrl = blog ? safeWebUrl(blog) : null;
  const twitter = detail.twitter && /^[A-Za-z0-9_]{1,15}$/.test(detail.twitter) ? detail.twitter : null;
  const joined = year(detail.createdAt);

  return (
    <>
      <header className={o.desk}>
        <p className={styles.mono}>Lobby desk · {detail.type === "Organization" ? "Organisation" : "Person"}</p>
        <h2 className={o.name}>
          <small>@{login}</small>
          {detail.name || login}
        </h2>
        {detail.bio ? <p className={styles.lede}>{detail.bio}</p> : null}
        <ul className={o.chips} aria-label="Profile facts">
          <Chip>{formatCount(detail.followers)} followers</Chip>
          <Chip>{formatCount(detail.following)} following</Chip>
          <Chip>{formatCount(detail.publicRepos)} public repos</Chip>
          {detail.location ? <Chip>{detail.location}</Chip> : null}
          {detail.company ? <Chip>{detail.company}</Chip> : null}
          {joined ? <Chip>Joined {joined}</Chip> : null}
        </ul>
      </header>

      <div className={o.cols}>
        <div className={o.col}>
          <Section title="Top repositories" icon={<Star size={15} aria-hidden="true" />}>
            {detail.topRepos.length ? (
              <ul className={o.cards}>
                {detail.topRepos.map((repo) => (
                  <li key={repo.fullName} className={o.repoCard}>
                    <div className={o.repoText}>
                      <b>{repo.fullName}</b>
                      <span className={o.small}>
                        ★ {formatCount(repo.stars)}
                        {repo.language ? ` · ${repo.language}` : ""}
                      </span>
                      {repo.description ? <span className={o.repoDesc}>{repo.description}</span> : null}
                    </div>
                    {REPO_NAME.test(repo.fullName) ? (
                      <button type="button" className={o.enter} onClick={() => onVisit({ kind: "repo", name: repo.fullName })} aria-label={`Enter ${repo.fullName}`}>
                        Enter
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={o.quiet}>No public repositories to show.</p>
            )}
          </Section>
        </div>

        <aside className={o.col}>
          <Section title="Reach out">
            <ul className={o.rows}>
              {profileUrl ? (
                <li>
                  <a className={o.rowLink} href={profileUrl} {...EXTERNAL}>
                    <span className={o.roomName}>GitHub profile</span>
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                </li>
              ) : null}
              {blog ? (
                <li>
                  {blogUrl ? (
                    <a className={o.rowLink} href={blogUrl} {...EXTERNAL}>
                      <span className={o.roomName}>Website · {blog}</span>
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  ) : (
                    <span className={o.rowLink}>
                      <span className={o.roomName}>Website · {blog}</span>
                    </span>
                  )}
                </li>
              ) : null}
              {twitter ? (
                <li>
                  <a className={o.rowLink} href={`https://x.com/${twitter}`} {...EXTERNAL}>
                    <span className={o.roomName}>X · @{twitter}</span>
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                </li>
              ) : null}
            </ul>
            <p className={o.small}>No in-game chat: these open the person&apos;s own public pages.</p>
          </Section>
        </aside>
      </div>
    </>
  );
}

/* ---------- shell ---------- */

function RepoLoader({ place, onVisit }: { place: Place; onVisit: (place: Place) => void }) {
  const [state, retry] = useLoad(fetchRepo, place.name);
  if (state.status === "loading") return <Knocking />;
  if (state.status === "error") return <LobbyError error={state.error} onRetry={retry} />;
  return <RepoBody detail={state.data} now={state.at} place={place} onVisit={onVisit} />;
}

function ProfileLoader({ place, onVisit }: { place: Place; onVisit: (place: Place) => void }) {
  const [state, retry] = useLoad(fetchUser, place.name);
  if (state.status === "loading") return <Knocking />;
  if (state.status === "error") return <LobbyError error={state.error} onRetry={retry} />;
  return <ProfileBody detail={state.data} place={place} onVisit={onVisit} />;
}

function LobbyInner({ place, canGoBack, onBack, onClose, onVisit, onDriveThere }: LobbyProps) {
  const savedList = useSyncExternalStore(subscribeSaved, getSaved, getSavedServer);
  const saved = isSaved(savedList, place);
  const isRepo = place.kind === "repo";
  // The footer is built from the place alone, so it works while loading and after an error.
  const githubUrl = isRepo ? githubRepoUrl(place.name) : githubUserUrl(place.name);
  const owner = isRepo ? place.name.split("/")[0] : "";
  const btn = `${styles.btn} ${o.action}`;

  return (
    <div className={`${styles.overlay} ${o.shell}`} role="dialog" aria-modal="true" aria-label={`Lobby of ${place.name}`}>
      <section className={`${styles.glass} ${o.lobby}`}>
        <div className={o.scroll}>{isRepo ? <RepoLoader place={place} onVisit={onVisit} /> : <ProfileLoader place={place} onVisit={onVisit} />}</div>

        <footer className={o.footer}>
          <div className={o.footerRow}>
            {isRepo && githubUrl ? (
              <a className={`${btn} ${styles.secondary}`} href={githubUrl} {...EXTERNAL}>
                <Star size={15} aria-hidden="true" />
                Star on GitHub
              </a>
            ) : null}
            {githubUrl ? (
              <a className={`${btn} ${styles.secondary}`} href={githubUrl} {...EXTERNAL}>
                <ExternalLink size={15} aria-hidden="true" />
                Open on GitHub
              </a>
            ) : null}
            <button type="button" className={`${btn} ${styles.ghost}`} aria-pressed={saved} onClick={() => toggleSaved(place)}>
              <Bookmark size={15} aria-hidden="true" fill={saved ? "currentColor" : "none"} />
              {saved ? "Saved ✓" : "Save"}
            </button>
            {isRepo && LOGIN_NAME.test(owner) ? (
              <button type="button" className={`${btn} ${styles.ghost}`} onClick={() => onVisit({ kind: "user", name: owner })}>
                <User size={15} aria-hidden="true" />
                Visit owner
              </button>
            ) : null}
            {onDriveThere ? (
              <button type="button" className={`${btn} ${styles.ghost}`} onClick={() => onDriveThere(place)}>
                <Car size={15} aria-hidden="true" />
                Drive there
              </button>
            ) : null}
            {canGoBack ? (
              <button type="button" className={`${btn} ${styles.ghost}`} onClick={onBack}>
                <ArrowLeft size={15} aria-hidden="true" />
                Back
              </button>
            ) : null}
            <button type="button" className={`${btn} ${styles.primary}`} onClick={onClose} autoFocus aria-label="Leave the building">
              <DoorOpen size={15} aria-hidden="true" />
              Leave
            </button>
          </div>
          {isRepo ? <p className={o.small}>Starring happens on GitHub: this game has no GitHub sign-in, so it cannot star for you.</p> : null}
        </footer>
      </section>
    </div>
  );
}

/** The inside of a building: a repository's or an account's lobby, loaded live from GitHub. */
export function Lobby(props: LobbyProps) {
  return <LobbyInner key={`${props.place.kind}:${props.place.name}`} {...props} />;
}
