/**
 * CARD REGISTRY + HOW TO WRITE A CARD  (cover.ts is the reference implementation — copy it)
 *
 * 1. One file per card in src/engine/cards/<id>.ts exporting a `CardDef`; add it to CARDS below.
 *    Ids in STORIES that are not registered yet are skipped by the story player.
 * 2. Import helpers only from "../core" (and art from "@/engine/art/*"). Never from "@/engine".
 * 3. render(rc) is a pure function of rc: no Math.random / Date.now / module state between frames,
 *    no ctx.filter. Seed randomness with rc.seed (hash2(i, rc.seed)) or use core/rng.
 * 4. Sizes: design px × rc.s (helpers that take `size` already scale). Rects: canvas px.
 * 5. Layout: `const L = cardLayout(rc)` → L.header / L.main / L.aside / L.footer inside the safe area.
 *    main/aside stack on tall & square and sit side by side on wide. Use pick(rc, {tall, square, wide})
 *    for per-aspect numbers and splitV / splitH / grid / fit / inset for the rest. Check all five
 *    formats: story 1080×1920, portrait 1080×1350, square 1080², landscape 1920×1080, og 1200×630.
 * 6. Order: paperBackground(rc) → background art → almanacHeader → hero → supporting marks → footer.
 * 7. EVERYTHING the user might move goes through element(rc, id, label, rect, draw) and is listed in
 *    `elements` with the same id. rect = the element's box (hit box + pivot); draw inside it.
 * 8. Respect rc.options.show: avatarBadge / identityLine / footer / displayName handle avatar, name,
 *    handle and watermark; check show.mascot before mascots, show.stickers before decorative
 *    stickers, show.languages / stars / followers / repoCount before those numbers.
 * 9. Motion (see core/motion): withRise for labels/headlines (30 ms stagger), cascadeText for the hero
 *    title, odometer / statBlock for every number, slap / badge for stickers and badges, dolly is
 *    built into paperBackground, breath() for idle loops. All intros settled by MOTION.settle (2.6 s);
 *    rc.still renders the settled state automatically.
 * 10. Empty data: a year with zero contributions must still look finished and kind (clear skies).
 * 11. Max 3 decorative stickers per card, ≤ 8° tilt. Glass (glassPane) only over fire or texture.
 */
import type { CardDef, StoryId } from "../types";
import { cover } from "./cover";
import { total } from "./total";
import { calendar } from "./calendar";
import { seasons } from "./seasons";
import { months } from "./months";
import { bigStorm } from "./big-storm";
import { heatwave } from "./heatwave";
import { weekdays } from "./weekdays";
import { clearSkies } from "./clear-skies";
import { stations } from "./stations";
import { climate } from "./climate";
import { almanac } from "./almanac";
import { firstWeather } from "./first-weather";
import { iceCore } from "./ice-core";
import { greatYear } from "./great-year";
import { climateChange } from "./climate-change";
import { lifetime } from "./lifetime";
import { record } from "./record";
import { stickerSheet } from "./sticker-sheet";
import { receipt } from "./receipt";

export const CARDS: CardDef[] = [
  cover, total, calendar, seasons, months, bigStorm, heatwave, weekdays, clearSkies, stations, climate, almanac,
  firstWeather, iceCore, greatYear, climateChange, lifetime, record,
  stickerSheet, receipt,
];

export const STORIES: Record<StoryId, string[]> = {
  year: ["cover", "total", "calendar", "seasons", "months", "big-storm", "heatwave", "weekdays", "clear-skies", "stations", "climate", "almanac"],
  alltime: ["first-weather", "ice-core", "great-year", "climate-change", "lifetime", "record"],
};

/** Shareable cards that are not part of either story. */
export const EXTRA_CARD_IDS = ["sticker-sheet", "receipt"];
