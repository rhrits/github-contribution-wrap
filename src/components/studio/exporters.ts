import { SETTLED_T, cardById, renderCard, renderStoryFrame, storyDuration, type Format, type FrameInput, type StoryId } from "@/engine";
import { composeScore, renderOffline, type VibeId } from "@/lib/audio";
import { ExportError, exportImage, exportVideo, type ExportVideoStage } from "@/lib/media";
import type { YearStats } from "@/lib/wrap/types";

/** Extra seconds a single-card video holds its settled state after the card's own duration. */
export const CARD_VIDEO_HOLD = 1.5;

export type ExportWhat = "image" | "card-video" | "story-video";

export type ExportProgress = { stage: "audio" | ExportVideoStage | "image"; value: number | null };

export type ExportJob = {
  what: ExportWhat;
  format: Format;
  /** Built by buildFrame at any size; the exporter re-targets it to the exact format size. */
  frame: FrameInput;
  cardId: string;
  storyId: StoryId;
  /** Year whose stats drive the soundtrack. */
  musicYear: YearStats;
  login: string;
  vibe: VibeId | null;
  signal: AbortSignal;
  onProgress: (progress: ExportProgress) => void;
};

export type ExportOutput = { blob: Blob; kind: "image" | "video"; extension: string; mimeType: string; hasAudio: boolean; duration: number | null };

export function videoDuration(what: ExportWhat, cardId: string, storyId: StoryId): number {
  if (what === "story-video") return storyDuration(storyId);
  const card = cardById(cardId);
  return (card?.duration ?? 5) + CARD_VIDEO_HOLD;
}

/** Every export is drawn at the exact platform size with quality 1 and no studio chrome. */
function fullSize(job: ExportJob): FrameInput {
  return { ...job.frame, format: job.format, w: job.format.w, h: job.format.h, quality: 1 };
}

export async function runExport(job: ExportJob): Promise<ExportOutput> {
  const frame = fullSize(job);
  if (job.what === "image") {
    job.onProgress({ stage: "image", value: null });
    const blob = await exportImage({
      width: frame.w,
      height: frame.h,
      draw: (ctx) => renderCard(ctx, job.cardId, frame, { t: SETTLED_T, still: true }),
    });
    if (job.signal.aborted) throw new ExportError("aborted", "Export cancelled.");
    return { blob, kind: "image", extension: "png", mimeType: blob.type || "image/png", hasAudio: false, duration: null };
  }

  const duration = videoDuration(job.what, job.cardId, job.storyId);
  if (!(duration > 0)) throw new ExportError("encode-failed", "There is nothing to record yet.");
  let audio: AudioBuffer | null = null;
  if (job.vibe) {
    job.onProgress({ stage: "audio", value: null });
    try {
      audio = await renderOffline(composeScore(job.musicYear, job.login, job.vibe, duration), duration);
    } catch (error) {
      // A soundtrack failure must not cost the user their video.
      console.warn("[studio] soundtrack render failed, exporting without music", error);
      audio = null;
    }
    if (job.signal.aborted) throw new ExportError("aborted", "Export cancelled.");
  }
  const cardDuration = duration;
  const draw =
    job.what === "story-video"
      ? (ctx: Parameters<typeof renderCard>[0], t: number) => {
          renderStoryFrame(ctx, job.storyId, t, frame);
        }
      : (ctx: Parameters<typeof renderCard>[0], t: number) => {
          renderCard(ctx, job.cardId, frame, { t, duration: cardDuration });
        };
  const result = await exportVideo({
    width: frame.w,
    height: frame.h,
    fps: 30,
    duration,
    draw,
    audio,
    signal: job.signal,
    onProgress: (value, stage) => job.onProgress({ stage, value }),
  });
  return { blob: result.blob, kind: "video", extension: result.extension, mimeType: result.mimeType, hasAudio: result.hasAudio, duration };
}

/** Plain-language message + a fallback suggestion for any export failure. */
export function explainExportError(error: unknown, what: ExportWhat): { title: string; detail: string } | null {
  const code = error instanceof ExportError ? error.code : null;
  if (code === "aborted" || (error instanceof DOMException && error.name === "AbortError")) return null;
  const video = what !== "image";
  switch (code) {
    case "unsupported":
      return {
        title: "This browser can't make videos",
        detail: "Export the card as an image instead, or open this page in a recent Chrome, Edge or Safari.",
      };
    case "out-of-memory":
      return {
        title: "Your device ran out of memory",
        detail: video
          ? "Try the single-card video or a smaller format (Square 1:1), and close other tabs."
          : "Try a smaller format, or close other tabs and try again.",
      };
    case "encode-failed":
      return {
        title: "The file couldn't be finished",
        detail: video ? "Try again, pick another format, or export an image instead." : "Try again or pick another format.",
      };
    default:
      return {
        title: "Something went wrong while exporting",
        detail: video ? "Try again, or export an image instead." : "Try again in a moment.",
      };
  }
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
