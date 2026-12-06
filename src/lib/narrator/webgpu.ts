import { NarratorAbort, watchdog } from "./guard";
import { acceptModelText, factsPrompt, SYSTEM_PROMPT } from "./prompt";
import type { NarratorFacts } from "./types";

/**
 * transformers.js on WebGPU, loaded from a pinned CDN build inside a module worker created from a Blob,
 * so the app bundle never contains (or depends on) the library. Weights are cached by the library in
 * Cache Storage, so only the first run downloads.
 */
const TRANSFORMERS_URL = "https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.min.js";

export type WebGpuModel = {
  id: string;
  dtype: "q4f16" | "q4";
  /** Weights + tokenizer + ONNX Runtime wasm, rounded up. */
  downloadMB: number;
  label: string;
  /** Qwen3 thinks out loud unless told not to. */
  noThink: boolean;
};

const QWEN3: WebGpuModel = {
  id: "onnx-community/Qwen3-0.6B-ONNX",
  dtype: "q4f16",
  downloadMB: 610,
  label: "Qwen3 0.6B on your GPU",
  noThink: true,
};
const SMOL_F16: WebGpuModel = {
  id: "HuggingFaceTB/SmolLM2-360M-Instruct",
  dtype: "q4f16",
  downloadMB: 305,
  label: "SmolLM2 360M on your GPU",
  noThink: false,
};
const SMOL_F32: WebGpuModel = { ...SMOL_F16, dtype: "q4", downloadMB: 420 };

// Shader compilation after the last file arrives sends no progress, so allow a long quiet gap.
const DOWNLOAD_STALL_MS = 90_000;
const HARD_LIMIT_MS = 12 * 60_000;
const GENERATE_MS = 75_000;

type GpuAdapter = { features: { has: (name: string) => boolean }; info?: { isFallbackAdapter?: boolean }; isFallbackAdapter?: boolean };
type NavigatorExtras = Navigator & {
  gpu?: { requestAdapter: (options?: { powerPreference?: string }) => Promise<GpuAdapter | null> };
  deviceMemory?: number;
  connection?: { saveData?: boolean };
  userAgentData?: { mobile?: boolean };
};

/** Picks a model the device can plausibly run, or null when the WebGPU path should not be offered. */
export async function detectWebGpuModel(): Promise<WebGpuModel | null> {
  if (typeof navigator === "undefined" || typeof Worker === "undefined" || typeof Blob === "undefined") return null;
  const nav = navigator as NavigatorExtras;
  if (!nav.gpu || nav.connection?.saveData) return null;
  const memory = typeof nav.deviceMemory === "number" ? nav.deviceMemory : null;
  if (memory !== null && memory < 4) return null;

  let adapter: GpuAdapter | null = null;
  try {
    adapter = await Promise.race([
      nav.gpu.requestAdapter({ powerPreference: "high-performance" }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3000)),
    ]);
  } catch {
    adapter = null;
  }
  if (!adapter || adapter.info?.isFallbackAdapter || adapter.isFallbackAdapter) return null;

  const f16 = adapter.features.has("shader-f16");
  const mobile = nav.userAgentData?.mobile ?? /Android|iPhone|iPad|Mobile/i.test(nav.userAgent);
  if (!f16) return mobile ? null : SMOL_F32;
  if (mobile) return memory !== null && memory >= 8 ? QWEN3 : SMOL_F16;
  return memory === null || memory >= 6 ? QWEN3 : SMOL_F16;
}

