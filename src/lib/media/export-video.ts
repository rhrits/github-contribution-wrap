import type { Ctx2D } from "@/engine/types";

export type VideoSupport = {
  mode: "webcodecs" | "recorder" | "none";
  container: "mp4" | "webm" | null;
  audio: boolean;
  /** User-facing caveat, or null when the export is fully platform friendly. */
  note: string | null;
};

export type ExportVideoStage = "audio" | "video" | "finalize";

export type ExportVideoOptions = {
  width: number;
  height: number;
  fps?: number;
  /** Seconds. */
  duration: number;
  draw: (ctx: Ctx2D, t: number) => void;
  audio?: AudioBuffer | null;
  onProgress?: (progress: number, stage: ExportVideoStage) => void;
  signal?: AbortSignal;
};

export type ExportVideoResult = { blob: Blob; mimeType: string; extension: "mp4" | "webm"; hasAudio: boolean };

export type ExportErrorCode = "unsupported" | "aborted" | "encode-failed" | "out-of-memory";

export class ExportError extends Error {
  readonly code: ExportErrorCode;
  constructor(code: ExportErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "ExportError";
    this.code = code;
  }
}

type Mediabunny = typeof import("mediabunny");
type VideoCodecName = "avc" | "vp9" | "vp8" | "av1";

const AUDIO_BITRATE = 160_000;
const WEBM_NOTE = "This browser exports WebM. Instagram and WhatsApp may need MP4: try Chrome, Edge or Safari.";

let mediabunnyPromise: Promise<Mediabunny> | null = null;
function loadMediabunny(): Promise<Mediabunny> {
  mediabunnyPromise ??= import("mediabunny").catch((error: unknown) => {
    mediabunnyPromise = null;
    throw error;
  });
  return mediabunnyPromise;
}

// canEncodeAudio memoises its answer, so remember registration ourselves.
let aacRegistered = false;
async function ensureAac(mb: Mediabunny, channels: number, sampleRate: number): Promise<boolean> {
  if (aacRegistered) return true;
  const quality = new mb.Quality({ bitrate: AUDIO_BITRATE });
  if (await mb.canEncodeAudio("aac", { numberOfChannels: channels, sampleRate, quality })) return true;
  if (typeof WebAssembly === "undefined" || typeof Worker === "undefined") return false;
  const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
  registerAacEncoder();
  aacRegistered = true;
  return true;
}

const even = (n: number) => Math.max(2, Math.floor(n / 2) * 2);
const hasWebCodecs = () => typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined";
const hasRecorder = () =>
  typeof MediaRecorder !== "undefined" &&
  typeof document !== "undefined" &&
  typeof HTMLCanvasElement !== "undefined" &&
  typeof HTMLCanvasElement.prototype.captureStream === "function";

const RECORDER_MIMES = [
  "video/mp4;codecs=avc1,mp4a.40.2",
  "video/mp4;codecs=avc1",
  "video/mp4",
  "video/webm;codecs=vp9,opus",
  "video/webm;codecs=vp8,opus",
  "video/webm",
];
function recorderMime(): string | null {
  return RECORDER_MIMES.find((m) => MediaRecorder.isTypeSupported(m)) ?? null;
}

async function pickVideoCodec(mb: Mediabunny, width: number, height: number, fps: number): Promise<VideoCodecName | null> {
  const codec = await mb.getFirstEncodableVideoCodec(["avc", "vp9", "vp8", "av1"], {
    width,
    height,
    frameRate: fps,
    quality: new mb.Quality({ bitrate: videoBitrate(width, height) }),
  });
  return codec as VideoCodecName | null;
}

/** ~8 Mbps for 1080×1920 at 30 fps; platforms re-encode anyway, so more only costs upload time. */
function videoBitrate(width: number, height: number): number {
  return Math.max(2_000_000, Math.round((8_000_000 * width * height) / (1080 * 1920)));
}

