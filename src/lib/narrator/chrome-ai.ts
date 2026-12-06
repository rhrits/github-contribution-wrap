import { raceAbort, watchdog } from "./guard";
import { acceptModelText, factsPrompt, SYSTEM_PROMPT } from "./prompt";
import type { NarratorFacts } from "./types";

/** Minimal typing for Chrome's built-in Prompt API (desktop Chrome 148+, Gemini Nano). */
type Availability = "unavailable" | "downloadable" | "downloading" | "available";
type LanguageOptions = {
  expectedInputs?: { type: "text"; languages?: string[] }[];
  expectedOutputs?: { type: "text"; languages?: string[] }[];
};
type DownloadMonitor = EventTarget;
type LanguageModelSession = {
  prompt: (input: string, options?: { signal?: AbortSignal }) => Promise<string>;
  destroy: () => void;
};
type LanguageModelStatic = {
  availability: (options?: LanguageOptions) => Promise<Availability>;
  create: (options?: LanguageOptions & {
    initialPrompts?: { role: "system" | "user" | "assistant"; content: string }[];
    monitor?: (monitor: DownloadMonitor) => void;
    signal?: AbortSignal;
  }) => Promise<LanguageModelSession>;
};

const LANGUAGE_OPTIONS: LanguageOptions = {
  expectedInputs: [{ type: "text", languages: ["en"] }],
  expectedOutputs: [{ type: "text", languages: ["en"] }],
};

/** Gaps between download progress events longer than this mean the download is stuck. */
const DOWNLOAD_STALL_MS = 90_000;
const DOWNLOAD_HARD_MS = 30 * 60_000;
const GENERATE_MS = 45_000;

function api(): LanguageModelStatic | null {
  if (typeof globalThis === "undefined") return null;
  const candidate = (globalThis as { LanguageModel?: LanguageModelStatic }).LanguageModel;
  return candidate && typeof candidate.availability === "function" && typeof candidate.create === "function" ? candidate : null;
}

export async function chromeAiAvailability(): Promise<Availability> {
  const model = api();
  if (!model) return "unavailable";
  try {
    return await Promise.race([
      model.availability(LANGUAGE_OPTIONS),
      new Promise<Availability>((resolve) => setTimeout(() => resolve("unavailable"), 3000)),
    ]);
  } catch {
    return "unavailable";
  }
}

/** Resolves with validated text or rejects; callers fall back to the template. Needs a user gesture to download. */
export async function narrateWithChromeAi(
  facts: NarratorFacts,
  onProgress: ((progress: number) => void) | undefined,
  signal: AbortSignal | undefined,
): Promise<string> {
  const model = api();
  if (!model) throw new Error("Prompt API missing");
  const guard = watchdog(signal, DOWNLOAD_STALL_MS, DOWNLOAD_HARD_MS);
  let session: LanguageModelSession | null = null;
  try {
    session = await raceAbort(model.create({
      ...LANGUAGE_OPTIONS,
      initialPrompts: [{ role: "system", content: SYSTEM_PROMPT }],
      signal: guard.signal,
      monitor(monitor) {
        monitor.addEventListener("downloadprogress", (event) => {
          guard.poke();
          const loaded = Number((event as Event & { loaded?: number }).loaded);
          if (Number.isFinite(loaded)) onProgress?.(Math.min(1, Math.max(0, loaded)));
        });
      },
    }), guard.signal);
    onProgress?.(1);
    guard.deadline(GENERATE_MS);
    const raw = await raceAbort(session.prompt(factsPrompt(facts), { signal: guard.signal }), guard.signal);
    const text = acceptModelText(raw, facts);
    if (!text) throw new Error("Model output rejected");
    return text;
  } finally {
    guard.dispose();
    try {
      session?.destroy();
    } catch {
      // Session already gone.
    }
  }
}