const WORKER_SOURCE = `
let generator = null;
let loadedKey = null;
self.onmessage = async (event) => {
  const job = event.data;
  if (!job || job.type !== "generate") return;
  try {
    const { pipeline, env } = await import(${JSON.stringify(TRANSFORMERS_URL)});
    env.allowLocalModels = false;
    const key = job.model + "|" + job.dtype;
    if (!generator || loadedKey !== key) {
      const files = new Map();
      generator = await pipeline("text-generation", job.model, {
        device: "webgpu",
        dtype: job.dtype,
        progress_callback: (info) => {
          if (!info || info.status !== "progress" || !info.file) return;
          files.set(info.file, Number(info.loaded) || 0);
          let loaded = 0;
          for (const value of files.values()) loaded += value;
          self.postMessage({ type: "progress", value: Math.min(0.99, loaded / job.expectedBytes) });
        },
      });
      loadedKey = key;
    }
    self.postMessage({ type: "ready" });
    const output = await generator(job.messages, {
      max_new_tokens: job.maxNewTokens,
      do_sample: true,
      temperature: 0.8,
      top_p: 0.9,
      repetition_penalty: 1.1,
    });
    const generated = output && output[0] ? output[0].generated_text : "";
    const last = Array.isArray(generated) ? generated[generated.length - 1] : generated;
    self.postMessage({ type: "done", text: typeof last === "string" ? last : (last && last.content) || "" });
  } catch (error) {
    self.postMessage({ type: "error", message: String((error && error.message) || error) });
  }
};
`;

type WorkerReply =
  | { type: "progress"; value: number }
  | { type: "ready" }
  | { type: "done"; text: string }
  | { type: "error"; message: string };

/** Kept alive between runs so a second roast skips shader compilation and weight upload. */
let shared: { worker: Worker; url: string; busy: boolean } | null = null;

function acquireWorker(): { worker: Worker; url: string; busy: boolean } {
  if (shared && !shared.busy) return shared;
  if (shared?.busy) throw new Error("Narrator already running");
  const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
  shared = { worker: new Worker(url, { type: "module", name: "almanac-narrator" }), url, busy: false };
  return shared;
}

function destroyWorker() {
  if (!shared) return;
  shared.worker.terminate();
  URL.revokeObjectURL(shared.url);
  shared = null;
}

export async function narrateWithWebGpu(
  facts: NarratorFacts,
  model: WebGpuModel,
  onProgress: ((progress: number) => void) | undefined,
  signal: AbortSignal | undefined,
): Promise<string> {
  const slot = acquireWorker();
  slot.busy = true;
  const guard = watchdog(signal, DOWNLOAD_STALL_MS, HARD_LIMIT_MS);
  try {
    const raw = await new Promise<string>((resolve, reject) => {
      const onAbort = () => {
        destroyWorker();
        reject(guard.signal.reason instanceof Error ? guard.signal.reason : new NarratorAbort("aborted"));
      };
      if (guard.signal.aborted) return onAbort();
      guard.signal.addEventListener("abort", onAbort, { once: true });
      slot.worker.onerror = (event) => {
        event.preventDefault();
        destroyWorker();
        reject(new Error(event.message || "Narrator worker failed"));
      };
      slot.worker.onmessage = (event: MessageEvent<WorkerReply>) => {
        const reply = event.data;
        if (reply.type === "progress") {
          guard.poke();
          onProgress?.(reply.value);
        } else if (reply.type === "ready") {
          onProgress?.(1);
          guard.deadline(GENERATE_MS);
        } else {
          guard.signal.removeEventListener("abort", onAbort);
          if (reply.type === "done") resolve(reply.text);
          else {
            destroyWorker();
            reject(new Error(reply.message));
          }
        }
      };
      const user = `${factsPrompt(facts)}${model.noThink ? " /no_think" : ""}`;
      slot.worker.postMessage({
        type: "generate",
        model: model.id,
        dtype: model.dtype,
        expectedBytes: model.downloadMB * 1_000_000,
        maxNewTokens: model.noThink ? 140 : 110,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: user },
        ],
      });
    });
    const text = acceptModelText(raw, facts);
    if (!text) throw new Error("Model output rejected");
    return text;
  } finally {
    guard.dispose();
    if (shared === slot) slot.busy = false;
  }
}
