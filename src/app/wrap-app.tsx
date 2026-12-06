"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Landing } from "@/components/landing/landing";
import { ForecastLoader } from "@/components/landing/forecast-loader";
import { Hub } from "@/components/hub/hub";
import { GuideIntro } from "@/components/onboarding/guide-intro";
import { useGuide } from "@/components/onboarding/guide-store";
import { Toaster } from "@/components/ui";
import { DEFAULT_PALETTE, paletteById, withHeat } from "@/engine/palettes";
import { useHeatId } from "@/lib/studio/heat";
import { isValidUsername, normalizeUsername } from "@/lib/github/username";
import { buildWrapData } from "@/lib/wrap/stats";
import type { WrapData, WrapPayload } from "@/lib/wrap/types";
import type { RunResult } from "@/game/types";

const StoryPlayer = dynamic(() => import("@/components/story/story-player").then((m) => m.StoryPlayer), { ssr: false });
const Studio = dynamic(() => import("@/components/studio/studio").then((m) => m.Studio), { ssr: false });
const GameLauncher = dynamic(() => import("@/components/game/game-launcher").then((m) => m.GameLauncher), { ssr: false });
const AiWrap = dynamic(() => import("@/components/ai-wrap/ai-wrap").then((m) => m.AiWrap), { ssr: false });

type Mode = "hub" | "story" | "game" | "studio" | "ai";
export type YearSelection = number | "all";

const PALETTE_KEY = "wrap:palette";

export function WrapApp({ initialUsername = "" }: { initialUsername?: string }) {
  const [data, setData] = useState<WrapData | null>(null);
  const [pendingLogin, setPendingLogin] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("hub");
  const [yearIndex, setYearIndex] = useState<YearSelection>(0);
  const [paletteId, setPaletteId] = useState(DEFAULT_PALETTE.id);
  const [studioCard, setStudioCard] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const requestId = useRef(0);
  const booted = useRef(false);

  const login = data?.payload.user.login ?? null;
  const guide = useGuide(login);
  const completeStep = guide.complete;

  const heatId = useHeatId();
  const palette = useMemo(() => withHeat(paletteById(paletteId), heatId), [paletteId, heatId]);
  // The UI reads heat colours from CSS tokens; mirror the chosen scheme onto them.
  const heatVars = useMemo(
    () => Object.fromEntries(palette.heat.map((color, level) => [`--heat-${level}`, color])) as React.CSSProperties,
    [palette],
  );

  const load = useCallback(async (raw: string, then: "hub" | "game" = "hub") => {
    const login = normalizeUsername(raw);
    if (!isValidUsername(login)) {
      setError("That does not look like a GitHub username.");
      return;
    }
    const id = ++requestId.current;
    setError(null);
    setPendingLogin(login);
    try {
      const response = await fetch(`/api/github/contributions?username=${encodeURIComponent(login)}`);
      const body = (await response.json().catch(() => null)) as (WrapPayload & { error?: string }) | null;
      if (id !== requestId.current) return;
      if (!response.ok || !body || body.error) throw new Error(body?.error || "Could not read the skies for that user.");
      const next = buildWrapData(body);
      if (!next.years.length) throw new Error("No public contribution calendar found for that user.");
      setData(next);
      setYearIndex(0);
      setMode(then);
      setRunResult(null);
      const url = new URL(window.location.href);
      url.searchParams.set("u", next.payload.user.login);
      window.history.replaceState(null, "", url);
    } catch (cause) {
      if (id !== requestId.current) return;
      setData(null);
      setError(cause instanceof Error ? cause.message : "Could not read the skies for that user.");
    } finally {
      if (id === requestId.current) setPendingLogin(null);
    }
  }, []);

  useEffect(() => {
    if (booted.current) return;
    booted.current = true;
    const stored = window.localStorage.getItem(PALETTE_KEY);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time restore of a persisted preference
    if (stored) setPaletteId(paletteById(stored).id);
    if (initialUsername) void load(initialUsername);
  }, [initialUsername, load]);

  const changePalette = useCallback((id: string) => {
    setPaletteId(paletteById(id).id);
    window.localStorage.setItem(PALETTE_KEY, id);
  }, []);

  const reset = useCallback(() => {
    requestId.current += 1;
    setData(null);
    setError(null);
    setMode("hub");
    const url = new URL(window.location.href);
    url.searchParams.delete("u");
    window.history.replaceState(null, "", url);
  }, []);

  const openStudio = useCallback(
    (cardId?: string) => {
      completeStep("studio");
      setStudioCard(cardId ?? null);
      setMode("studio");
    },
    [completeStep],
  );

  /** Every way into a mode goes through here so the guide can tick it off. */
  const pick = useCallback(
    (next: Exclude<Mode, "hub">) => {
      if (next === "studio") {
        openStudio();
        return;
      }
      if (next === "story" || next === "game") completeStep(next);
      // The game needs a single year; fall back to the latest one from "All time".
      if (next === "game") setYearIndex((current) => (current === "all" ? 0 : current));
      setMode(next);
    },
    [completeStep, openStudio],
  );

  const backToHub = useCallback(() => {
    setMode("hub");
    window.scrollTo(0, 0);
  }, []);

  let screen: React.ReactNode;
  if (pendingLogin) {
    screen = <ForecastLoader login={pendingLogin} />;
  } else if (mode === "ai") {
    screen = <AiWrap palette={palette} login={login} displayName={data ? data.payload.user.name?.trim() || data.payload.user.login : null} onExit={backToHub} />;
  } else if (!data) {
    screen = (
      <Landing initialUsername={initialUsername} loading={false} error={error} onSubmit={(value) => void load(value)} onPlayGame={(value) => void load(value, "game")} onOpenAi={() => setMode("ai")} />
    );
  } else if (mode === "hub" && !guide.state.seen && !guide.state.hidden) {
    screen = <GuideIntro name={data.payload.user.name?.trim() || data.payload.user.login} guide={guide} onStart={pick} onSkip={guide.skip} />;
  } else if (mode === "story") {
    screen = (
      <StoryPlayer
        data={data}
        yearIndex={yearIndex}
        palette={palette}
        onPaletteChange={changePalette}
        runResult={runResult}
        onExit={backToHub}
        onOpenStudio={openStudio}
      />
    );
  } else if (mode === "game" && yearIndex !== "all") {
    screen = (
      <GameLauncher
        year={data.years[yearIndex]}
        login={data.payload.user.login}
        palette={palette}
        onFinish={(result) => {
          setRunResult(result);
          setMode("story");
        }}
        onExit={backToHub}
      />
    );
  } else if (mode === "studio") {
    screen = (
      <Studio
        data={data}
        yearIndex={yearIndex}
        onYearChange={setYearIndex}
        palette={palette}
        onPaletteChange={changePalette}
        initialCardId={studioCard}
        onExit={backToHub}
      />
    );
  } else {
    screen = (
      <Hub
        data={data}
        yearIndex={yearIndex}
        onYearChange={setYearIndex}
        palette={palette}
        onPaletteChange={changePalette}
        onPick={pick}
        guide={guide}
        onReset={reset}
      />
    );
  }

  return (
    <div data-palette={palette.id} className="wrap-root" style={heatVars}>
      {screen}
      <Toaster />
    </div>
  );
}
