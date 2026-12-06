"use client";

import { ArrowRight, Cpu, EyeOff, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { FAQ } from "@/lib/seo";
import { useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { Credit } from "@/components/brand/credit";
import { Mascot } from "@/components/brand/mascot";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { StickerTag } from "@/components/ui/sticker-tag";
import { isValidUsername, normalizeUsername } from "@/lib/github/username";
import { IsleScene } from "./isle-scene";
import { useLive } from "./use-live";
import { GameVignette, StoryVignette, StudioVignette } from "./vignettes";
import styles from "./landing.module.css";

type LandingProps = {
  initialUsername?: string;
  loading: boolean;
  error: string | null;
  onSubmit: (username: string) => void;
  /** Opens the AI year wrap, which needs no GitHub username. */
  onOpenAi?: () => void;
};

const EXAMPLES = ["torvalds", "gaearon", "sindresorhus", "rhrits"];

const FEATURES = [
  {
    id: "story",
    number: "01",
    title: "Watch the forecast",
    body: "A swipeable story of your year as weather: the big storm, your longest heatwave, the rainy season and the clear-sky days you took off.",
    tag: "Story",
    Vignette: StoryVignette,
  },
  {
    id: "studio",
    number: "02",
    title: "Open the studio",
    body: "Shareable cards in five sizes. Pick a palette, slap on stickers you unlocked, hide what you'd rather not show, then export a PNG or MP4.",
    tag: "Studio",
    Vignette: StudioVignette,
  },
  {
    id: "game",
    number: "03",
    title: "Chase the storm",
    body: "Run Pip down a road built from your own calendar and catch every ember. The soundtrack is generated from your year.",
    tag: "Game",
    Vignette: GameVignette,
  },
] as const;

const FORMATS = [
  { name: "Instagram Story", ratio: "9:16", w: 9, h: 16 },
  { name: "Instagram post", ratio: "4:5", w: 4, h: 5 },
  { name: "WhatsApp Status", ratio: "9:16", w: 9, h: 16 },
  { name: "Threads", ratio: "4:5", w: 4, h: 5 },
  { name: "X", ratio: "16:9", w: 16, h: 9 },
  { name: "LinkedIn", ratio: "1:1", w: 1, h: 1 },
];

const STEPS = [
  {
    title: "Request a forecast",
    body: "Type any GitHub username. No sign-in, no app to install, no tracking pixels.",
    Icon: EyeOff,
  },
  {
    title: "We read the public sky",
    body: "Only what anyone can see on the profile: the contribution calendar, public repos and their languages. Nothing is stored.",
    Icon: ShieldCheck,
  },
  {
    title: "Your device does the printing",
    body: "The story, cards, game, music and MP4 video are all rendered in your browser. The video never leaves your phone until you share it.",
    Icon: Cpu,
  },
];

export function Landing({ initialUsername = "", loading, error, onSubmit, onOpenAi }: LandingProps) {
  const [value, setValue] = useState(initialUsername);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const featuresRef = useRef<HTMLElement>(null);
  const featuresLive = useLive(featuresRef);
  const inputId = useId();
  const errorId = useId();
  const year = new Date().getFullYear();
  const message = localError ?? error;

  const submit = (raw: string) => {
    const login = normalizeUsername(raw);
    if (!login) {
      setLocalError("Write a GitHub username on the slip first.");
      inputRef.current?.focus();
      return;
    }
    if (!isValidUsername(login)) {
      setLocalError("That doesn't look like a GitHub username: letters, numbers and single hyphens, up to 39 characters.");
      inputRef.current?.focus();
      return;
    }
    setLocalError(null);
    setValue(login);
    onSubmit(login);
  };

  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!loading) submit(value);
  };

  return (
    <div className={styles.landing}>
      <a className="skip-link" href={`#${inputId}`}>
        Skip to the username field
      </a>

      <header className={["page-width", styles.masthead].join(" ")}>
        <Wordmark size={30} />
        <p className={styles.mastMeta}>
          <span>The Commit Almanac</span>
          <span className={styles.mastHide}>Vol. {year}</span>
          <span className={styles.mastHide}>Commit Isle edition</span>
        </p>
        <a className={styles.mastLink} href="#how">
          How it works
        </a>
        <Credit className={styles.mastCredit} />
      </header>

      <main>
        <section className={["page-width", styles.hero].join(" ")} aria-labelledby="hero-title">
          <div className={styles.copy}>
            <p className={["t-label", styles.kicker].join(" ")}>
              <span className={styles.kickerDot} aria-hidden="true" />
              GitHub year in review · {year} edition
            </p>
            <h1 id="hero-title" className={["t-display", styles.title].join(" ")}>
              Your GitHub Wrapped, <span className={styles.titleAccent}>read as weather.</span>
            </h1>
            <p className={styles.lede}>
              We read a public contribution calendar and print the forecast: the heatwaves, the big storm, the rainy season and the calm days. Then
              you get a story, cards to share, a video and a game made from it.
            </p>
          </div>

          <div className={styles.scene}>
            <IsleScene />
          </div>

          <div className={styles.slipArea}>
            <form className={["torn-shadow", styles.slipWrap].join(" ")} onSubmit={onFormSubmit} noValidate>
              <div className={["paper", "torn-bottom", styles.slip].join(" ")}>
                <div className={styles.slipHead}>
                  <span className="t-label">Forecast request</span>
                  <span className="t-label">No. {year}-A</span>
                </div>
                <label htmlFor={inputId} className={["t-hand", styles.slipLabel].join(" ")}>
                  Whose skies shall we read?
                </label>
                <div className={[styles.field, message ? styles.fieldError : ""].join(" ")}>
                  <span className={styles.prefix} aria-hidden="true">
                    github.com/
                  </span>
                  <input
                    ref={inputRef}
                    id={inputId}
                    name="username"
                    className={styles.input}
                    value={value}
                    onChange={(event) => {
                      setValue(event.target.value);
                      if (localError) setLocalError(null);
                    }}
                    placeholder="your-username"
                    autoComplete="username"
                    autoCapitalize="none"
                    autoCorrect="off"
                    spellCheck={false}
                    inputMode="text"
                    enterKeyHint="go"
                    maxLength={60}
                    aria-invalid={message ? true : undefined}
                    aria-describedby={message ? errorId : undefined}
                    disabled={loading}
                  />
                </div>
                <Button
                  type="submit"
                  variant="ember"
                  size="lg"
                  block
                  loading={loading}
                  loadingLabel="Reading the skies…"
                  iconRight={<ArrowRight size={20} aria-hidden="true" />}
                >
                  Read my skies
                </Button>
                {message ? (
                  <Hint id={errorId} tone="error" role="alert" className={styles.error}>
                    {message}
                  </Hint>
                ) : null}
                <div className={styles.perf} aria-hidden="true" />
                <p className={["t-label", styles.stub].join(" ")}>
                  <Lock size={12} aria-hidden="true" /> Public data only · free · no sign-in
                </p>
              </div>
            </form>

            <div className={styles.examples}>
              <p className={["t-hand", styles.examplesLabel].join(" ")}>or borrow someone&apos;s sky:</p>
              <ul className={styles.tickets}>
                {EXAMPLES.map((login, index) => (
                  <li key={login} style={{ "--r": `${[-3, 2.5, -1.5, 3][index]}deg` } as CSSProperties}>
                    <button
                      type="button"
                      className={styles.ticket}
                      disabled={loading}
                      onClick={() => {
                        setValue(login);
                        submit(login);
                      }}
                    >
                      <span className={styles.ticketNo} aria-hidden="true">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span>@{login}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {onOpenAi ? (
              <button type="button" className={styles.aiEntry} onClick={onOpenAi} disabled={loading}>
                <span className={styles.aiIcon} aria-hidden="true">
                  <Sparkles size={20} />
                </span>
                <span className={styles.aiText}>
                  <span className={styles.aiTitle}>No GitHub? Wrap your AI year</span>
                  <span className={styles.aiBody}>A few quick questions about how you worked with AI, turned into a story to share. No username needed.</span>
                </span>
                <ArrowRight size={20} aria-hidden="true" className={styles.aiGo} />
              </button>
            ) : null}
          </div>
        </section>

        <section
          ref={featuresRef}
          className={["page-width", styles.section].join(" ")}
          aria-labelledby="inside-title"
          data-anim={featuresLive ? "running" : "paused"}
        >
          <div className={styles.sectionHead}>
            <p className="t-label">§ 2 · Contents</p>
            <h2 id="inside-title" className={["t-display", styles.sectionTitle].join(" ")}>
              Inside this year&apos;s almanac
            </h2>
          </div>
          <ol className={styles.features}>
            {FEATURES.map(({ id, number, title, body, tag, Vignette }, index) => (
              <li key={id} className={styles.feature} style={{ "--tilt": `${[-0.8, 0.6, -0.4][index]}deg` } as CSSProperties}>
                <span className={["tape", styles.featureTape].join(" ")} aria-hidden="true" />
                <div className={styles.featureArt}>
                  <Vignette />
                </div>
                <div className={styles.featureText}>
                  <p className={styles.featureMeta}>
                    <span className="t-numeral">{number}</span>
                    <StickerTag tone={(["ember", "pink", "sun"] as const)[index]} size="sm" rotate={[-4, 3, -2][index]}>
                      {tag}
                    </StickerTag>
                  </p>
                  <h3 className={["t-display", styles.featureTitle].join(" ")}>{title}</h3>
                  <p className={styles.featureBody}>{body}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>

        <section className={["page-width", styles.section].join(" ")} aria-labelledby="formats-title">
          <div className={styles.sectionHead}>
            <p className="t-label">§ 3 · Distribution</p>
            <h2 id="formats-title" className={["t-display", styles.sectionTitle].join(" ")}>
              Pin it anywhere
            </h2>
            <p className={styles.sectionLede}>Every card exports at the exact size each app wants, as a PNG or a short MP4 with music.</p>
          </div>
          <ul className={styles.formats}>
            {FORMATS.map((format, index) => (
              <li key={format.name} className={styles.format}>
                <span
                  className={styles.frame}
                  style={
                    {
                      width: `${(format.w / Math.max(format.w, format.h)) * 104}px`,
                      height: `${(format.h / Math.max(format.w, format.h)) * 104}px`,
                      "--fill": `var(--heat-${(index % 4) + 1})`,
                    } as CSSProperties
                  }
                  aria-hidden="true"
                >
                  <span className={styles.frameStrip} />
                </span>
                <span className={styles.formatName}>{format.name}</span>
                <span className="t-label">{format.ratio}</span>
              </li>
            ))}
          </ul>
        </section>

        <section id="how" className={["page-width", styles.section, styles.how].join(" ")} aria-labelledby="how-title">
          <div className={styles.sectionHead}>
            <p className="t-label">§ 4 · Methods &amp; privacy</p>
            <h2 id="how-title" className={["t-display", styles.sectionTitle].join(" ")}>
              How the forecast is made
            </h2>
          </div>
          <div className={styles.howGrid}>
            <ol className={["paper", "torn-both", styles.steps].join(" ")}>
              {STEPS.map(({ title, body, Icon }, index) => (
                <li key={title} className={styles.step}>
                  <span className={["t-numeral", styles.stepNo].join(" ")}>{index + 1}</span>
                  <div>
                    <h3 className={styles.stepTitle}>
                      <Icon size={18} aria-hidden="true" /> {title}
                    </h3>
                    <p className={styles.stepBody}>{body}</p>
                  </div>
                </li>
              ))}
            </ol>
            <aside className={styles.noteWrap} aria-label="A note from Mote">
              <div className={["fire-glow", styles.noteFire].join(" ")} aria-hidden="true" />
              <div className={["glass", styles.note].join(" ")}>
                <Mascot id="mote" pose="happy" size={72} />
                <p className={["t-hand", styles.noteText].join(" ")}>
                  Private contributions only show up if their owner chose to show them on their profile.
                </p>
                <p className={styles.noteSmall}>
                  Zero-contribution days are clear skies, not failures. Rest is part of the climate.
                </p>
              </div>
            </aside>
          </div>
        </section>

        <section id="faq" className={["page-width", styles.section].join(" ")} aria-labelledby="faq-title">
          <div className={styles.sectionHead}>
            <p className="t-label">§ 5 · Questions</p>
            <h2 id="faq-title" className={["t-display", styles.sectionTitle].join(" ")}>
              GitHub Wrapped, answered
            </h2>
          </div>
          <div className={styles.faq}>
            {FAQ.map(({ q, a }) => (
              <details key={q} className={styles.faqItem}>
                <summary className={styles.faqQ}>{q}</summary>
                <p className={styles.faqA}>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </main>

      <footer className={["page-width", styles.footer].join(" ")}>
        <Wordmark size={22} tagline />
        <p className={styles.credit}>
          Built by Hritik Raj ·{" "}
          <a href="https://github.com/rhrits" target="_blank" rel="noopener noreferrer">
            @rhrits
          </a>
        </p>
        <p className={styles.fine}>Independent project, not affiliated with GitHub. Printed on Commit Isle, {year}.</p>
      </footer>
    </div>
  );
}
