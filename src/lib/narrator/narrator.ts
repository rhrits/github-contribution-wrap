/**
 * Opt-in "AI narrator". The deterministic template is always the default and the fallback; a model runs
 * only when the UI calls `narrate` after the user agreed to what `detectNarrator` reported.
 * Nothing here touches browser APIs at import time, so it is safe to import from server components.
 */
import { chromeAiAvailability, narrateWithChromeAi } from "./chrome-ai";
import { templateRoast } from "./template";
import type { NarrateOptions, NarrateResult, NarratorDetection, NarratorEngine, NarratorFacts } from "./types";
import { detectWebGpuModel, narrateWithWebGpu, type WebGpuModel } from "./webgpu";

export type { NarrateOptions, NarrateResult, NarratorDetection, NarratorEngine, NarratorFacts } from "./types";
export { templateRoast } from "./template";

const TEMPLATE: NarratorDetection = {
  engine: "template",
  downloadMB: null,
  label: "Almanac forecaster (instant, works offline)",
};

type Detected = { detection: NarratorDetection; webgpu: WebGpuModel | null };

let cached: Promise<Detected> | null = null;

async function detect(): Promise<Detected> {
  if (typeof window === "undefined") return { detection: TEMPLATE, webgpu: null };
  const chrome = await chromeAiAvailability();
  if (chrome === "available") {
    return { detection: { engine: "chrome-ai", downloadMB: null, label: "Chrome's built-in AI (already on this device)" }, webgpu: null };
  }
  const webgpu = await detectWebGpuModel().catch(() => null);
  if (chrome === "downloadable" || chrome === "downloading") {
    return {
      detection: {
        engine: "chrome-ai",
        downloadMB: null,
        label: "Chrome's built-in AI (Chrome downloads its model once, a few GB shared by every site)",
      },
      webgpu,
    };
  }
  if (webgpu) {
    return {
      detection: { engine: "webgpu", downloadMB: webgpu.downloadMB, label: `${webgpu.label} (about ${webgpu.downloadMB} MB, downloaded once)` },
      webgpu,
    };
  }
  return { detection: TEMPLATE, webgpu: null };
}

/** What the narrator button can offer on this device. Cached for the page lifetime; never downloads anything. */
export async function detectNarrator(): Promise<NarratorDetection> {
  cached ??= detect().catch(() => ({ detection: TEMPLATE, webgpu: null }));
  return (await cached).detection;
}

/**
 * Writes the roast. Model engines download on first use (call from a click handler), are validated and
 * time-limited; any failure, rejection or abort quietly returns the template text instead.
 */
export async function narrate(input: NarratorFacts, o: NarrateOptions = {}): Promise<NarrateResult> {
  const fallback: NarrateResult = { text: templateRoast(input), engine: "template" };
  if (typeof window === "undefined" || o.signal?.aborted) return fallback;

  cached ??= detect().catch(() => ({ detection: TEMPLATE, webgpu: null }));
  const { detection, webgpu } = await cached;
  const engine: NarratorEngine = o.engine ?? detection.engine;

  try {
    if (engine === "chrome-ai") {
      return { text: await narrateWithChromeAi(input, o.onProgress, o.signal), engine };
    }
    if (engine === "webgpu") {
      const model = webgpu ?? (await detectWebGpuModel());
      if (!model) return fallback;
      return { text: await narrateWithWebGpu(input, model, o.onProgress, o.signal), engine };
    }
  } catch {
    // Model unavailable, aborted, timed out or produced unusable text: the template is the answer.
  }
  return fallback;
}
