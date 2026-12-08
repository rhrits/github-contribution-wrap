"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Landing } from "@/components/landing/landing";
import { ForecastLoader } from "@/components/landing/forecast-loader";
import { Hub } from "@/components/hub/hub";
import { GuideIntro } from "@/components/onboarding/guide-intro";
import { useGuide } from "@/components/onboarding/guide-store";
import { Toaster, toast } from "@/components/ui";
import type { AuthUi } from "@/components/auth/account";
import { AUTH_INTENT_HEADER, AUTH_NOTICE_PARAM, type Viewer } from "@/lib/auth/viewer";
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
/** "off" when a signed-in visitor chose to leave private contributions out of their own wrap. */
const PRIVATE_KEY = "wrap:private";
const PUBLIC_WRAP = "/api/github/contributions";
const OWN_WRAP = "/api/github/contributions/mine";

/** Asks the server who the session cookie belongs to. The cookie itself is not readable from here. */
async function fetchViewer(): Promise<Viewer | null> {
  try {
    const response = await fetch("/api/auth/me", { cache: "no-store" });
    if (!response.ok) return null;
    const body = (await response.json()) as Partial<Viewer> | null;
    if (!body || typeof body.login !== "string" || typeof body.avatar !== "string") return null;
    return { login: body.login, name: typeof body.name === "string" ? body.name : null, avatar: body.avatar };
  } catch {
    return null;
  }
}

/** Shows why a sign-in attempt ended and removes the marker from the address bar. */
function consumeAuthNotice() {
  const url = new URL(window.location.href);
  const notice = url.searchParams.get(AUTH_NOTICE_PARAM);
  if (!notice) return;
  url.searchParams.delete(AUTH_NOTICE_PARAM);
  window.history.replaceState(null, "", url);
  if (notice === "cancelled") toast("Sign-in cancelled. Nothing was shared.");
  else toast("Sign-in did not complete. You can keep going without it.", { tone: "error" });
}

type WrapAppProps = {
  initialUsername?: string;
  /** True when the deployment has GitHub sign-in configured; otherwise no sign-in is shown at all. */
  authEnabled?: boolean;
};

export function WrapApp({ initialUsername = "", authEnabled = false }: WrapAppProps) {
  const [data, setData] = useState<WrapData | null>(null);
  const [pendingLogin, setPendingLogin] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("hub");
  const [yearIndex, setYearIndex] = useState<YearSelection>(0);
  const [paletteId, setPaletteId] = useState(DEFAULT_PALETTE.id);
  const [studioCard, setStudioCard] = useState<string | null>(null);
  const [runResult, setRunResult] = useState<RunResult | null>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [includePrivate, setIncludePrivate] = useState(true);
  // `load` reads these through refs so it stays one stable callback.
  const viewerRef = useRef<Viewer | null>(null);
  const includePrivateRef = useRef(true);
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
      // Private counts are only ever requested for the signed-in visitor's own wrap, and only if they kept them on.
      const own = includePrivateRef.current && viewerRef.current?.login.toLowerCase() === login.toLowerCase();
      let response = own ? await fetch(OWN_WRAP, { cache: "no-store" }).catch(() => null) : null;
      if (id !== requestId.current) return;
      if (own && !response?.ok) {
        if (response?.status === 401) {
          viewerRef.current = null;
          setViewer(null);
          toast("Your sign-in has ended. Showing public data.");
        } else {
          toast("Could not read your private activity. Showing public data.", { tone: "error" });
        }
        response = null;
      }
      response ??= await fetch(`${PUBLIC_WRAP}?username=${encodeURIComponent(login)}`);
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
    if (!authEnabled) {
      if (initialUsername) void load(initialUsername);
      return;
    }
    includePrivateRef.current = window.localStorage.getItem(PRIVATE_KEY) !== "off";
    consumeAuthNotice();
    // The session is resolved first so a signed-in visitor's own link opens with their private counts.
    void fetchViewer().then((me) => {
      viewerRef.current = me;
      setViewer(me);
      setIncludePrivate(includePrivateRef.current);
      setAuthReady(true);
      if (initialUsername) void load(initialUsername);
    });
  }, [authEnabled, initialUsername, load]);

  const loadedLogin = data?.payload.user.login ?? null;
  const loadedPrivate = Boolean(data?.payload.privateActivity);

  const changeIncludePrivate = useCallback(
    (on: boolean) => {
      includePrivateRef.current = on;
      setIncludePrivate(on);
      window.localStorage.setItem(PRIVATE_KEY, on ? "on" : "off");
      const mine = viewerRef.current?.login.toLowerCase();
      if (loadedLogin && mine === loadedLogin.toLowerCase() && loadedPrivate !== on) void load(loadedLogin);
    },
    [load, loadedLogin, loadedPrivate],
  );

  const signOut = useCallback(async () => {
    const response = await fetch("/api/auth/logout", { method: "POST", headers: { [AUTH_INTENT_HEADER]: "sign-out" } }).catch(() => null);
    if (!response?.ok) {
      toast("Could not sign out. Check your connection and try again.", { tone: "error" });
      return;
    }
    viewerRef.current = null;
    setViewer(null);
    toast("Signed out. This browser no longer holds your sign-in.", { tone: "success" });
    // A wrap that still shows private counts is replaced with the public one.
    if (loadedLogin && loadedPrivate) void load(loadedLogin);
  }, [load, loadedLogin, loadedPrivate]);

  const auth = useMemo<AuthUi | undefined>(
    () => (authEnabled && authReady ? { viewer, includePrivate, onIncludePrivate: changeIncludePrivate, onSignOut: () => void signOut() } : undefined),
    [authEnabled, authReady, viewer, includePrivate, changeIncludePrivate, signOut],
  );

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
      <Landing initialUsername={initialUsername} loading={false} error={error} onSubmit={(value) => void load(value)} onPlayGame={(value) => void load(value, "game")} onOpenAi={() => setMode("ai")} auth={auth} />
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
        auth={auth}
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
