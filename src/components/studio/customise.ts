import type { ElementTransform, PlacedSticker } from "@/engine";
import type { CardCustomisation, StudioState } from "@/lib/studio/store";

export type Selection = { kind: "element" | "sticker"; id: string };

export const IDENTITY: ElementTransform = { dx: 0, dy: 0, scale: 1, rotation: 0 };
export const EMPTY_CARD: CardCustomisation = { transforms: {}, stickers: [] };

export const MIN_SCALE = 0.25;
export const MAX_SCALE = 4;

/** An in-flight edit of one element or sticker, rendered before it is written to the store. */
export type Draft =
  | { cardId: string; kind: "element"; id: string; transform: ElementTransform }
  | { cardId: string; kind: "sticker"; id: string; sticker: PlacedSticker };

export function transformOf(state: Pick<StudioState, "perCard">, cardId: string, id: string): ElementTransform {
  return { ...IDENTITY, ...state.perCard[cardId]?.transforms[id] };
}

export function stickerOf(state: Pick<StudioState, "perCard">, cardId: string, key: string): PlacedSticker | null {
  return state.perCard[cardId]?.stickers.find((st) => st.key === key) ?? null;
}

export function applyDraft(card: CardCustomisation, draft: Draft): CardCustomisation {
  if (draft.kind === "element") return { ...card, transforms: { ...card.transforms, [draft.id]: draft.transform } };
  return { ...card, stickers: card.stickers.map((st) => (st.key === draft.id ? draft.sticker : st)) };
}

export function perCardWithDraft(perCard: StudioState["perCard"], draft: Draft | null): StudioState["perCard"] {
  if (!draft) return perCard;
  return { ...perCard, [draft.cardId]: applyDraft(perCard[draft.cardId] ?? EMPTY_CARD, draft) };
}

export function clampScale(scale: number) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

/** Normalise to (-π, π]. */
export function wrapAngle(a: number) {
  let x = a % (Math.PI * 2);
  if (x > Math.PI) x -= Math.PI * 2;
  if (x <= -Math.PI) x += Math.PI * 2;
  return x;
}

export function newStickerKey(stickerId: string) {
  const rand = typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID().slice(0, 8) : Math.random().toString(36).slice(2, 10);
  return `${stickerId}:${Date.now().toString(36)}:${rand}`;
}

export function isCustomised(card: CardCustomisation | undefined) {
  return !!card && (Object.keys(card.transforms).length > 0 || card.stickers.length > 0);
}
