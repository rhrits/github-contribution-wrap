"use client";

import { ArrowRight, AtSign, Cpu, Gamepad2, Lock, ShieldCheck, Sparkles } from "lucide-react";
import { FAQ } from "@/lib/seo";
import { useId, useRef, useState, type CSSProperties, type FormEvent } from "react";
import { AccountPanel, type AuthUi } from "@/components/auth/account";
import { Credit } from "@/components/brand/credit";
import { Wordmark } from "@/components/brand/wordmark";
import { Button } from "@/components/ui/button";
import { Hint } from "@/components/ui/hint";
import { StickerTag } from "@/components/ui/sticker-tag";
import { isValidUsername, normalizeUsername } from "@/lib/github/username";
import { GitGtaArt } from "./git-gta-art";
import { IsleScene } from "./isle-scene";
import { useLive, useReducedMotion } from "./use-live";
import { StoryVignette, StudioVignette } from "./vignettes";
import styles from "./landing.module.css";

type LandingProps = {
  initialUsername?: string;
  loading: boolean;
  error: string | null;
  onSubmit: (username: string) => void;
  /** Opens the AI year wrap, which needs no GitHub username. */
  onOpenAi?: () => void;
  /** Loads a username and goes straight into Git GTA. Falls back to `onSubmit` when not wired. */
  onPlayGame?: (username: string) => void;
  /** Optional GitHub sign-in; absent when the site has none configured. */
  auth?: AuthUi;
};

const EXAMPLES = ["torvalds", "gaearon", "sindresorhus", "rhrits"];

const FEATURES = [
  { id: "story", title: "The story", body: "Your year as swipeable weather.", tag: "Story" },
  { id: "studio", title: "The studio", body: "Share cards as PNG or MP4.", tag: "Studio" },
  { id: "sizes", title: "Every size", body: "Instagram, WhatsApp, Threads, X, LinkedIn.", tag: "Share" },
] as const;

const FORMATS = [
  { ratio: "9:16", w: 9, h: 16 },
  { ratio: "4:5", w: 4, h: 5 },
  { ratio: "1:1", w: 1, h: 1 },
  { ratio: "16:9", w: 16, h: 9 },
];

const STEPS = [
  { title: "Type any GitHub username.", Icon: AtSign },
  { title: "We read the public calendar.", Icon: ShieldCheck },
  { title: "Your browser makes everything.", Icon: Cpu },
];

const GTA_CHIPS = ["Open world", "Enter repos", "Walk or drive"];

/** Format frames for the "Every size" card. */
function SizesVignette() {
  return (
    <div className={styles.sizes} aria-hidden="true">
      {FORMATS.map((format, index) => (
        <span key={format.ratio} className={styles.size}>
          <span
            className={styles.frame}
            style={
              {
                width: `${(format.w / Math.max(format.w, format.h)) * 88}px`,
                height: `${(format.h / Math.max(format.w, format.h)) * 88}px`,
                "--fill": `var(--heat-${index + 1})`,
              } as CSSProperties
            }
          >
            <span className={styles.frameStrip} />
          </span>
          <span className="t-label">{format.ratio}</span>
        </span>
      ))}
    </div>
  );
}

const VIGNETTES = { story: StoryVignette, studio: StudioVignette, sizes: SizesVignette };

