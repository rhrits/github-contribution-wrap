"use client";

import { Download, Share2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { CANVAS_FONTS } from "@/lib/fonts";
import type { LevelInfo } from "@/game/economy";
import styles from "./game.module.css";
import o from "./overlays.module.css";

type Props = {
  image: Blob;
  login: string;
  caption: string;
  stats: { coins: number; level: LevelInfo; district: string; weather: string };
  onClose: () => void;
};

const SITE = "githubwrap.coderscookies.com";
const CARD_W = 1080;
const PAD = 54;
const FOOTER = 296;

type Ink = { paper: string; ink: string; accent: string; accent2: string; onAccent: string };

type CardText = { login: string; caption: string; coins: number; level: number; title: string; district: string; weather: string };

function fit(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  const chars = Array.from(text);
  while (chars.length > 1 && ctx.measureText(`${chars.join("").trimEnd()}…`).width > width) chars.pop();
  return `${chars.join("").trimEnd()}…`;
}

/** At most two lines; the second is cut with an ellipsis. */
function wrapTwo(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  let first = "";
  let index = 0;
  for (; index < words.length; index += 1) {
    const next = first ? `${first} ${words[index]}` : words[index];
    if (first && ctx.measureText(next).width > width) break;
    first = next;
  }
  const rest = words.slice(index).join(" ");
  return rest ? [fit(ctx, first, width), fit(ctx, rest, width)] : [fit(ctx, first, width)];
}

function coin(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, ink: string) {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = "#ffc93f";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = ink;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, r * 0.58, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#a8650a";
  ctx.stroke();
}

/** Draws the postcard: the screenshot in an inked frame on paper, with the caption and the player's stats. */
async function compose(image: Blob, text: CardText, ink: Ink): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  try {
    const fonts = [`400 50px ${CANVAS_FONTS.hand}`, `600 24px ${CANVAS_FONTS.mono}`, `400 44px ${CANVAS_FONTS.display}`, `400 34px ${CANVAS_FONTS.sticker}`];
    if (typeof document !== "undefined" && document.fonts) await Promise.all(fonts.map((font) => document.fonts.load(font).catch(() => undefined)));

    const photoW = CARD_W - PAD * 2;
    const ratio = Math.max(0.5, Math.min(1.2, bitmap.height / Math.max(1, bitmap.width)));
    const photoH = Math.round(photoW * ratio);
    const canvas = document.createElement("canvas");
    canvas.width = CARD_W;
    canvas.height = PAD + photoH + FOOTER;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("no 2d context");

    ctx.fillStyle = ink.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = ink.ink;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, canvas.width - 6, canvas.height - 6);

    // Riso-style offset block behind the photo.
    ctx.fillStyle = ink.accent2;
    ctx.fillRect(PAD + 12, PAD + 12, photoW, photoH);
    // Centre-crop the screenshot to the frame.
    const scale = Math.max(photoW / bitmap.width, photoH / bitmap.height);
    const sw = photoW / scale;
    const sh = photoH / scale;
    ctx.drawImage(bitmap, (bitmap.width - sw) / 2, (bitmap.height - sh) / 2, sw, sh, PAD, PAD, photoW, photoH);
    ctx.lineWidth = 5;
    ctx.strokeRect(PAD, PAD, photoW, photoH);

    // Masking tape across the top edge.
    ctx.save();
    ctx.translate(CARD_W / 2, PAD - 6);
    ctx.rotate(-0.04);
    ctx.globalAlpha = 0.82;
    ctx.fillStyle = ink.accent;
    ctx.fillRect(-110, -26, 220, 52);
    ctx.restore();

    const top = PAD + photoH;
    ctx.fillStyle = ink.ink;
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    ctx.font = fonts[0];
    const lines = wrapTwo(ctx, text.caption || "Postcard from the Open Source Isles", photoW - 12);
    lines.forEach((line, index) => ctx.fillText(line, PAD + 4, top + 78 + index * 58));

    ctx.font = fonts[1];
    ctx.globalAlpha = 0.78;
    const meta = [`@${text.login}`, text.district, text.weather].filter((part) => part && part !== "@").join(" · ");
    ctx.fillText(fit(ctx, meta.toUpperCase(), photoW - 8), PAD + 4, top + (lines.length > 1 ? 178 : 132));
    ctx.globalAlpha = 1;

    ctx.setLineDash([10, 10]);
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(PAD, top + 204);
    ctx.lineTo(CARD_W - PAD, top + 204);
    ctx.stroke();
    ctx.setLineDash([]);

    const base = top + 262;
    // Level badge.
    ctx.font = fonts[3];
    const badge = String(text.level);
    const badgeW = Math.max(56, ctx.measureText(badge).width + 30);
    ctx.fillStyle = ink.ink;
    ctx.beginPath();
    ctx.roundRect(PAD + 4, base - 42, badgeW, 56, 28);
    ctx.fill();
    ctx.fillStyle = ink.accent;
    ctx.beginPath();
    ctx.roundRect(PAD, base - 46, badgeW, 56, 28);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = ink.onAccent;
    ctx.textAlign = "center";
    ctx.fillText(badge, PAD + badgeW / 2, base - 6);
    ctx.textAlign = "left";

    ctx.fillStyle = ink.ink;
    ctx.font = fonts[1];
    let x = PAD + badgeW + 16;
    const title = fit(ctx, text.title.toUpperCase(), 300);
    ctx.fillText(title, x, base - 9);
    x += ctx.measureText(title).width + 34;
    coin(ctx, x + 18, base - 18, 18, ink.ink);
    ctx.fillStyle = ink.ink;
    ctx.font = fonts[2];
    ctx.fillText(text.coins.toLocaleString("en-US"), x + 46, base - 3);

    ctx.font = fonts[1];
    ctx.textAlign = "right";
    ctx.globalAlpha = 0.78;
    ctx.fillText(SITE, CARD_W - PAD, base - 9);
    ctx.globalAlpha = 1;

    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("empty canvas"))), "image/png"));
  } finally {
    bitmap.close();
  }
}

