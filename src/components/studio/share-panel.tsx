"use client";

import { Copy, Download, ExternalLink, Film, Headphones, Image as ImageIcon, Clapperboard, Share2, Square, X as XIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Chip } from "@/components/ui/chip";
import { Hint } from "@/components/ui/hint";
import { ProgressBar } from "@/components/ui/progress-bar";
import { Segmented } from "@/components/ui/segmented";
import { toast } from "@/components/ui/toast";
import { FORMATS, type CardDef, type Format, type FormatId } from "@/engine";
import { VIBES, composeScore, getAudio, type VibeId } from "@/lib/audio";
import {
  SHARE_TARGETS,
  canShareFile,
  copyText,
  detectVideoSupport,
  downloadBlob,
  intentUrl,
  shareFile,
  shareGuidance,
  type IntentTarget,
  type ShareTargetId,
  type VideoSupport,
} from "@/lib/media";
import type { NarratorFacts } from "@/lib/narrator/narrator";
import { shareCopy, type ShareTarget } from "@/lib/wrap/narrative";
import type { WrapData, YearStats } from "@/lib/wrap/types";
import { formatBytes, videoDuration, type ExportWhat } from "./exporters";
import type { StoryId } from "@/engine";
import { NarratorBox } from "./narrator-box";
import type { Exporter } from "./use-exporter";
import styles from "./panels.module.css";

export type Destination = { id: string; label: string; target: ShareTargetId; format: FormatId | null; intent: IntentTarget | null; copy: ShareTarget };

const recommended = (id: ShareTargetId): FormatId | null => SHARE_TARGETS.find((t) => t.id === id)?.recommendedFormats[0] ?? null;

export const DESTINATIONS: Destination[] = [
  { id: "ig-story", label: "Instagram Stories", target: "instagram", format: "story", intent: null, copy: "generic" },
  { id: "ig-post", label: "Instagram post", target: "instagram", format: "portrait", intent: null, copy: "generic" },
  { id: "x", label: "X", target: "x", format: recommended("x"), intent: "x", copy: "x" },
  { id: "threads", label: "Threads", target: "threads", format: recommended("threads"), intent: "threads", copy: "threads" },
  { id: "wa-status", label: "WhatsApp Status", target: "whatsapp-status", format: "story", intent: null, copy: "whatsapp" },
  { id: "wa-chat", label: "WhatsApp chat", target: "whatsapp", format: recommended("whatsapp"), intent: "whatsapp", copy: "whatsapp" },
  { id: "linkedin", label: "LinkedIn", target: "linkedin", format: recommended("linkedin"), intent: "linkedin", copy: "linkedin" },
  { id: "telegram", label: "Telegram", target: "telegram", format: recommended("telegram"), intent: "telegram", copy: "generic" },
  { id: "download", label: "Just download", target: "download", format: null, intent: null, copy: "generic" },
];

export function destinationById(id: string) {
  return DESTINATIONS.find((d) => d.id === id) ?? DESTINATIONS[DESTINATIONS.length - 1];
}

const SHORT_FORMAT: Record<FormatId, string> = { story: "Story", portrait: "Post", square: "Square", landscape: "Wide", og: "Link" };

const STAGE_LABEL = {
  image: "Printing the card",
  audio: "Composing the soundtrack",
  video: "Printing frames",
  finalize: "Binding the file",
} as const;

const AUDITION_SEC = 10;
/** Seconds into a video export used as the preview's first frame (intros are settled by then). */
const PREVIEW_AT = 3;

/** Caption text: the chosen almanac note, or the target's share copy. `withUrl` false strips the link for intents. */
export function captionFor(dest: Destination, year: YearStats, data: WrapData, roast: string | null, url: string, withUrl: boolean) {
  if (roast) return withUrl ? `${roast} ${url}` : roast;
  const text = shareCopy(dest.copy, year, year.persona, year.power, data.payload, url);
  return withUrl ? text : text.split(url).join("").replace(/\s+([.!?])/g, "$1").replace(/\s{2,}/g, " ").trim();
}

type SharePanelProps = {
  data: WrapData;
  year: YearStats;
  login: string;
  card: CardDef;
  storyId: StoryId;
  format: Format;
  onFormat: (id: FormatId) => void;
  what: ExportWhat;
  onWhat: (what: ExportWhat) => void;
  destinationId: string;
  onDestination: (id: string) => void;
  music: boolean;
  onMusic: (on: boolean) => void;
  vibe: VibeId;
  onVibe: (vibe: VibeId) => void;
  roast: string | null;
  onRoast: (text: string | null) => void;
  facts: NarratorFacts;
  url: string;
  exporter: Exporter;
  onExport: () => void;
  storyEmpty: boolean;
};