export function Landing({ initialUsername = "", loading, error, onSubmit, onOpenAi, onPlayGame, auth }: LandingProps) {
  const [value, setValue] = useState(initialUsername);
  const [localError, setLocalError] = useState<string | null>(null);
  /** The visitor pressed "Play Git GTA" before typing a username. */
  const [wantsGame, setWantsGame] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const featuresRef = useRef<HTMLElement>(null);
  const featuresLive = useLive(featuresRef);
  const gtaRef = useRef<HTMLElement>(null);
  const gtaLive = useLive(gtaRef);
  const reducedMotion = useReducedMotion();
  const inputId = useId();
  const errorId = useId();
  const gtaHintId = useId();
  const year = new Date().getFullYear();
  const message = localError ?? error;
  const typedLogin = normalizeUsername(value);
  const playLogin = isValidUsername(typedLogin) ? typedLogin : "";

  const submit = (raw: string, game = wantsGame) => {
    const login = normalizeUsername(raw);
    if (!login) {
      setLocalError("Enter a GitHub username first.");
      inputRef.current?.focus();
      return;
    }
    if (!isValidUsername(login)) {
      setLocalError("Not a GitHub username: letters, numbers and single hyphens only.");
      inputRef.current?.focus();
      return;
    }
    setLocalError(null);
    setValue(login);
    if (game && onPlayGame) onPlayGame(login);
    else onSubmit(login);
  };

  const onFormSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!loading) submit(value);
  };

  const playGta = () => {
    if (loading) return;
    if (playLogin) {
      submit(playLogin, true);
      return;
    }
    setWantsGame(true);
    setLocalError(null);
    const input = inputRef.current;
    if (!input) return;
    input.scrollIntoView({ block: "center", behavior: reducedMotion ? "auto" : "smooth" });
    input.focus({ preventScroll: true });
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
              GitHub year in review · {year}
            </p>
            <h1 id="hero-title" className={["t-display", styles.title].join(" ")}>
              Your GitHub Wrapped, <span className={styles.titleAccent}>read as weather.</span>
            </h1>
            <p className={styles.lede}>Type a username. Get a story, share cards, a video and a game.</p>
          </div>

          <div className={styles.scene}>
            <IsleScene />
          </div>

          <div className={styles.slipArea}>
            <form className={["torn-shadow", styles.slipWrap].join(" ")} onSubmit={onFormSubmit} noValidate>
              <div className={["paper", "torn-bottom", styles.slip].join(" ")}>
                <label htmlFor={inputId} className={["t-hand", styles.slipLabel].join(" ")}>
                  Whose skies?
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
                    aria-describedby={message ? errorId : wantsGame ? gtaHintId : undefined}
                    disabled={loading}
                  />
                </div>
                {wantsGame && !message ? (
                  <Hint id={gtaHintId} tone="ember" role="status" icon={<Gamepad2 size={16} aria-hidden="true" />} className={styles.error}>
                    Enter a username to play
                  </Hint>
                ) : null}
                <Button
                  type="submit"
                  variant="ember"
                  size="lg"
                  block
                  loading={loading}
                  loadingLabel="Reading the skies…"
                  iconRight={<ArrowRight size={20} aria-hidden="true" />}
                >
                  {wantsGame ? "Play Git GTA" : "Read my skies"}
                </Button>
                {message ? (
                  <Hint id={errorId} tone="error" role="alert" className={styles.error}>
                    {message}
                  </Hint>
                ) : null}
                <div className={styles.perf} aria-hidden="true" />
                <p className={["t-label", styles.stub].join(" ")}>
                  <Lock size={12} aria-hidden="true" /> {auth ? "Public data only · sign-in optional" : "Public data only · no sign-in"}
                </p>
              </div>
            </form>

            <div className={styles.examples}>
              <p className={["t-hand", styles.examplesLabel].join(" ")}>or try:</p>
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
                <span className={styles.aiTitle}>No GitHub? Wrap your AI year</span>
                <ArrowRight size={20} aria-hidden="true" className={styles.aiGo} />
              </button>
            ) : null}

            {auth ? (
              <AccountPanel
                auth={auth}
                className={styles.account}
                onOpenMine={(login) => {
                  setValue(login);
                  submit(login, false);
                }}
              />
            ) : null}
          </div>

          <section
            ref={gtaRef}
            className={styles.gta}
            aria-labelledby="gta-title"
            data-anim={gtaLive ? "running" : "paused"}
          >
            <div className={styles.gtaPanel}>
              <GitGtaArt className={styles.gtaArt} />
              <div className={styles.gtaText}>
                <p className={styles.gtaKicker}>
                  <span className={styles.gtaNew}>New</span> Open-world game
                </p>
                <h2 id="gta-title" className={styles.gtaTitle}>
                  Git GTA
                </h2>
                <p className={styles.gtaLine}>Drive your commit city. Visit 100,000+ repos and 50,000+ developers.</p>
                <ul className={styles.gtaChips}>
                  {GTA_CHIPS.map((chip) => (
                    <li key={chip}>{chip}</li>
                  ))}
                </ul>
                <button type="button" className={styles.gtaCta} onClick={playGta} disabled={loading}>
                  <Gamepad2 size={22} aria-hidden="true" />
                  <span className={styles.gtaCtaLabel}>{playLogin ? `Play as @${playLogin}` : "Play Git GTA"}</span>
                  <ArrowRight size={20} aria-hidden="true" />
                </button>
                {playLogin ? null : (
                  <p className={styles.gtaHint} data-on={wantsGame || undefined}>
                    Enter a username to play
                  </p>
                )}
              </div>
            </div>
          </section>
        </section>

        <section
          ref={featuresRef}
          className={["page-width", styles.section].join(" ")}
          aria-labelledby="inside-title"
          data-anim={featuresLive ? "running" : "paused"}
        >
          <h2 id="inside-title" className={["t-display", styles.sectionTitle].join(" ")}>
            Also inside
          </h2>
          <ol className={styles.features}>
            {FEATURES.map(({ id, title, body, tag }, index) => {
              const Vignette = VIGNETTES[id];
              return (
                <li key={id} className={styles.feature} style={{ "--tilt": `${[-0.8, 0.6, -0.4][index]}deg` } as CSSProperties}>
                  <span className={["tape", styles.featureTape].join(" ")} aria-hidden="true" />
                  <div className={styles.featureArt}>
                    <Vignette />
                  </div>
                  <div className={styles.featureText}>
                    <StickerTag tone={(["ember", "pink", "sun"] as const)[index]} size="sm" rotate={[-4, 3, -2][index]}>
                      {tag}
                    </StickerTag>
                    <h3 className={["t-display", styles.featureTitle].join(" ")}>{title}</h3>
                    <p className={styles.featureBody}>{body}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </section>

        <section id="how" className={["page-width", styles.section].join(" ")} aria-labelledby="how-title">
          <h2 id="how-title" className={["t-display", styles.sectionTitle].join(" ")}>
            How it works
          </h2>
          <ol className={styles.steps}>
            {STEPS.map(({ title, Icon }, index) => (
              <li key={title} className={styles.step}>
                <span className={["t-numeral", styles.stepNo].join(" ")}>{index + 1}</span>
                <span className={styles.stepTitle}>
                  <Icon size={18} aria-hidden="true" /> {title}
                </span>
              </li>
            ))}
          </ol>
          <p className={styles.privacy}>
            <Lock size={14} aria-hidden="true" />{" "}
            {auth
              ? "Public data unless you sign in. Sign-in is optional, and nothing is stored on our servers."
              : "Public data only. No sign-in, nothing stored."}
          </p>
        </section>

        <section id="faq" className={["page-width", styles.section].join(" ")} aria-labelledby="faq-title">
          <h2 id="faq-title" className={["t-display", styles.sectionTitle].join(" ")}>
            GitHub Wrapped, answered
          </h2>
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
        <p className={styles.fine}>Not affiliated with GitHub.</p>
      </footer>
    </div>
  );
}
