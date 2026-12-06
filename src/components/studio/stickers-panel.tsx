"use client";

import { Lock } from "lucide-react";
import { memo, useEffect, useRef } from "react";
import { drawSticker, EXTRA_STICKERS, stickerBounds } from "@/engine/art/stickers";
import type { Palette } from "@/engine/palettes";
import { CANVAS_FONTS } from "@/lib/fonts";
import { STICKER_CATALOG } from "@/lib/wrap/narrative";
import type { StickerUnlock } from "@/lib/wrap/types";
import { idle } from "./idle-queue";
import styles from "./panels.module.css";

/** How each catalogue sticker is earned (mirrors unlockStickers in lib/wrap/narrative). */
const HOW_TO_UNLOCK: Record<string, string> = {
  "works-on-my-machine": "Issued to everyone.",
  "touched-grass": "Take 14 days off in a row.",
  "lightning-day": "Make 50 contributions in one day.",
  "weekend-warrior": "Be active on 10 weekend days.",
  "monday-survivor": "Make Monday your stormiest weekday.",
  "friday-deployer": "Land a top-three day on a Friday.",
  "streak-freak": "Keep a 30-day streak.",
  "hundred-day-sun": "Keep a 100-day streak.",
  "new-year-new-repo": "Contribute on January 1.",
  "holiday-shipper": "Ship on December 25 or 31.",
  "leap-day-legend": "Contribute on February 29.",
  "polyglot-forecast": "Touch repos in 4+ languages in a year.",
  "star-gazer": "Have a repo with 100+ stars.",
  "forked-lightning": "Have a repo with 25+ forks.",
  "readme-enjoyer": "Create a profile README repo.",
  "final-final": "Make December your rainy season.",
  "hello-world": "Join GitHub this year.",
  "vintage-cloud": "Be on GitHub for 10+ years.",
  "perfect-week": "Be active every day from Monday to Sunday.",
  "calm-mind": "Have a quiet year (under 50).",
};

const MASCOTS = [
  { id: "mascot-pip", label: "Pip", reason: "The commit cube" },
  { id: "mascot-ember", label: "Ember", reason: "The streak flame" },
  { id: "mascot-sprout", label: "Sprout", reason: "The potted branch" },
  { id: "mascot-mote", label: "Mote", reason: "The sleepy cloud" },
];

const THUMB_W = 104;
const THUMB_H = 76;

const StickerThumb = memo(function StickerThumb({ id, palette, ready }: { id: string; palette: Palette; ready: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const key = useRef({});
  useEffect(() => {
    if (!ready) return;
    return idle(key.current, () => {
      const canvas = ref.current;
      if (!canvas) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(THUMB_W * dpr);
      canvas.height = Math.round(THUMB_H * dpr);
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      // Fit the sticker's own aspect inside the thumbnail box (size = longest side).
      const boxW = canvas.width * 0.92;
      const boxH = canvas.height * 0.86;
      const unit = stickerBounds(id, 1, CANVAS_FONTS);
      const size = Math.min(boxW / unit.w, boxH / unit.h);
      drawSticker(ctx, id, { x: canvas.width / 2, y: canvas.height / 2, size, rotation: 0, palette, fonts: CANVAS_FONTS });
    });
  }, [id, palette, ready]);
  return <canvas ref={ref} className={styles.stickerCanvas} aria-hidden="true" />;
});

type Item = { id: string; label: string; reason?: string; locked?: boolean };

function Tray({ title, note, items, palette, ready, onPlace }: { title: string; note?: string; items: Item[]; palette: Palette; ready: boolean; onPlace: (id: string) => void }) {
  return (
    <section className={styles.section}>
      <h3 className={styles.heading}>{title}</h3>
      {note ? <p className={styles.note}>{note}</p> : null}
      <ul className={styles.tray}>
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              className={[styles.sticker, item.locked ? styles.locked : ""].join(" ")}
              onClick={() => onPlace(item.id)}
              disabled={item.locked}
              aria-label={item.locked ? `${item.label}, locked. ${item.reason ?? ""}` : `Add ${item.label} sticker`}
              title={item.reason ? `${item.label}: ${item.reason}` : item.label}
            >
              <span className={styles.stickerArt}>
                <StickerThumb id={item.id} palette={palette} ready={ready} />
                {item.locked ? (
                  <span className={styles.lock} aria-hidden="true">
                    <Lock size={12} />
                  </span>
                ) : null}
              </span>
              <span className={styles.stickerLabel}>{item.label}</span>
              {item.reason ? <span className={styles.stickerReason}>{item.reason}</span> : null}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StickersPanel({ unlocked, palette, ready, onPlace }: { unlocked: StickerUnlock[]; palette: Palette; ready: boolean; onPlace: (stickerId: string) => void }) {
  const unlockedIds = new Set(unlocked.map((s) => s.id));
  const locked = STICKER_CATALOG.filter((s) => !unlockedIds.has(s.id)).map((s) => ({ id: s.id, label: s.label, reason: HOW_TO_UNLOCK[s.id], locked: true }));
  return (
    <div className={styles.panel}>
      <Tray
        title="Unlocked this year"
        note="Tap a sticker to drop it in the middle of the card, then drag, pinch or use the handles."
        items={unlocked.map((s) => ({ id: s.id, label: s.label, reason: s.reason }))}
        palette={palette}
        ready={ready}
        onPlace={onPlace}
      />
      <Tray title="Extras" items={EXTRA_STICKERS.map((s) => ({ id: s.id, label: s.label }))} palette={palette} ready={ready} onPlace={onPlace} />
      <Tray title="Mascots" items={MASCOTS} palette={palette} ready={ready} onPlace={onPlace} />
      {locked.length ? <Tray title="Still locked" note="Earn these with next year's weather." items={locked} palette={palette} ready={ready} onPlace={onPlace} /> : null}
    </div>
  );
}
