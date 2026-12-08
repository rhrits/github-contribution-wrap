"use client";

import { ArrowRight, Check, Clapperboard, Gamepad2, RotateCcw, Sparkles, WandSparkles } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { AccountPanel, type AuthUi } from "@/components/auth/account";
import { Mascot, type MascotId, type MascotPose } from "@/components/brand/mascot";
import { Credit } from "@/components/brand/credit";
import { Wordmark } from "@/components/brand/wordmark";
import { GitGtaArt } from "@/components/landing/git-gta-art";
import { GuideCoach } from "@/components/onboarding/guide-coach";
import { GUIDE_ORDER, type Guide, type GuideStep } from "@/components/onboarding/guide-store";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { Segmented } from "@/components/ui/segmented";
import { StickerTag } from "@/components/ui/sticker-tag";
import { Swatch } from "@/components/ui/swatch";
import { HeatPicker, heatName } from "@/components/ui/heat-picker";
import { useTilt } from "@/components/ui/use-tilt";
import { PALETTES, type Palette } from "@/engine/palettes";
import { avatarProxyUrl } from "@/lib/github/avatar";
import { compactNumber, formatDay } from "@/lib/wrap/stats";
import type { AllTimeStats, WrapData, YearStats } from "@/lib/wrap/types";
import styles from "./hub.module.css";

const HubDownloads = dynamic(() => import("./hub-downloads").then((m) => m.HubDownloads), { ssr: false });
const PlatformsSection = dynamic(() => import("@/components/platforms/platforms-section").then((m) => m.PlatformsSection), { ssr: false });

/** Eases a number up from zero whenever the target changes. */
function useCountUp(target: number, ms = 900) {
  const [value, setValue] = useState(target);
  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / ms);
      setValue(Math.round(target * (1 - (1 - p) ** 4)));
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return value;
}

type HubMode = "story" | "game" | "studio" | "ai";

type HubProps = {
  data: WrapData;
  yearIndex: number | "all";
  onYearChange: (yearIndex: number | "all") => void;
  palette: Palette;
  onPaletteChange: (id: string) => void;
  onPick: (mode: HubMode) => void;
  guide: Guide;
  onReset: () => void;
  /** Optional GitHub sign-in; absent when the site has none configured. */
  auth?: AuthUi;
};

const MASCOTS: MascotId[] = ["pip", "ember", "sprout", "mote"];

function asMascot(id: string | undefined): MascotId {
  return MASCOTS.includes(id as MascotId) ? (id as MascotId) : "pip";
}

function fmt(value: number) {
  return value.toLocaleString("en-US");
}

type Summary = {
  heading: string;
  total: number;
  totalLabel: string;
  persona: { name: string; line: string; mascot: MascotId };
  facts: { label: string; value: string; note?: string; meter?: number }[];
};

function yearSummary(stats: YearStats): Summary {
  const streak = stats.longestStreak.length;
  return {
    heading: `${stats.year} forecast`,
    total: stats.total,
    totalLabel: stats.inProgress ? `contributions in ${stats.year}, so far` : `contributions in ${stats.year}`,
    persona: { name: stats.persona.name, line: stats.persona.line, mascot: asMascot(stats.persona.mascot) },
    facts: [
      {
        label: "Storm rating",
        value: stats.power.name,
        note: `Category ${stats.power.rank} of ${stats.power.of}`,
        meter: (stats.power.rank - 1 + stats.power.progress) / stats.power.of,
      },
      { label: "Longest heatwave", value: `${fmt(streak)} ${streak === 1 ? "day" : "days"}`, note: streak ? "in a row" : "a calm year" },
      {
        label: "Rainy season",
        value: stats.bestMonth && stats.bestMonth.total > 0 ? stats.bestMonth.label : "Clear all year",
        note: stats.bestMonth && stats.bestMonth.total > 0 ? `${fmt(stats.bestMonth.total)} contributions` : undefined,
      },
      {
        label: "Weather days",
        value: fmt(stats.activeDays),
        note: `${Math.round(stats.activeShare * 100)}% of ${fmt(stats.elapsedDays)} days`,
      },
    ],
  };
}