export function SharePanel(p: SharePanelProps) {
  const { status } = p.exporter;
  const isVideo = p.what !== "image";
  const [support, setSupport] = useState<VideoSupport | null>(null);
  const [auditioning, setAuditioning] = useState(false);
  const auditionTimer = useRef(0);

  useEffect(() => {
    if (!isVideo) return;
    let alive = true;
    detectVideoSupport(p.format.w, p.format.h).then((s) => {
      if (alive) setSupport(s);
    });
    return () => {
      alive = false;
    };
  }, [isVideo, p.format.w, p.format.h]);

  const stopAudition = () => {
    window.clearTimeout(auditionTimer.current);
    if (auditioning) getAudio().stop();
    setAuditioning(false);
  };

  // Stop a running audition when the panel goes away.
  const auditioningRef = useRef(false);
  useEffect(() => {
    auditioningRef.current = auditioning;
  }, [auditioning]);
  useEffect(
    () => () => {
      window.clearTimeout(auditionTimer.current);
      if (auditioningRef.current) getAudio().stop();
    },
    [],
  );

  const audition = async (vibe: VibeId) => {
    const audio = getAudio();
    await audio.unlock();
    if (audio.isMuted()) audio.setMuted(false);
    audio.play(composeScore(p.year, p.login, vibe, AUDITION_SEC), { loop: false });
    setAuditioning(true);
    window.clearTimeout(auditionTimer.current);
    auditionTimer.current = window.setTimeout(() => setAuditioning(false), AUDITION_SEC * 1000 + 300);
  };

  const pickVibe = (vibe: VibeId) => {
    p.onVibe(vibe);
    p.onMusic(true);
    if (auditioning) void audition(vibe);
  };

  const running = status.phase === "running";
  const formatBlocksVideo = isVideo && !p.format.video;
  const noVideo = isVideo && support?.mode === "none";
  const duration = isVideo ? videoDuration(p.what, p.card.id, p.storyId) : 0;

  return (
    <div className={styles.panel}>
      {status.phase === "done" ? <ResultPanel {...p} /> : null}

      <section className={styles.section}>
        <h3 className={styles.heading}>What</h3>
        <Segmented<ExportWhat>
          label="What to export"
          size="sm"
          scroll
          value={p.what}
          onChange={p.onWhat}
          options={[
            { value: "image", label: "Image", icon: <ImageIcon size={15} aria-hidden="true" /> },
            { value: "card-video", label: "Video", icon: <Film size={15} aria-hidden="true" />, disabled: !p.format.video },
            { value: "story-video", label: "Full story", icon: <Clapperboard size={15} aria-hidden="true" />, disabled: !p.format.video || p.storyEmpty },
          ]}
        />
        <p className={styles.note}>
          {p.what === "image"
            ? `“${p.card.title}” as a ${p.format.w}×${p.format.h} PNG.`
            : p.what === "card-video"
              ? `“${p.card.title}” animated, ${duration.toFixed(1)} s.`
              : `Every card of the story in order, ${Math.round(duration)} s.`}
        </p>
      </section>

      <section className={styles.section}>
        <h3 className={styles.heading}>Where</h3>
        <div className={styles.chips}>
          {DESTINATIONS.map((d) => (
            <Chip
              key={d.id}
              selected={d.id === p.destinationId}
              onClick={() => {
                p.onDestination(d.id);
                if (d.format && d.format !== p.format.id) {
                  const next = FORMATS.find((f) => f.id === d.format);
                  if (next && (!isVideo || next.video)) p.onFormat(next.id);
                }
              }}
            >
              {d.label}
            </Chip>
          ))}
        </div>
        <Segmented<FormatId>
          label="Format"
          size="sm"
          scroll
          value={p.format.id}
          onChange={p.onFormat}
          options={FORMATS.map((f) => ({ value: f.id, label: SHORT_FORMAT[f.id], ariaLabel: f.label, disabled: isVideo && !f.video }))}
        />
        <p className={styles.note}>
          {p.format.label} · {p.format.w}×{p.format.h} · {p.format.hint}
        </p>
      </section>

      {isVideo ? (
        <section className={styles.section}>
          <h3 className={styles.heading}>Music</h3>
          <div className={styles.chips}>
            <Chip selected={!p.music} onClick={() => p.onMusic(false)}>
              No music
            </Chip>
            {VIBES.map((v) => (
              <Chip key={v.id} selected={p.music && p.vibe === v.id} onClick={() => pickVibe(v.id)} title={v.blurb}>
                {v.name}
              </Chip>
            ))}
          </div>
          {p.music ? (
            <div className={styles.row}>
              <Button
                size="sm"
                variant="paper"
                icon={auditioning ? <Square size={14} aria-hidden="true" /> : <Headphones size={15} aria-hidden="true" />}
                onClick={() => (auditioning ? stopAudition() : void audition(p.vibe))}
              >
                {auditioning ? "Stop" : "Listen"}
              </Button>
              <span className={styles.fine}>{VIBES.find((v) => v.id === p.vibe)?.blurb}</span>
            </div>
          ) : null}
          {support?.note ? <Hint>{support.note}</Hint> : null}
          {support && support.mode !== "none" && !support.audio && p.music ? <Hint>This browser can&apos;t add sound to videos; it will be silent.</Hint> : null}
        </section>
      ) : null}

      <section className={styles.section}>
        {running ? (
          <div className={styles.progress}>
            <ProgressBar value={status.progress.value} label={STAGE_LABEL[status.progress.stage]} />
            <Button size="sm" variant="ghost" icon={<XIcon size={15} aria-hidden="true" />} onClick={p.exporter.cancel}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button
            variant="ember"
            size="lg"
            block
            icon={isVideo ? <Film size={18} aria-hidden="true" /> : <ImageIcon size={18} aria-hidden="true" />}
            disabled={formatBlocksVideo || noVideo}
            onClick={p.onExport}
          >
            {isVideo ? "Export video" : "Export image"}
          </Button>
        )}
        {formatBlocksVideo ? <Hint>Link cards are images only. Pick another format for video.</Hint> : null}
        {noVideo ? <Hint tone="error">This browser can&apos;t make videos. Export an image, or try a recent Chrome, Edge or Safari.</Hint> : null}
        {status.phase === "error" ? (
          <Hint tone="error">
            <strong>{status.title}.</strong> {status.detail}
          </Hint>
        ) : null}
        {isVideo && p.what === "story-video" && !running ? <p className={styles.fine}>Long videos take a little while; keep this tab open.</p> : null}
      </section>

      <NarratorBox facts={p.facts} roast={p.roast} onRoast={p.onRoast} />
    </div>
  );
}