export async function detectVideoSupport(width: number, height: number): Promise<VideoSupport> {
  if (typeof window === "undefined") return { mode: "none", container: null, audio: false, note: null };
  const w = even(width);
  const h = even(height);
  if (hasWebCodecs()) {
    try {
      const mb = await loadMediabunny();
      const codec = await pickVideoCodec(mb, w, h, 30);
      if (codec === "avc") {
        const audio = await ensureAac(mb, 2, 48000);
        return { mode: "webcodecs", container: "mp4", audio, note: audio ? null : "This browser can't encode audio, so the video will be silent." };
      }
      if (codec) {
        const audio = await mb.canEncodeAudio("opus", { numberOfChannels: 2, sampleRate: 48000 });
        return { mode: "webcodecs", container: "webm", audio, note: WEBM_NOTE };
      }
    } catch {
      // fall through to MediaRecorder
    }
  }
  if (hasRecorder()) {
    const mime = recorderMime();
    if (mime) {
      const container = mime.startsWith("video/mp4") ? "mp4" : "webm";
      const realtime = "Recording plays the story in real time: keep this tab open until it finishes.";
      // Chrome without AAC records Opus inside MP4, which Instagram and WhatsApp may reject.
      const opusInMp4 = container === "mp4" && !mime.includes("mp4a");
      const caveat = container === "webm" ? WEBM_NOTE : opusInMp4 ? "Some apps may not accept this video's audio format." : null;
      return {
        mode: "recorder",
        container,
        audio: typeof AudioContext !== "undefined",
        note: caveat ? `${caveat} ${realtime}` : realtime,
      };
    }
  }
  return { mode: "none", container: null, audio: false, note: "This browser can't export video. Download the PNG instead." };
}

/** A macrotask yield that, unlike setTimeout, is not throttled to 1 Hz in background tabs. */
function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(null);
  });
}

async function acquireWakeLock(): Promise<WakeLockSentinel | null> {
  try {
    if (typeof navigator !== "undefined" && "wakeLock" in navigator && document.visibilityState === "visible") {
      return await navigator.wakeLock.request("screen");
    }
  } catch {
    // Not granted (low battery, iframe, …): exporting still works.
  }
  return null;
}

function isOutOfMemory(error: unknown): boolean {
  if (error instanceof RangeError) return true;
  const text = error instanceof Error ? `${error.name} ${error.message}` : String(error);
  return /QuotaExceeded|out of memory|allocation failed|memory/i.test(text);
}

function toExportError(error: unknown, signal?: AbortSignal): ExportError {
  if (error instanceof ExportError) return error;
  if (signal?.aborted || (error instanceof DOMException && error.name === "AbortError")) {
    return new ExportError("aborted", "Export cancelled.", { cause: error });
  }
  if (isOutOfMemory(error)) {
    return new ExportError("out-of-memory", "The device ran out of memory while exporting. Try a shorter or smaller video.", { cause: error });
  }
  const detail = error instanceof Error ? error.message : String(error);
  return new ExportError("encode-failed", `Video encoding failed: ${detail}`, { cause: error });
}

function throwIfAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new ExportError("aborted", "Export cancelled.");
}

