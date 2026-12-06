"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type FormEvent } from "react";
import { Download, RefreshCw, X } from "lucide-react";
import type { Palette } from "@/engine/palettes";
import { Button, Hint, Segmented, toast } from "@/components/ui";
import { CANVAS_FONTS } from "@/lib/fonts";
import { downloadBlob, exportImage } from "@/lib/media";
import { CARD_HEIGHT, CARD_WIDTH, drawPlatformsCard, type CardSource } from "@/lib/platforms/card";
import { fillYear, mergeYear, summarize } from "@/lib/platforms/merge";
import { GITHUB_COLOR, PLATFORMS, isValidHandle, normalizeHandle, type PlatformInfo } from "@/lib/platforms/registry";
import type { DayCount, PlatformActivity, PlatformId } from "@/lib/platforms/types";
import { compactNumber, formatDay, todayIso } from "@/lib/wrap/stats";
import type { ContributionDay, WrapData } from "@/lib/wrap/types";
import { getHandles, getServerHandles, setHandle, subscribeHandles } from "./handles-store";
import { Heatmap } from "./heatmap";
import styles from "./platforms.module.css";

export type PlatformsSectionProps = { data: WrapData; palette: Palette };

type Result =
  | { status: "loading"; handle: string }
  | { status: "error"; handle: string; message: string }
  | { status: "ok"; handle: string; activity: PlatformActivity };

type Results = Partial<Record<PlatformId, Result>>;

type Source = {
  key: string;
  name: string;
  handle: string;
  color: string;
  unit: string;
  days: ContributionDay[];
  total: number;
  info: PlatformInfo | null;
  partial: boolean;
};

async function fetchActivity(id: PlatformId, handle: string, signal: AbortSignal): Promise<PlatformActivity> {
  const response = await fetch(`/api/platforms/${id}?username=${encodeURIComponent(handle)}`, { signal });
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    // handled below
  }
  if (!response.ok || typeof body !== "object" || body === null || !("years" in body)) {
    const message =
      typeof body === "object" && body !== null && "error" in body && typeof body.error === "string"
        ? body.error
        : "Something went wrong. Try again in a moment.";
    throw new Error(message);
  }
  return body as PlatformActivity;
}

function Stat({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className={styles.stat}>
      <dt className="t-label">{label}</dt>
      <dd>
        <span className={`t-numeral ${styles.statValue}`}>{value}</span>
        {note ? <span className={styles.statNote}>{note}</span> : null}
      </dd>
    </div>
  );
}

function Stats({ days }: { days: ContributionDay[] }) {
  const stats = summarize(days);
  return (
    <dl className={styles.stats}>
      <Stat label="Total" value={compactNumber(stats.total)} />
      <Stat label="Active days" value={String(stats.activeDays)} />
      <Stat
        label="Best day"
        value={stats.best ? compactNumber(stats.best.count) : "0"}
        note={stats.best ? formatDay(stats.best.date) : undefined}
      />
      <Stat label="Longest streak" value={String(stats.longestStreak)} note={stats.longestStreak === 1 ? "day" : "days"} />
    </dl>
  );
}

function Mark({ text, color }: { text: string; color: string }) {
  return (
    <span className={styles.mark} style={{ background: color }} aria-hidden="true">
      {text}
    </span>
  );
}