type Card = { url: string; file: File; shareable: boolean };

/** Photo mode's result: the shot as a postcard that can be downloaded or shared, frame included. */
export function PhotoCard({ image, login, caption, stats, onClose }: Props) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [card, setCard] = useState<Card | null>(null);
  const [failed, setFailed] = useState(false);
  const { coins, district, weather } = stats;
  const { level, title } = stats.level;

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let live = true;
    let url: string | null = null;
    const css = getComputedStyle(root);
    const read = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
    const ink: Ink = {
      paper: read("--g-paper", "#f3ecdd"),
      ink: read("--g-paper-ink", "#1f1a2e"),
      accent: read("--g-accent", "#ff5d3b"),
      accent2: read("--g-accent-2", "#3255a4"),
      onAccent: read("--g-on-accent", "#1f1a2e"),
    };
    compose(image, { login, caption, coins, level, title, district, weather }, ink)
      .then((blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        const file = new File([blob], `git-gta-${login.replace(/[^a-z0-9-]/gi, "") || "postcard"}.png`, { type: "image/png" });
        let shareable = false;
        try {
          shareable = typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [file] });
        } catch {
          shareable = false;
        }
        setFailed(false);
        setCard({ url, file, shareable });
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [image, login, caption, coins, level, title, district, weather]);

  const share = () => {
    if (!card) return;
    // Closing the share sheet rejects; that is not an error worth showing.
    navigator.share({ files: [card.file], title: "Git GTA", text: caption }).catch(() => undefined);
  };

  return (
    <div ref={rootRef} className={styles.overlay} role="dialog" aria-modal="true" aria-label="Your photo">
      <section className={o.photo}>
        {card ? (
          // A blob URL of a canvas drawn on this device: nothing for an image optimiser to do.
          // eslint-disable-next-line @next/next/no-img-element
          <img className={o.print} src={card.url} alt={`Postcard: ${caption}. @${login} in ${district}, ${weather}.`} />
        ) : (
          <div className={`${o.print} ${o.developing}`} role="status">
            <p className={styles.mono}>{failed ? "This shot did not develop. Try another one." : "Developing your photo…"}</p>
          </div>
        )}
        <div className={o.photoActions}>
          {card ? (
            <a className={`${styles.btn} ${styles.primary} ${o.linkBtn}`} href={card.url} download={card.file.name}>
              <Download size={15} aria-hidden /> Download
            </a>
          ) : null}
          {card?.shareable ? (
            <button type="button" className={`${styles.btn} ${styles.secondary} ${o.linkBtn}`} onClick={share}>
              <Share2 size={15} aria-hidden /> Share
            </button>
          ) : null}
          <button type="button" className={`${styles.btn} ${styles.ghost}`} onClick={onClose} autoFocus>
            Close
          </button>
        </div>
      </section>
    </div>
  );
}