function allTimeSummary(all: AllTimeStats, years: YearStats[]): Summary {
  const best = years.find((year) => year.year === all.bestYear?.year) ?? years[0];
  const busiest = all.busiestDay;
  return {
    heading: "All-time record",
    total: all.total,
    totalLabel: all.firstYear ? `contributions since ${all.firstYear}` : "contributions on record",
    persona: {
      name: best ? `${best.persona.name} climate` : "Four Seasons",
      line: `${all.yearsActive} ${all.yearsActive === 1 ? "year" : "years"} of weather on Commit Isle.`,
      mascot: asMascot(best?.persona.mascot),
    },
    facts: [
      { label: "Best year", value: all.bestYear ? String(all.bestYear.year) : "Still forming", note: all.bestYear ? `${fmt(all.bestYear.total)} contributions` : undefined },
      {
        label: "Longest heatwave",
        value: `${fmt(all.longestStreak.length)} ${all.longestStreak.length === 1 ? "day" : "days"}`,
        note: all.longestStreak.start ? `from ${formatDay(all.longestStreak.start, { month: "short", day: "numeric", year: "numeric" })}` : undefined,
      },
      {
        label: "Biggest storm",
        value: busiest && busiest.count > 0 ? formatDay(busiest.date, { month: "short", day: "numeric", year: "numeric" }) : "None yet",
        note: busiest && busiest.count > 0 ? `${fmt(busiest.count)} in one day` : undefined,
      },
      { label: "Stormiest weekday", value: all.bestWeekday?.label ?? "None yet", note: `${fmt(all.activeDays)} weather days` },
    ],
  };
}

