"use client";

import { memo, useEffect, useRef } from "react";
import { SETTLED_T, renderCard, type CardDef, type Format, type ShowFlags } from "@/engine";
import type { Palette } from "@/engine/palettes";
import type { CardCustomisation } from "@/lib/studio/store";
import type { WrapData, YearStats } from "@/lib/wrap/types";
import { EMPTY_CARD, isCustomised } from "./customise";
import { backingSize, buildFrame, fitAspect } from "./frame";
import { idle } from "./idle-queue";
import styles from "./card-rail.module.css";

type Common = {
  format: Format;
  palette: Palette;
  data: WrapData;
  year: YearStats;
  show: ShowFlags;
  avatar: CanvasImageSource | null;
  ready: boolean;
};

type ThumbProps = Common & { card: CardDef; custom: CardCustomisation; box: { w: number; h: number } };

/** A settled mini render of one card, drawn when the main thread is idle. */
const Thumb = memo(function Thumb({ card, custom, box, format, palette, data, year, show, avatar, ready }: ThumbProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const key = useRef({});
  const css = fitAspect(format, box.w, box.h);

  useEffect(() => {
    if (!ready) return;
    return idle(key.current, () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const size = backingSize(format, css.w, css.h, 420);
      canvas.width = size.w;
      canvas.height = size.h;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const frame = buildFrame({ format, w: size.w, h: size.h, palette, data, year, state: { show, perCard: { [card.id]: custom } }, avatar, quality: 0.45 });
      renderCard(ctx, card.id, frame, { t: SETTLED_T, still: true });
    });
  }, [ready, card.id, custom, format, palette, data, year, show, avatar, css.w, css.h]);

  return <canvas ref={canvasRef} className={styles.canvas} style={{ width: css.w, height: css.h }} aria-hidden="true" />;
});

type RailProps = Common & {
  cards: CardDef[];
  perCard: Record<string, CardCustomisation>;
  selectedId: string;
  onSelect: (cardId: string) => void;
  layout: "row" | "column" | "grid";
};

export function CardRail({ cards, perCard, selectedId, onSelect, layout, ...common }: RailProps) {
  const listRef = useRef<HTMLDivElement>(null);
  const box = layout === "row" ? { w: 120, h: 92 } : layout === "column" ? { w: 132, h: 150 } : { w: 150, h: 170 };

  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>('[aria-current="true"]');
    node?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [selectedId]);

  if (!cards.length) {
    return <p className={styles.empty}>The cards for this view are still being printed. Check back in a moment.</p>;
  }

  return (
    <div ref={listRef} className={[styles.rail, styles[layout]].join(" ")} role="list" aria-label="Cards">
      {cards.map((card, index) => (
        <div role="listitem" key={card.id} className={styles.item}>
          <button
            type="button"
            className={styles.card}
            aria-current={card.id === selectedId ? "true" : undefined}
            onClick={() => onSelect(card.id)}
            title={card.idea}
          >
            <span className={styles.thumb}>
              <Thumb card={card} custom={perCard[card.id] ?? EMPTY_CARD} box={box} {...common} />
            </span>
            <span className={styles.caption}>
              <span className={styles.num}>{String(index + 1).padStart(2, "0")}</span>
              <span className={styles.title}>{card.title}</span>
              {isCustomised(perCard[card.id]) ? <span className={styles.dot} aria-label="edited" /> : null}
            </span>
          </button>
        </div>
      ))}
    </div>
  );
}
