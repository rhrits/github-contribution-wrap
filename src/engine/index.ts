/**
 * Public engine API for the React side (studio, story player, exporters).
 *
 * Units: canvas pixels for every rect / point. ElementTransform: dx, dy = fractions of the canvas
 * width / height; scale = multiplier; rotation = radians. PlacedSticker: x, y = centre as fractions
 * of the canvas; scale multiplies STICKER_SIZE design px; rotation = radians.
 * The canvas passed to renderCard / renderStoryFrame must be frame.w × frame.h pixels.
 */
export * from "./types";
export { PALETTES, DEFAULT_PALETTE, paletteById, HEAT_SCHEMES, HEAT_FROM_PALETTE, DEFAULT_HEAT_ID, heatRamp, withHeat, type Palette, type HeatScheme } from "./palettes";
export { MOTION, clamp, lerp, span, bezier, easeOutExpo, easeInOut, easeOutBack, spring } from "./ease";
export { hash, hash2, hashString, mulberry32, noise1 } from "./rng";
export { CARDS, STORIES, EXTRA_CARD_IDS } from "./cards";
export { SETTLED_T, aspectOf, cardOptions, createRenderContext } from "./core/context";
export { SITE_LABEL } from "./core/parts";
export {
  STICKER_SIZE,
  TRANSITION,
  cardById,
  cardsForScope,
  ensureFonts,
  hitTest,
  loadAvatar,
  renderCard,
  renderStoryFrame,
  storyCards,
  storyDuration,
  storyTimeline,
} from "./core/story";
