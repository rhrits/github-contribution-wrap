"use client";

import { Eye, EyeOff, RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CardDef } from "@/engine";
import { STICKER_CATALOG } from "@/lib/wrap/narrative";
import { EXTRA_STICKERS } from "@/engine/art/stickers";
import type { CardCustomisation } from "@/lib/studio/store";
import { EMPTY_CARD, IDENTITY, isCustomised, type Selection } from "./customise";
import styles from "./panels.module.css";

type LayersProps = {
  card: CardDef;
  custom: CardCustomisation | undefined;
  selection: Selection | null;
  onSelect: (selection: Selection | null) => void;
  updateCard: (cardId: string, change: (current: CardCustomisation) => CardCustomisation) => void;
};

const MASCOT_LABELS: Record<string, string> = { "mascot-pip": "Pip", "mascot-ember": "Ember", "mascot-sprout": "Sprout", "mascot-mote": "Mote" };

export function stickerLabel(id: string) {
  return (
    STICKER_CATALOG.find((s) => s.id === id)?.label ??
    EXTRA_STICKERS.find((s) => s.id === id)?.label ??
    MASCOT_LABELS[id] ??
    id.replace(/[-_]+/g, " ")
  );
}

export function LayersPanel({ card, custom = EMPTY_CARD, selection, onSelect, updateCard }: LayersProps) {
  const setHidden = (id: string, hidden: boolean) =>
    updateCard(card.id, (cur) => ({ ...cur, transforms: { ...cur.transforms, [id]: { ...IDENTITY, ...cur.transforms[id], hidden } } }));
  const resetElement = (id: string) =>
    updateCard(card.id, (cur) => {
      const transforms = { ...cur.transforms };
      delete transforms[id];
      return { ...cur, transforms };
    });
  const removeSticker = (key: string) => {
    updateCard(card.id, (cur) => ({ ...cur, stickers: cur.stickers.filter((st) => st.key !== key) }));
    if (selection?.id === key) onSelect(null);
  };

  return (
    <div className={styles.panel}>
      <section className={styles.section}>
        <h3 className={styles.heading}>Elements on “{card.title}”</h3>
        {card.elements.length ? (
          <ul className={styles.layerList}>
            {card.elements.map((el) => {
              const tf = custom.transforms[el.id];
              const hidden = !!tf?.hidden;
              const moved = !!tf && (tf.dx !== 0 || tf.dy !== 0 || tf.scale !== 1 || tf.rotation !== 0);
              const active = selection?.kind === "element" && selection.id === el.id;
              return (
                <li key={el.id} className={[styles.layer, active ? styles.layerActive : "", hidden ? styles.layerHidden : ""].join(" ")}>
                  <button
                    type="button"
                    className={styles.layerName}
                    onClick={() => onSelect(hidden ? null : { kind: "element", id: el.id })}
                    disabled={hidden}
                    aria-pressed={active}
                  >
                    {el.label}
                    {moved ? <span className={styles.badge}>moved</span> : null}
                  </button>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    onClick={() => setHidden(el.id, !hidden)}
                    aria-label={hidden ? `Show ${el.label}` : `Hide ${el.label}`}
                    title={hidden ? "Show" : "Hide"}
                  >
                    {hidden ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
                  </button>
                  <button
                    type="button"
                    className={styles.iconBtn}
                    onClick={() => resetElement(el.id)}
                    disabled={!tf}
                    aria-label={`Reset ${el.label}`}
                    title="Reset"
                  >
                    <RotateCcw size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.note}>This card has no movable parts.</p>
        )}
      </section>

      <section className={styles.section}>
        <h3 className={styles.heading}>Stickers you placed</h3>
        {custom.stickers.length ? (
          <ul className={styles.layerList}>
            {[...custom.stickers].reverse().map((st) => {
              const active = selection?.kind === "sticker" && selection.id === st.key;
              return (
                <li key={st.key} className={[styles.layer, active ? styles.layerActive : ""].join(" ")}>
                  <button type="button" className={styles.layerName} onClick={() => onSelect({ kind: "sticker", id: st.key })} aria-pressed={active}>
                    {stickerLabel(st.stickerId)}
                  </button>
                  <button type="button" className={styles.iconBtn} onClick={() => removeSticker(st.key)} aria-label={`Remove ${stickerLabel(st.stickerId)}`} title="Remove">
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className={styles.note}>None yet. Add some from the Stickers tab.</p>
        )}
      </section>

      <Button
        variant="paper"
        size="sm"
        icon={<RotateCcw size={15} aria-hidden="true" />}
        disabled={!isCustomised(custom)}
        onClick={() => {
          updateCard(card.id, () => ({ transforms: {}, stickers: [] }));
          onSelect(null);
        }}
      >
        Reset this card
      </Button>
    </div>
  );
}