/** The almanac page for a loaded profile: identity, season picker, forecast summary and the modes. */
export function Hub({ data, yearIndex, onYearChange, palette, onPaletteChange, onPick, guide, onReset, auth }: HubProps) {
  const { user } = data.payload;
  const isAll = yearIndex === "all";
  const stats = isAll ? null : data.years[yearIndex] ?? data.years[0] ?? null;
  const summary = stats ? yearSummary(stats) : allTimeSummary(data.allTime, data.years);
  const displayName = user.name?.trim() || user.login;
  const joined = user.createdAt ? new Date(user.createdAt).getUTCFullYear() : null;
  const pose: MascotPose = summary.total === 0 ? "sleepy" : summary.total > 500 ? "cheer" : "happy";

  const shownTotal = useCountUp(summary.total);
  const tilt = useTilt<HTMLDivElement>(3);
  const stepOf = (mode: GuideStep) => ({ step: GUIDE_ORDER.indexOf(mode) + 1, done: guide.state.done.includes(mode) });

  const yearOptions = [
    ...data.years.map((year, index) => ({ value: index as number | "all", label: String(year.year) })),
    { value: "all" as number | "all", label: "All time" },
  ];

  return (
    <div className={styles.hub}>
      <header className={["page-width", styles.bar].join(" ")}>
        <Wordmark size={26} />
        <Credit className={styles.barCredit} />
        <Button variant="ghost" size="sm" className={styles.barReset} icon={<RotateCcw size={16} aria-hidden="true" />} onClick={onReset}>
          Try another username
        </Button>
      </header>

      <main className={["page-width", styles.spread].join(" ")}>
        <section className={styles.left} aria-labelledby="hub-name">
          <div className={styles.identityBlock}>
            <p className={["t-label", styles.entry].join(" ")}>Almanac entry · Commit Isle</p>
            <div className={styles.identity}>
              <div className={styles.polaroid}>
                <span className={["tape", styles.polaroidTape].join(" ")} aria-hidden="true" />
                {/* eslint-disable-next-line @next/next/no-img-element -- same-origin proxied avatar, sized by CSS */}
                <img
                  src={avatarProxyUrl(user.avatarUrl, 192)}
                  alt={`${user.login}'s avatar`}
                  width={96}
                  height={96}
                  className={styles.avatar}
                  decoding="async"
                />
              </div>
              <div className={styles.who}>
                <h1 id="hub-name" className={["t-display", styles.name].join(" ")}>
                  {displayName}
                </h1>
                <p className={styles.handle}>
                  <a href={user.htmlUrl} target="_blank" rel="noopener noreferrer">
                    @{user.login}
                  </a>
                </p>
                {joined || user.location ? (
                  <p className={styles.meta}>
                    {joined ? <span>On GitHub since {joined}</span> : null}
                    {user.location ? <span>{user.location}</span> : null}
                  </p>
                ) : null}
              </div>
            </div>
          </div>

          <div className={styles.controls}>
            <div className={styles.control}>
              <span className="t-label">Season</span>
              <Segmented
                label="Choose a year"
                options={yearOptions}
                value={yearIndex}
                onChange={onYearChange}
                scroll
              />
            </div>

            <div className={styles.control}>
              <span className="t-label">
                Ink set · <span className={styles.paletteName}>{palette.name}</span>
              </span>
              <div className={styles.swatches} role="group" aria-label="Palette">
                {PALETTES.map((option) => (
                  <Swatch key={option.id} palette={option} selected={option.id === palette.id} onSelect={onPaletteChange} size={36} />
                ))}
              </div>
            </div>

            <div className={styles.control}>
              <span className="t-label">
                Heatmap colour · <span className={styles.paletteName}>{heatName(palette)}</span>
              </span>
              <HeatPicker palette={palette} />
            </div>

            {auth ? (
              <div className={styles.control}>
                <span className="t-label">Private activity · optional</span>
                <AccountPanel auth={auth} wrapLogin={user.login} privateActivity={data.payload.privateActivity} year={stats?.year} />
              </div>
            ) : null}

            <div className={styles.stickers}>
              {stats?.stickers.slice(0, 3).map((sticker, index) => (
                <StickerTag key={sticker.id} tone={(["pink", "sun", "blue"] as const)[index]} rotate={[-5, 3, -2][index]} size="sm">
                  {sticker.label}
                </StickerTag>
              ))}
              {stats && stats.stickers.length > 3 ? (
                <span className={styles.moreStickers}>+{stats.stickers.length - 3} stickers in the studio</span>
              ) : null}
            </div>
          </div>
        </section>

        <section className={styles.right} aria-labelledby="hub-forecast">
          <div className={styles.lantern} {...tilt}>
            <div className={["fire-glow", styles.fire].join(" ")} aria-hidden="true" />
            <div className={["glass", styles.pane].join(" ")}>
              <div className={styles.paneHead}>
                <h2 id="hub-forecast" className="t-label">
                  {summary.heading}
                </h2>
                <span className="t-label" aria-hidden="true">
                  ✦ Commit Isle
                </span>
              </div>
              <p className={styles.totalRow}>
                <span className={["t-numeral", styles.total].join(" ")}>{compactNumber(shownTotal)}</span>
                <span className={styles.totalLabel}>{summary.totalLabel}</span>
              </p>
              <div className={styles.persona}>
                <Mascot id={summary.persona.mascot} pose={pose} size={92} className={styles.personaMascot} />
                <div>
                  <p className="t-label">Climate type</p>
                  <p className={["t-display", styles.personaName].join(" ")}>{summary.persona.name}</p>
                  <p className={["t-hand", styles.personaLine].join(" ")}>{summary.persona.line}</p>
                </div>
              </div>
              {stats ? <YearStrip key={stats.year} stats={stats} /> : <YearsBars all={data.allTime} />}
            </div>
          </div>

          <div className={styles.guideSlot}>
            <GuideCoach guide={guide} onStart={onPick} />
          </div>

          <HubDownloads data={data} yearIndex={yearIndex} palette={palette} />

          <dl className={styles.facts}>
            {summary.facts.map((fact) => (
              <div key={fact.label} className={styles.fact}>
                <dt className="t-label">{fact.label}</dt>
                <dd>
                  <span className={styles.factValue}>{fact.value}</span>
                  {fact.note ? <span className={styles.factNote}>{fact.note}</span> : null}
                  {fact.meter !== undefined ? (
                    <span className={styles.meter} aria-hidden="true">
                      <span style={{ width: `${Math.round(fact.meter * 100)}%` }} />
                    </span>
                  ) : null}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <section className={styles.modes} aria-label="What to open">
          <GtaCard {...stepOf("game")} year={stats?.year} disabled={isAll} onClick={() => onPick("game")} />
          <ModeCard
            tone="story"
            {...stepOf("story")}
            title="Watch the forecast"
            body="Your year as a one-minute weather story."
            icon={<Clapperboard size={22} aria-hidden="true" />}
            mascot="ember"
            onClick={() => onPick("story")}
          />
          <ModeCard
            tone="studio"
            {...stepOf("studio")}
            title="Open the studio"
            body="Cards and stickers. Export PNG or MP4."
            icon={<WandSparkles size={22} aria-hidden="true" />}
            mascot="sprout"
            onClick={() => onPick("studio")}
          />
          <ModeCard
            tone="ai"
            title="Your AI year"
            body="Quick questions, turned into a shareable story."
            icon={<Sparkles size={22} aria-hidden="true" />}
            mascot="mote"
            onClick={() => onPick("ai")}
          />
        </section>
      </main>

      <div className={["page-width", styles.platforms].join(" ")}>
        <PlatformsSection data={data} palette={palette} />
      </div>

      <footer className={["page-width", styles.foot].join(" ")}>
        <Hint>
          {data.payload.privateActivity ? "Read with your private counts on " : "Read from the public calendar on "}
          {formatDay(data.payload.fetchedAt.slice(0, 10), { month: "long", day: "numeric", year: "numeric" })}.
          {data.payload.privateActivity ? " Private counts are never cached or stored." : ""}
        </Hint>
        <div className={styles.footLinks}>
          {guide.state.hidden ? (
            <button type="button" className={styles.footLink} onClick={guide.show}>
              Show the guide
            </button>
          ) : null}
          <Credit />
        </div>
      </footer>
    </div>
  );
}

function StepBadge({ step, done }: { step?: number; done: boolean }) {
  if (!step) return <span className={styles.modeStep}>New</span>;
  return (
    <span className={[styles.modeStep, done ? styles.modeStepDone : ""].join(" ")}>
      {done ? <Check size={12} strokeWidth={3.5} aria-hidden="true" /> : null}
      Step {step}
      {done ? " · done" : ""}
    </span>
  );
}

/** The headline mode: a full-width night-city card that opens Git GTA. */
function GtaCard({ step, done, year, disabled, onClick }: { step: number; done: boolean; year?: number; disabled: boolean; onClick: () => void }) {
  return (
    <button type="button" className={styles.gta} onClick={onClick} disabled={disabled}>
      <GitGtaArt className={styles.gtaArt} />
      <span className={styles.gtaText}>
        <span className={styles.gtaMeta}>
          <StepBadge step={step} done={done} />
          <span className={styles.gtaSub}>Chase the storm</span>
        </span>
        <span className={styles.gtaTitle}>Git GTA</span>
        <span className={styles.gtaBody}>{disabled ? "Pick a single year to play." : `Drive a city paved with your ${year ?? "year"}.`}</span>
        <span className={styles.gtaPlay}>
          <Gamepad2 size={20} aria-hidden="true" />
          Play Git GTA
          <ArrowRight size={18} aria-hidden="true" />
        </span>
      </span>
    </button>
  );
}

function ModeCard({
  tone,
  title,
  body,
  icon,
  mascot,
  step,
  done = false,
  disabled = false,
  onClick,
}: {
  tone: "story" | "studio" | "ai";
  title: string;
  body: string;
  icon: ReactNode;
  mascot: MascotId;
  /** Position in the guide (1-3), when this mode is part of it. */
  step?: number;
  done?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  const tilt = useTilt<HTMLButtonElement>(6);
  return (
    <button type="button" className={[styles.mode, styles[tone]].join(" ")} onClick={onClick} disabled={disabled} {...tilt}>
      <span className={["tape", styles.modeTape].join(" ")} aria-hidden="true" />
      <span className={styles.modeIcon}>{icon}</span>
      <span className={styles.modeText}>
        <StepBadge step={step} done={done} />
        <span className={["t-display", styles.modeTitle].join(" ")}>{title}</span>
        <span className={styles.modeBody}>{body}</span>
      </span>
      <span className={styles.modeGo} aria-hidden="true">
        <ArrowRight size={22} />
      </span>
      <Mascot id={mascot} pose={disabled ? "sleepy" : "idle"} size={78} className={styles.modeMascot} />
    </button>
  );
}

const CELL = 11;
const GAP = 2;

function YearStrip({ stats }: { stats: YearStats }) {
  const width = stats.weeks.length * (CELL + GAP) - GAP;
  const height = 7 * (CELL + GAP) - GAP;
  return (
    <figure className={styles.strip}>
      <svg viewBox={`0 0 ${width} ${height}`} className={styles.stripSvg} role="img" aria-label={`Contribution calendar for ${stats.year}`}>
        {stats.weeks.map((week, x) =>
          week.map((day, y) =>
            day ? (
              <rect
                key={day.date}
                x={x * (CELL + GAP)}
                y={y * (CELL + GAP)}
                width={CELL}
                height={CELL}
                rx={2.5}
                className={styles.cell}
                style={{ fill: `var(--heat-${Math.max(0, Math.min(4, day.level))})`, animationDelay: `${x * 9 + y * 12}ms` } as CSSProperties}
              >
                <title>{`${day.count} ${day.count === 1 ? "contribution" : "contributions"} on ${formatDay(day.date, { month: "short", day: "numeric", year: "numeric" })}`}</title>
              </rect>
            ) : null,
          ),
        )}
      </svg>
      <figcaption className={styles.stripKey} aria-hidden="true">
        <span>Clear</span>
        {[0, 1, 2, 3, 4].map((level) => (
          <i key={level} style={{ background: `var(--heat-${level})` }} />
        ))}
        <span>Thunder</span>
      </figcaption>
    </figure>
  );
}

function YearsBars({ all }: { all: AllTimeStats }) {
  const max = Math.max(1, ...all.perYear.map((year) => year.total));
  const years = all.perYear.slice(-12);
  return (
    <figure className={styles.bars} role="img" aria-label="Contributions per year">
      {years.map((year) => {
        const share = year.total / max;
        const level = year.total === 0 ? 0 : Math.max(1, Math.ceil(share * 4));
        return (
          <span key={year.year} className={styles.barCol}>
            <span className={styles.yearBar} style={{ height: `${Math.max(4, share * 100)}%`, background: `var(--heat-${level})` }} />
            <span className={styles.barYear}>&apos;{String(year.year).slice(2)}</span>
          </span>
        );
      })}
    </figure>
  );
}