/** Copies frames [start, end) of `buffer` into a new AudioBuffer (end is clamped). */
function sliceAudio(buffer: AudioBuffer, start: number, end: number): AudioBuffer | null {
  const to = Math.min(end, buffer.length);
  if (to <= start) return null;
  const out = new AudioBuffer({ length: to - start, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.copyToChannel(buffer.getChannelData(c).subarray(start, to), c);
  }
  return out;
}

function createDrawCanvas(width: number, height: number): { canvas: HTMLCanvasElement | OffscreenCanvas; ctx: Ctx2D } {
  if (typeof OffscreenCanvas !== "undefined") {
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d", { alpha: false });
    if (ctx) return { canvas, ctx };
  }
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new ExportError("out-of-memory", `Could not create a ${width}×${height} canvas.`);
  return { canvas, ctx };
}

/** Draws frame `t` scaled so a caller drawing at width×height fills the (even-sized) canvas. */
function drawFrame(ctx: Ctx2D, o: ExportVideoOptions, w: number, h: number, t: number) {
  ctx.save();
  ctx.setTransform(w / o.width, 0, 0, h / o.height, 0, 0);
  o.draw(ctx, t);
  ctx.restore();
}

async function exportWithWebCodecs(o: ExportVideoOptions, fps: number): Promise<ExportVideoResult> {
  const { signal, onProgress } = o;
  const w = even(o.width);
  const h = even(o.height);
  onProgress?.(0, "audio");
  const mb = await loadMediabunny();
  throwIfAborted(signal);

  const codec = await pickVideoCodec(mb, w, h, fps);
  if (!codec) throw new ExportError("unsupported", "This browser has no usable video encoder.");
  const mp4 = codec === "avc";
  const audio = o.audio && o.audio.length > 0 ? o.audio : null;
  let audioCodec: "aac" | "opus" | null = null;
  if (audio) {
    const channels = audio.numberOfChannels;
    const rate = audio.sampleRate;
    if (mp4) {
      if (await ensureAac(mb, channels, rate)) audioCodec = "aac";
    } else if (await mb.canEncodeAudio("opus", { numberOfChannels: channels, sampleRate: rate })) {
      audioCodec = "opus";
    }
  }
  throwIfAborted(signal);

  const target = new mb.BufferTarget();
  const output = new mb.Output({
    format: mp4 ? new mb.Mp4OutputFormat({ fastStart: "in-memory" }) : new mb.WebMOutputFormat(),
    target,
  });
  const { canvas, ctx } = createDrawCanvas(w, h);
  const videoSource = new mb.CanvasSource(canvas, {
    codec,
    quality: new mb.Quality({ bitrate: videoBitrate(w, h) * (fps / 30) }),
    keyFrameInterval: 1,
    latencyMode: "quality",
  });
  output.addVideoTrack(videoSource, { frameRate: fps });
  const audioSource = audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, quality: new mb.Quality({ bitrate: AUDIO_BITRATE }) }) : null;
  if (audioSource) output.addAudioTrack(audioSource);

  const onAbort = () => void output.cancel().catch(() => undefined);
  signal?.addEventListener("abort", onAbort, { once: true });
  const wakeLock = await acquireWakeLock();
  try {
    await output.start();
    const frames = Math.max(1, Math.round(o.duration * fps));
    const audioEnd = audio ? Math.min(audio.length, Math.round(o.duration * audio.sampleRate)) : 0;
    let audioPos = 0;
    let lastYield = performance.now();

    for (let i = 0; i < frames; i++) {
      throwIfAborted(signal);
      const t = i / fps;
      // Feed audio one second ahead of the video so the muxer can interleave without buffering it all.
      if (audioSource && audio && audioPos < audioEnd) {
        const want = Math.min(audioEnd, Math.round((t + 1) * audio.sampleRate));
        if (want > audioPos) {
          const chunk = sliceAudio(audio, audioPos, want);
          audioPos = want;
          if (chunk) await audioSource.add(chunk);
          if (audioPos >= audioEnd) audioSource.close();
        }
      }
      drawFrame(ctx, o, w, h, t);
      await videoSource.add(t, 1 / fps);
      if (performance.now() - lastYield > 24) {
        onProgress?.(i / frames, "video");
        await yieldToEventLoop();
        lastYield = performance.now();
      }
    }
    throwIfAborted(signal);
    videoSource.close();
    if (audioSource && audioPos < audioEnd) {
      const rest = sliceAudio(audio!, audioPos, audioEnd);
      if (rest) await audioSource.add(rest);
      audioSource.close();
    }
    onProgress?.(1, "finalize");
    await output.finalize();
    throwIfAborted(signal);
    const buffer = target.buffer;
    if (!buffer) throw new ExportError("encode-failed", "The encoder produced no data.");
    const mimeType = await output.getMimeType().catch(() => (mp4 ? "video/mp4" : "video/webm"));
    return {
      blob: new Blob([buffer], { type: mp4 ? "video/mp4" : "video/webm" }),
      mimeType,
      extension: mp4 ? "mp4" : "webm",
      hasAudio: audioSource !== null,
    };
  } catch (error) {
    if (output.state !== "canceled" && output.state !== "finalized") await output.cancel().catch(() => undefined);
    throw toExportError(error, signal);
  } finally {
    signal?.removeEventListener("abort", onAbort);
    await wakeLock?.release().catch(() => undefined);
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function exportWithRecorder(o: ExportVideoOptions, fps: number): Promise<ExportVideoResult> {
  const { signal, onProgress } = o;
  const mime = recorderMime();
  if (!mime) throw new ExportError("unsupported", "This browser can't record video.");
  const w = even(o.width);
  const h = even(o.height);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new ExportError("out-of-memory", `Could not create a ${w}×${h} canvas.`);
  drawFrame(ctx, o, w, h, 0);

  const audio = o.audio && o.audio.length > 0 && typeof AudioContext !== "undefined" ? o.audio : null;
  let audioCtx = audio ? new AudioContext({ sampleRate: audio.sampleRate }) : null;
  if (audioCtx && audioCtx.state !== "running") {
    // Without a user gesture resume() never settles; record silently rather than hang.
    await Promise.race([audioCtx.resume().catch(() => undefined), new Promise((r) => setTimeout(r, 500))]);
    if ((audioCtx.state as AudioContextState) !== "running") {
      await audioCtx.close().catch(() => undefined);
      audioCtx = null;
    }
  }
  const tracks: MediaStreamTrack[] = [...canvas.captureStream(fps).getVideoTracks()];
  let source: AudioBufferSourceNode | null = null;
  if (audioCtx && audio) {
    const dest = audioCtx.createMediaStreamDestination();
    source = audioCtx.createBufferSource();
    source.buffer = audio;
    source.connect(dest);
    tracks.push(...dest.stream.getAudioTracks());
  }
  const stream = new MediaStream(tracks);
  const recorder = new MediaRecorder(stream, {
    mimeType: mime,
    videoBitsPerSecond: videoBitrate(w, h),
    audioBitsPerSecond: AUDIO_BITRATE,
  });
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  const stopped = new Promise<void>((resolve, reject) => {
    recorder.onstop = () => resolve();
    recorder.onerror = (event) => reject((event as Event & { error?: unknown }).error ?? new Error("MediaRecorder error"));
  });

  const wakeLock = await acquireWakeLock();
  let raf = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let endLoop = () => {};
  const stop = () => {
    cancelAnimationFrame(raf);
    endLoop();
    clearTimeout(timer);
    if (recorder.state !== "inactive") recorder.stop();
    try {
      source?.stop();
    } catch {
      // already stopped
    }
  };
  signal?.addEventListener("abort", stop, { once: true });
  try {
    throwIfAborted(signal);
    recorder.start(1000);
    source?.start();
    // The audio clock keeps picture and soundtrack in sync; audioCtx is only kept when running.
    const audioClock = audioCtx;
    const now = () => (audioClock ? audioClock.currentTime : performance.now() / 1000);
    const startedAt = now();
    const clock = () => now() - startedAt;
    await new Promise<void>((resolve) => {
      endLoop = resolve;
      const tick = () => {
        const t = clock();
        if (t >= o.duration || recorder.state !== "recording") {
          drawFrame(ctx, o, w, h, Math.min(t, o.duration));
          // Let the last frame reach the recorder before stopping.
          timer = setTimeout(stop, 1000 / fps);
          return;
        }
        drawFrame(ctx, o, w, h, t);
        onProgress?.(t / o.duration, "video");
        // rAF stops in hidden tabs; a timer keeps (degraded) frames coming.
        if (document.visibilityState === "visible") raf = requestAnimationFrame(tick);
        else timer = setTimeout(tick, 1000 / fps);
      };
      tick();
    });
    onProgress?.(1, "finalize");
    await stopped;
    throwIfAborted(signal);
    const type = mime.split(";")[0];
    const blob = new Blob(chunks, { type });
    if (blob.size === 0) throw new ExportError("encode-failed", "The recorder produced no data.");
    return { blob, mimeType: recorder.mimeType || mime, extension: type === "video/mp4" ? "mp4" : "webm", hasAudio: source !== null };
  } catch (error) {
    stop();
    throw toExportError(error, signal);
  } finally {
    signal?.removeEventListener("abort", stop);
    stream.getTracks().forEach((track) => track.stop());
    await audioCtx?.close().catch(() => undefined);
    await wakeLock?.release().catch(() => undefined);
    canvas.width = 0;
    canvas.height = 0;
  }
}

/**
 * Renders `draw` for t = i/fps and encodes it with the soundtrack. WebCodecs (faster than real time,
 * MP4 H.264 + AAC, WebM VP9 + Opus without H.264) is preferred; MediaRecorder records in real time.
 * Odd sizes are rounded down to even pixels (H.264 requirement); `draw` still sees width×height.
 */
export async function exportVideo(o: ExportVideoOptions): Promise<ExportVideoResult> {
  if (!(o.duration > 0) || !(o.width > 0) || !(o.height > 0)) {
    throw new ExportError("encode-failed", "Video size and duration must be positive.");
  }
  throwIfAborted(o.signal);
  const fps = Math.max(1, Math.min(60, Math.round(o.fps ?? 30)));
  if (hasWebCodecs()) {
    try {
      return await exportWithWebCodecs(o, fps);
    } catch (error) {
      const exportError = toExportError(error, o.signal);
      if (exportError.code !== "unsupported" || !hasRecorder()) throw exportError;
    }
  }
  if (hasRecorder()) return exportWithRecorder(o, fps);
  throw new ExportError("unsupported", "This browser can't export video.");
}