/** Hub section: optional handles for other coding platforms, their heatmaps and one merged sky. */
export function PlatformsSection({ data, palette }: PlatformsSectionProps) {
  const login = data.payload.user.login;
  const uid = useId();
  const getSnapshot = useCallback(() => getHandles(login), [login]);
  const handles = useSyncExternalStore(subscribeHandles, getSnapshot, getServerHandles);
  const [results, setResults] = useState<Results>({});
  const [pickedYear, setPickedYear] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const controllers = useRef<Partial<Record<PlatformId, AbortController>>>({});

  useEffect(() => {
    const active = controllers.current;
    return () => {
      for (const controller of Object.values(active)) controller?.abort();
    };
  }, []);

  const drop = useCallback((id: PlatformId) => {
    controllers.current[id]?.abort();
    delete controllers.current[id];
    setResults((current) => {
      if (!(id in current)) return current;
      const next = { ...current };
      delete next[id];
      return next;
    });
  }, []);

  const change = (id: PlatformId, value: string) => {
    setHandle(login, id, value.slice(0, 64));
    const result = results[id];
    // Data always belongs to the handle on screen: editing or clearing it throws the old sky away.
    if (result && result.handle !== normalizeHandle(value)) drop(id);
  };

  const load = useCallback(async (id: PlatformId, handle: string) => {
    controllers.current[id]?.abort();
    const controller = new AbortController();
    controllers.current[id] = controller;
    setResults((current) => ({ ...current, [id]: { status: "loading", handle } }));
    try {
      const activity = await fetchActivity(id, handle, controller.signal);
      if (controller.signal.aborted) return;
      setResults((current) => ({ ...current, [id]: { status: "ok", handle, activity } }));
    } catch (error) {
      if (controller.signal.aborted) return;
      const message = error instanceof Error && error.message ? error.message : "Something went wrong. Try again in a moment.";
      setResults((current) => ({ ...current, [id]: { status: "error", handle, message } }));
    }
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    let asked = 0;
    for (const info of PLATFORMS) {
      const handle = normalizeHandle(handles[info.id] ?? "");
      if (!handle) continue;
      asked += 1;
      if (!isValidHandle(info.id, handle)) {
        setResults((current) => ({
          ...current,
          [info.id]: { status: "error", handle, message: `That doesn't look like a ${info.name} handle.` },
        }));
        continue;
      }
      const existing = results[info.id];
      if (existing && existing.handle === handle && existing.status !== "error") continue;
      void load(info.id, handle);
    }
    if (!asked) toast("Add at least one handle first. They're all optional.");
  };

  const today = todayIso();
  const loaded = useMemo(
    () =>
      PLATFORMS.flatMap((info) => {
        const result = results[info.id];
        return result?.status === "ok" ? [{ info, result }] : [];
      }),
    [results],
  );

  const years = useMemo(() => {
    const set = new Set<number>(data.years.map((year) => year.year));
    for (const { result } of loaded) for (const year of result.activity.years) if (year.total > 0) set.add(year.year);
    return [...set].sort((a, b) => b - a);
  }, [data.years, loaded]);
  const defaultYear = data.years[0]?.year ?? years[0] ?? new Date().getUTCFullYear();
  const year = pickedYear !== null && years.includes(pickedYear) ? pickedYear : defaultYear;

  const view = useMemo(() => {
    const github = data.years.find((entry) => entry.year === year);
    const githubSparse: DayCount[] = (github?.days ?? []).filter((day) => day.count > 0).map(({ date, count }) => ({ date, count }));
    const githubDays = fillYear(year, githubSparse, today);
    const sources: Source[] = [
      {
        key: "github",
        name: "GitHub",
        handle: login,
        color: GITHUB_COLOR,
        unit: "contributions",
        days: githubDays,
        total: summarize(githubDays).total,
        info: null,
        partial: false,
      },
    ];
    const sparse: DayCount[][] = [githubSparse];
    for (const { info, result } of loaded) {
      const days = result.activity.years.find((entry) => entry.year === year)?.days ?? [];
      sparse.push(days);
      const filled = fillYear(year, days, today);
      sources.push({
        key: info.id,
        name: info.name,
        handle: result.handle,
        color: info.color,
        unit: info.unit,
        days: filled,
        total: summarize(filled).total,
        info,
        partial: result.activity.partial,
      });
    }
    const merged = mergeYear(year, sparse, today);
    return { sources, merged, total: summarize(merged).total };
  }, [data.years, loaded, login, today, year]);

  const download = async () => {
    setExporting(true);
    try {
      const fonts = CANVAS_FONTS;
      // Canvas text silently falls back to a system face unless the web fonts are already loaded.
      await Promise.all(
        [`400 48px ${fonts.display}`, `400 28px ${fonts.body}`, `600 28px ${fonts.body}`, `500 20px ${fonts.mono}`].map((font) =>
          document.fonts.load(font).catch(() => undefined),
        ),
      );
      const cardSources: CardSource[] = view.sources.map(({ name, handle, color, days, total }) => ({ name, handle, color, days, total }));
      const blob = await exportImage({
        width: CARD_WIDTH,
        height: CARD_HEIGHT,
        draw: (ctx) => drawPlatformsCard(ctx, { login, year, palette, fonts, merged: view.merged, sources: cardSources }),
      });
      downloadBlob(blob, `wrap-${login.toLowerCase()}-${year}-other-skies.png`);
      toast("Card saved.", { tone: "success" });
    } catch {
      toast("Couldn't make the card. Try again.", { tone: "error" });
    } finally {
      setExporting(false);
    }
  };

  const anyLoading = Object.values(results).some((result) => result?.status === "loading");
  const anyFilled = PLATFORMS.some((info) => normalizeHandle(handles[info.id] ?? ""));

  return (
    <section className={styles.section} aria-labelledby={`${uid}-title`}>
      <header className={styles.head}>
        <p className="t-label">Optional</p>
        <h2 id={`${uid}-title`} className={`t-display ${styles.title}`}>
          Other skies
        </h2>
        <p className={styles.lede}>
          Code somewhere else too? Add any handles you like and we&apos;ll chart those skies next to your GitHub one, then stack them into
          a single forecast.
        </p>
      </header>

      <form className={styles.form} onSubmit={submit} noValidate>
        <div className={styles.fields}>
          {PLATFORMS.map((info) => {
            const value = handles[info.id] ?? "";
            const result = results[info.id];
            const inputId = `${uid}-${info.id}`;
            const statusId = `${inputId}-status`;
            let status = "";
            if (result?.status === "loading") status = "Reading the sky…";
            else if (result?.status === "error") status = result.message;
            else if (result?.status === "ok") {
              const all = result.activity.years.reduce((sum, entry) => sum + entry.total, 0);
              status = all ? `Loaded: ${compactNumber(all)} ${info.unit}.` : "Loaded, but no public activity yet.";
            }
            return (
              <div key={info.id} className={styles.field}>
                <Mark text={info.mark} color={info.color} />
                <div className={styles.fieldBody}>
                  <label className={`t-label ${styles.fieldLabel}`} htmlFor={inputId}>
                    {info.name}
                  </label>
                  <div className={styles.inputRow}>
                    <input
                      id={inputId}
                      className={styles.input}
                      type="text"
                      name={info.id}
                      value={value}
                      placeholder={info.placeholder}
                      maxLength={64}
                      autoCapitalize="none"
                      autoCorrect="off"
                      autoComplete="off"
                      spellCheck={false}
                      enterKeyHint="go"
                      aria-invalid={result?.status === "error" || undefined}
                      aria-describedby={statusId}
                      onChange={(event) => change(info.id, event.target.value)}
                    />
                    {value ? (
                      <button type="button" className={styles.clear} aria-label={`Remove ${info.name} handle`} onClick={() => change(info.id, "")}>
                        <X size={16} aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                  <p id={statusId} className={`${styles.status} ${result?.status === "error" ? styles.statusError : ""}`} aria-live="polite">
                    {status}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
        <div className={styles.actions}>
          <Button type="submit" variant="ink" loading={anyLoading} loadingLabel="Fetching" icon={<RefreshCw size={16} aria-hidden="true" />} disabled={!anyFilled}>
            Fetch
          </Button>
          <Hint>Entirely optional. Public activity only: no passwords, no tokens, and handles stay in this browser.</Hint>
        </div>
      </form>

      {loaded.length ? (
        <div className={styles.results}>
          {years.length > 1 ? (
            <Segmented
              label="Year"
              size="sm"
              scroll
              value={year}
              onChange={setPickedYear}
              options={years.map((value) => ({ value, label: String(value) }))}
            />
          ) : null}

          <article className={`${styles.panel} ${styles.merged}`} aria-labelledby={`${uid}-merged`}>
            <div className={styles.panelHead}>
              <div>
                <p className="t-label">Everything, {year}</p>
                <h3 id={`${uid}-merged`} className={`t-display ${styles.panelTitle}`}>
                  One big sky
                </h3>
              </div>
              <Button variant="ember" size="sm" loading={exporting} loadingLabel="Printing" icon={<Download size={16} aria-hidden="true" />} onClick={download}>
                Download card
              </Button>
            </div>
            <Heatmap
              days={view.merged}
              unit="total"
              label={`All platforms ${year}: ${view.total.toLocaleString("en-US")} contributions and submissions`}
            />
            <Stats days={view.merged} />
            <div className={styles.breakdown}>
              <div className={styles.bar} aria-hidden="true">
                {view.sources
                  .filter((source) => source.total > 0)
                  .map((source) => (
                    <span key={source.key} className={styles.segment} style={{ flexGrow: source.total, background: source.color }} />
                  ))}
              </div>
              <ul className={styles.legend}>
                {view.sources.map((source) => (
                  <li key={source.key}>
                    <span className={styles.dot} style={{ background: source.color }} aria-hidden="true" />
                    <span className={styles.legendName}>{source.name}</span>
                    <span className={styles.legendValue}>
                      {compactNumber(source.total)}
                      {view.total > 0 ? ` · ${Math.round((source.total / view.total) * 100)}%` : ""}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            <Hint>Days are counted in UTC, the same way GitHub draws its calendar.</Hint>
          </article>

          <div className={styles.grid}>
            {view.sources
              .filter((source) => source.info !== null)
              .map((source) => (
                <article key={source.key} className={styles.panel} aria-label={`${source.name} ${year}`}>
                  <div className={styles.panelHead}>
                    <div className={styles.sourceName}>
                      <Mark text={source.info?.mark ?? ""} color={source.color} />
                      <div>
                        <h3 className={styles.sourceTitle}>{source.name}</h3>
                        <p className={`t-label ${styles.handle}`}>@{source.handle}</p>
                      </div>
                    </div>
                    <p className={`t-label ${styles.unit}`}>{source.unit}</p>
                  </div>
                  <Heatmap
                    days={source.days}
                    unit={source.unit}
                    label={`${source.name} ${year}: ${source.total.toLocaleString("en-US")} ${source.unit}`}
                  />
                  <Stats days={source.days} />
                  {source.total === 0 ? <Hint>Clear skies here in {year}. Try another year.</Hint> : null}
                  {source.partial && source.info ? <Hint>{source.info.coverage}</Hint> : null}
                </article>
              ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
