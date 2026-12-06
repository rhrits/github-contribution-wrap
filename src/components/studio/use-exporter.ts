"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Format, FrameInput, StoryId } from "@/engine";
import type { VibeId } from "@/lib/audio";
import { fileName } from "@/lib/media";
import type { YearStats } from "@/lib/wrap/types";
import { explainExportError, runExport, type ExportProgress, type ExportWhat } from "./exporters";

export type ExportResult = {
  what: ExportWhat;
  kind: "image" | "video";
  file: File;
  url: string;
  size: number;
  hasAudio: boolean;
  formatId: string;
  destinationId: string;
};

export type ExportStatus =
  | { phase: "idle" }
  | { phase: "running"; what: ExportWhat; progress: ExportProgress }
  | { phase: "done"; result: ExportResult }
  | { phase: "error"; title: string; detail: string };

export type ExportRequest = {
  what: ExportWhat;
  format: Format;
  frame: FrameInput;
  cardId: string;
  storyId: StoryId;
  musicYear: YearStats;
  login: string;
  fileYear: number | "all";
  vibe: VibeId | null;
  destinationId: string;
};

/**
 * Owns the export lifecycle so it survives sheets opening and closing: progress, cancel
 * (AbortController), the finished file and its object URL (revoked when replaced or unmounted).
 */
export function useExporter() {
  const [status, setStatus] = useState<ExportStatus>({ phase: "idle" });
  const abortRef = useRef<AbortController | null>(null);
  const urlRef = useRef<string | null>(null);

  const releaseUrl = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  }, []);

  useEffect(
    () => () => {
      abortRef.current?.abort();
      releaseUrl();
    },
    [releaseUrl],
  );

  const start = useCallback(
    async (req: ExportRequest) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      releaseUrl();
      setStatus({ phase: "running", what: req.what, progress: { stage: req.what === "image" ? "image" : "video", value: null } });
      let lastPaint = 0;
      try {
        const out = await runExport({
          what: req.what,
          format: req.format,
          frame: req.frame,
          cardId: req.cardId,
          storyId: req.storyId,
          musicYear: req.musicYear,
          login: req.login,
          vibe: req.vibe,
          signal: controller.signal,
          onProgress: (progress) => {
            // Progress fires per frame; repaint React at most ~12 times a second.
            const now = performance.now();
            if (progress.value !== null && progress.value < 1 && now - lastPaint < 80) return;
            lastPaint = now;
            if (!controller.signal.aborted) setStatus({ phase: "running", what: req.what, progress });
          },
        });
        if (controller.signal.aborted) return;
        const name = fileName(req.login, req.fileYear, req.what === "story-video" ? `${req.storyId}-story` : req.cardId, req.format.id, out.extension);
        const file = new File([out.blob], name, { type: out.mimeType });
        const url = URL.createObjectURL(file);
        urlRef.current = url;
        setStatus({
          phase: "done",
          result: { what: req.what, kind: out.kind, file, url, size: file.size, hasAudio: out.hasAudio, formatId: req.format.id, destinationId: req.destinationId },
        });
      } catch (error) {
        if (abortRef.current !== controller) return;
        const explained = explainExportError(error, req.what);
        if (!explained || controller.signal.aborted) {
          setStatus({ phase: "idle" });
          return;
        }
        console.error("[studio] export failed", error);
        setStatus({ phase: "error", ...explained });
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
      }
    },
    [releaseUrl],
  );

  const cancel = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setStatus({ phase: "idle" });
  }, []);

  const dismiss = useCallback(() => {
    releaseUrl();
    setStatus({ phase: "idle" });
  }, [releaseUrl]);

  return { status, start, cancel, dismiss };
}

export type Exporter = ReturnType<typeof useExporter>;