function ResultPanel(p: SharePanelProps) {
  const { status } = p.exporter;
  const [busy, setBusy] = useState(false);
  if (status.phase !== "done") return null;
  const r = status.result;
  const dest = destinationById(r.destinationId);
  const hasFileShare = canShareFile(r.file);
  const guidance = shareGuidance(dest.target, { hasFileShare, kind: r.kind });
  const caption = captionFor(dest, p.year, p.data, p.roast, p.url, true);
  const intentText = captionFor(dest, p.year, p.data, p.roast, p.url, false);

  const share = async () => {
    setBusy(true);
    try {
      const outcome = await shareFile(r.file, caption.split(p.url).join("").trim(), p.url);
      if (outcome === "unsupported") {
        downloadBlob(r.file, r.file.name);
        toast("Sharing isn't available here, so we downloaded it instead.", { tone: "info" });
      } else if (outcome === "shared") {
        toast("Shared. Nice weather.", { tone: "success" });
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={styles.result} aria-label="Your export">
      <div className={styles.resultHead}>
        <h3 className={styles.heading}>Ready to post</h3>
        <button type="button" className={styles.iconBtn} onClick={p.exporter.dismiss} aria-label="Close result">
          <XIcon size={17} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.preview}>
        {r.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element -- object URL preview of the generated file
          <img src={r.url} alt="Your exported card" />
        ) : (
          <video src={`${r.url}#t=${PREVIEW_AT}`} controls playsInline loop preload="metadata" aria-label="Your exported video" />
        )}
      </div>
      <p className={styles.fine}>
        {r.file.name} · {formatBytes(r.size)}
        {r.kind === "video" ? (r.hasAudio ? " · with music" : " · silent") : ""}
      </p>
      <div className={styles.actions}>
        <Button variant="ember" icon={<Share2 size={17} aria-hidden="true" />} onClick={() => void share()} loading={busy} loadingLabel="Opening…">
          Share
        </Button>
        <Button
          variant="paper"
          icon={<Download size={17} aria-hidden="true" />}
          onClick={() => {
            downloadBlob(r.file, r.file.name);
            toast("Saved to your downloads.", { tone: "success" });
          }}
        >
          Download
        </Button>
        {dest.intent ? (
          <a className={styles.linkBtn} href={intentUrl(dest.intent, intentText, p.url)} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={16} aria-hidden="true" />
            Open {dest.label}
          </a>
        ) : null}
        <Button
          variant="ghost"
          icon={<Copy size={16} aria-hidden="true" />}
          onClick={async () => {
            const ok = await copyText(caption);
            toast(ok ? "Caption copied." : "Couldn't copy. Select the text and copy it by hand.", { tone: ok ? "success" : "error" });
          }}
        >
          Copy caption
        </Button>
      </div>
      <p className={styles.caption}>{caption}</p>
      {guidance.steps.length ? (
        <div className={styles.guide}>
          <h4 className={styles.subheading}>{guidance.title}</h4>
          <ol>
            {guidance.steps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </div>
      ) : null}
    </section>
  );
}
