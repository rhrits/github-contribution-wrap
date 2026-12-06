import { Bagel_Fat_One, Familjen_Grotesk, Martian_Mono, Shantell_Sans, Young_Serif } from "next/font/google";

/**
 * Ember Almanac type system. Defined once here so the root layout can attach the CSS variables and
 * the canvas engine can read the real (hashed) family names for `ctx.font`.
 */
export const fontDisplay = Young_Serif({ weight: "400", subsets: ["latin"], variable: "--font-display", display: "swap" });
export const fontSticker = Bagel_Fat_One({ weight: "400", subsets: ["latin"], variable: "--font-sticker", display: "swap" });
export const fontBody = Familjen_Grotesk({ subsets: ["latin"], variable: "--font-body", display: "swap" });
export const fontMono = Martian_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });
export const fontHand = Shantell_Sans({ subsets: ["latin"], variable: "--font-hand", display: "swap" });

export const fontVariables = [fontDisplay, fontSticker, fontBody, fontMono, fontHand].map((font) => font.variable).join(" ");

/** Family strings usable directly in canvas `ctx.font = \`400 48px ${CANVAS_FONTS.display}\``. */
export const CANVAS_FONTS = {
  display: fontDisplay.style.fontFamily,
  sticker: fontSticker.style.fontFamily,
  body: fontBody.style.fontFamily,
  mono: fontMono.style.fontFamily,
  hand: fontHand.style.fontFamily,
} as const;

export type CanvasFonts = { display: string; sticker: string; body: string; mono: string; hand: string };
