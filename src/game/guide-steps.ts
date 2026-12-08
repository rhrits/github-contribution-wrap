import type { HudState } from "./types";

/**
 * Everything the in-game guide says: the first-run tour, the one-time tips and the "How to play" list.
 * Pure data, so the copy can be read and tested without the React layer.
 */

/** A HUD control a tour step points at. The HUD marks the element with `data-guide="<anchor>"`. */
export type GuideAnchor = "mission" | "radar" | "wallet" | "pause" | "weather" | "foot" | "stick" | "pedals" | "boost" | "keys";

/** A small picture for steps about something that is not on screen. */
export type GuideIcon = "car" | "gate" | "foot" | "zap" | "door" | "stall" | "plane" | "chute" | "boxing" | "fountain" | "coins" | "map" | "weather" | "menu";

/** What a step needs to know to tell whether the player has just done the thing it describes. */
export type GuideWatch = { hud: HudState; modal: string | null };

export type TourStep = {
  id: string;
  title: string;
  /** One or two sentences. */
  body: string;
  /** The control: what to press on a keyboard, and what to tap on a touch screen. */
  keys: string;
  touch: string;
  icon: GuideIcon;
  /** Where the highlight ring goes, per input type. Null: nothing on screen to point at. */
  anchor: GuideAnchor | null;
  touchAnchor: GuideAnchor | null;
  /** The control only exists some of the time (the zapper button, on foot): point at it only then. */
  anchorWhen?: (hud: HudState) => boolean;
  /** Where to find the thing when it is not on screen. */
  where?: string;
  /** True once the player has done it: the tour moves on by itself. */
  done?: (watch: GuideWatch) => boolean;
};

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: "drive",
    title: "Drive",
    body: "The streets are paved with your contribution graph. Roll forward and steer around the traffic.",
    keys: "W A S D or the arrow keys",
    touch: "Left pad steers, Gas and Brake on the right",
    icon: "car",
    anchor: "keys",
    touchAnchor: "pedals",
    done: ({ hud }) => !hud.onFoot && hud.air === "none" && hud.speed >= 20,
  },
  {
    id: "boost",
    title: "Push for speed",
    body: "Cubes fill the Push ring. Spend a third of it for a burst of speed.",
    keys: "Space",
    touch: "The Push button above the pedals",
    icon: "car",
    anchor: "boost",
    touchAnchor: "boost",
    done: ({ hud }) => hud.boosting,
  },
  {
    id: "gate",
    title: "Month gates",
    body: "Follow the arrow to the gate. Drive under it to start that month's clock, then grab its cubes before time runs out. Chain them for up to ×8.",
    keys: "Just drive through",
    touch: "Just drive through",
    icon: "gate",
    anchor: "mission",
    touchAnchor: "mission",
    done: ({ hud }) => hud.phase === "mission",
  },
  {
    id: "map",
    title: "World map and fast travel",
    body: "The radar opens the world map. Switch between Islands and Real world, pick a district and fast travel. Another island is reached by plane: you drop in by parachute.",
    keys: "M",
    touch: "Tap the radar",
    icon: "map",
    anchor: "radar",
    touchAnchor: "radar",
    done: ({ modal }) => modal === "map",
  },
  {
    id: "foot",
    title: "Step out",
    body: "Stop the car and get out to walk. Stand next to the car and use the same control to get back in.",
    keys: "F",
    touch: "The Step out button",
    icon: "foot",
    anchor: "foot",
    touchAnchor: "foot",
    done: ({ hud }) => hud.onFoot,
  },
  {
    id: "zap",
    title: "Zap the bugs",
    body: "On foot you carry a zapper. Bugs crawl the streets and drop coins when squashed. Shift runs, Q taunts.",
    keys: "Space or J",
    touch: "The Zap button, hold to keep firing",
    icon: "zap",
    anchor: "boost",
    touchAnchor: "boost",
    anchorWhen: (hud) => hud.onFoot && hud.air === "none",
    where: "Bugs show up on foot. The counter under your health bar says how many are near.",
  },
  {
    id: "door",
    title: "Buildings are real",
    body: "Every building is a real repository or person. Click or tap one to see its card, or stop next to a door and walk in.",
    keys: "Click a building, E to enter",
    touch: "Tap a building, then Enter",
    icon: "door",
    anchor: null,
    touchAnchor: null,
    where: "Everywhere. Newsstands open GitHub Today.",
  },
  {
    id: "stall",
    title: "Stalls and the boutique",
    body: "Chai and snacks heal and speed you up, the gear shop sells upgrades and the PR desk hands out paid deliveries. A boutique opens the wardrobe with outfits to buy.",
    keys: "E next to a stall",
    touch: "The stall's button above the pedals",
    icon: "stall",
    anchor: null,
    touchAnchor: null,
    where: "On the pavements of every district. Walk up or park beside one.",
  },
  {
    id: "plane",
    title: "Fly a plane",
    body: "Each island has an airfield on its shore with a plane you can fly. Take off, jump out and open your parachute. Land in the glowing ring for a bonus.",
    keys: "F to climb in and jump, W to climb, Space for the chute",
    touch: "Fly, then Go, Jump and Chute",
    icon: "plane",
    anchor: "radar",
    touchAnchor: "radar",
    where: "Look for the plane mark on the radar and the world map, or pick Nearest airfield in the pause menu.",
  },
  {
    id: "boxing",
    title: "Boxing rings",
    body: "Step into a ring on foot and fight a ranked rival for prize money. Watch for the wind-up, then dodge, guard or counter.",
    keys: "E to step in. J jab, K hook, L guard, A D dodge",
    touch: "Box, then Fast, Heavy, Guard and Dodge",
    icon: "boxing",
    anchor: null,
    touchAnchor: null,
    where: "In the plazas. Get out of the car and walk up to the ropes.",
  },
  {
    id: "fountain",
    title: "Wishing fountains",
    body: "Toss a coin into a fountain for a small blessing: speed, double XP, a refill, or now and then a jackpot.",
    keys: "E next to a fountain",
    touch: "The Toss a coin button",
    icon: "fountain",
    anchor: null,
    touchAnchor: null,
    where: "In the plazas, on foot.",
  },
  {
    id: "coins",
    title: "Coins and levels",
    body: "Your real commits pay out coins every time you come back. Daily challenges, deliveries, bugs and bouts pay too. Spend them on premium cars in the garage and outfits in the boutique.",
    keys: "Esc, then Daily challenges or Garage",
    touch: "Pause, then Daily challenges or Garage",
    icon: "coins",
    anchor: "wallet",
    touchAnchor: "wallet",
  },
  {
    id: "weather",
    title: "Weather, time and photos",
    body: "Change the sky and the time of day whenever you like, and take a photo of the view to share.",
    keys: "V weather, N time of day, C photo",
    touch: "The weather and camera buttons",
    icon: "weather",
    anchor: "weather",
    touchAnchor: "weather",
  },
  {
    id: "menu",
    title: "The menu has the rest",
    body: "Directory, GitHub Today, saved places, the garage and this guide all live in the pause menu. Open How to play there any time.",
    keys: "Esc or P",
    touch: "The pause button",
    icon: "menu",
    anchor: "pause",
    touchAnchor: "pause",
  },
];

/** Things that get a one-line tip the first time the player meets them. */
export type TipId = "plane" | "air" | "fall" | "ring" | "fountain" | "boutique" | "stall" | "door";

export type Tip = { id: TipId; icon: GuideIcon; keys: string; touch: string };

export const TIPS: readonly Tip[] = [
  { id: "fall", icon: "chute", keys: "Press Space to open your parachute, then steer for the glowing ring.", touch: "Tap Chute to open your parachute, then steer for the glowing ring." },
  { id: "air", icon: "plane", keys: "Hold W to take off and climb, S to come down. Press F to jump out.", touch: "Hold Go to take off and Climb to gain height. Tap Jump to leave the plane." },
  { id: "plane", icon: "plane", keys: "This plane is yours to fly. Press F to climb in.", touch: "This plane is yours to fly. Tap Fly to climb in." },
  { id: "ring", icon: "boxing", keys: "A boxing ring. Press E to step in and fight for coins.", touch: "A boxing ring. Tap Box to step in and fight for coins." },
  { id: "fountain", icon: "fountain", keys: "A wishing fountain. Press E to toss a coin for a blessing.", touch: "A wishing fountain. Tap Toss a coin for a blessing." },
  { id: "boutique", icon: "stall", keys: "A boutique. Press E to open the wardrobe and try outfits on.", touch: "A boutique. Tap Wardrobe to try outfits on." },
  { id: "stall", icon: "stall", keys: "A street stall. Press E to see what it sells.", touch: "A street stall. Tap its button to see what it sells." },
  { id: "door", icon: "door", keys: "Press E to walk into this building. Click any building to see its card.", touch: "Tap Enter to walk into this building. Tap any building to see its card." },
];

/** True while the thing a tip is about is still next to the player. */
export function tipApplies(id: TipId, hud: HudState): boolean {
  switch (id) {
    case "fall":
      return hud.air === "fall";
    case "air":
      return hud.air === "taxi" || (hud.air === "plane" && !hud.dropping);
    case "plane":
      return hud.air === "none" && hud.nearPlane;
    case "ring":
      return hud.ring;
    case "fountain":
      return hud.fountain !== null;
    case "boutique":
      return hud.stall?.kind === "boutique";
    case "stall":
      return hud.stall !== null && hud.stall.kind !== "boutique";
    case "door":
      return hud.air === "none" && hud.nearby === null && hud.door !== null;
  }
}

/** The tip the current situation calls for, skipping the ones already shown. Never during a month or a bout. */
export function tipFor(hud: HudState, seen: readonly string[]): Tip | null {
  if (hud.phase !== "roam" || hud.boxing || hud.paused) return null;
  for (const tip of TIPS) {
    if (!seen.includes(tip.id) && tipApplies(tip.id, hud)) return tip;
  }
  return null;
}

export type GuideEntry = { title: string; text: string; keys: string; touch: string };

export type GuideGroup = { id: string; title: string; icon: GuideIcon; entries: GuideEntry[] };

/** The "How to play" panel: every feature, grouped. */
export const GUIDE_GROUPS: readonly GuideGroup[] = [
  {
    id: "drive",
    title: "Drive",
    icon: "car",
    entries: [
      { title: "Steer and go", text: "Brake again at a standstill to reverse.", keys: "W A S D / arrows", touch: "Left pad, Gas, Brake" },
      { title: "Push", text: "A burst of speed, charged by cubes.", keys: "Space", touch: "Push" },
      { title: "Month gates", text: "Drive under the gate to start a month, then collect its cubes before the clock ends. Chains multiply the score up to ×8; traffic and red barriers reset it.", keys: "Drive through", touch: "Drive through" },
      { title: "Deliveries", text: "Take a pull request from a PR desk and drive it to the drop-off before the timer runs out.", keys: "E at a PR desk", touch: "PR desk button" },
    ],
  },
  {
    id: "foot",
    title: "On foot",
    icon: "foot",
    entries: [
      { title: "Step out and back in", text: "Stop first. Stand by the car to get back in.", keys: "F", touch: "Step out / Get in" },
      { title: "Walk and run", text: "Run to get around faster.", keys: "W A S D, Shift to run", touch: "Left pad, Walk, Back" },
      { title: "Zapper", text: "Squash bugs for coins. The blue meter is its charge. Knocking bystanders over raises your heat and brings linter drones.", keys: "Space or J", touch: "Zap (hold)" },
      { title: "Taunt and talk", text: "Passers-by chat back, and some are real accounts you can visit.", keys: "Q, then E to visit", touch: "Taunt, Visit profile" },
    ],
  },
  {
    id: "fly",
    title: "Fly",
    icon: "plane",
    entries: [
      { title: "Find a plane", text: "One airfield per island, on the shore. It has a plane mark on the radar and the world map. The pause menu has a Nearest airfield shortcut.", keys: "Esc, Nearest airfield", touch: "Pause, Nearest airfield" },
      { title: "Take off", text: "Climb in, throttle up along the runway and the plane lifts off.", keys: "F, then hold W", touch: "Fly, then hold Go" },
      { title: "In the air", text: "Bank to turn. Come down gently over a runway or a street to land.", keys: "W climb, S descend, A D bank", touch: "Climb, Dive, left pad" },
      { title: "Jump and parachute", text: "Jump out, open the chute and steer for the glowing ring. A bullseye pays a bonus.", keys: "F jump, Space chute, S flare", touch: "Jump, Chute, Flare" },
      { title: "Drop in on another island", text: "Fast travel to a different island flies you over it. Jump when you are ready.", keys: "M, pick a district, F", touch: "Radar, pick a district, Jump" },
    ],
  },
  {
    id: "fight",
    title: "Fight",
    icon: "boxing",
    entries: [
      { title: "Boxing rings", text: "Walk up to a ring in a plaza and step in. Pay the entry fee, pick a rank and win the purse.", keys: "E", touch: "Box" },
      { title: "Punch", text: "Jabs are fast, hooks are slow and heavy. Both cost stamina.", keys: "J or Space jab, K hook", touch: "Fast, Heavy" },
      { title: "Defend", text: "Read the rival's wind-up. Dodge to make them miss, then counter while they are open.", keys: "L or S guard, A D dodge", touch: "Guard, Dodge" },
    ],
  },
  {
    id: "earn",
    title: "Earn and spend",
    icon: "coins",
    entries: [
      { title: "Payday", text: "Commits you made since your last visit are cashed in as coins when the game opens. Coming back every day builds a streak bonus.", keys: "Automatic", touch: "Automatic" },
      { title: "Daily challenges", text: "Three small goals a day. Claim the coins when one is done.", keys: "Esc, Daily challenges", touch: "Pause, Daily challenges" },
      { title: "Stalls", text: "Chai and snacks heal and buff you. The gear shop sells upgrades.", keys: "E at a stall", touch: "The stall's button" },
      { title: "Boutique and wardrobe", text: "Try any outfit on, buy the ones you like.", keys: "E at a boutique", touch: "Wardrobe" },
      { title: "Garage", text: "Pick your car and paint. Premium cars unlock with coins and levels.", keys: "Esc, Garage", touch: "Pause, Garage" },
      { title: "Wishing fountain", text: "A coin buys a random blessing.", keys: "E at a fountain", touch: "Toss a coin" },
    ],
  },
  {
    id: "explore",
    title: "Explore",
    icon: "map",
    entries: [
      { title: "Building cards", text: "Click or tap any building to see the repository or person behind it, then walk in for the full story.", keys: "Click, then E or Enter", touch: "Tap, then Enter" },
      { title: "World map", text: "Islands shows the game world, Real world puts the countries on a real map. Pick a district to fast travel.", keys: "M", touch: "Tap the radar" },
      { title: "Directory and saved places", text: "Search 100,000 repositories and people, and bookmark the ones you like.", keys: "Esc, Directory", touch: "Pause, Directory" },
      { title: "GitHub Today", text: "Newsstands and the pause menu carry trending repositories and headlines.", keys: "E at a newsstand", touch: "Tap a newsstand" },
      { title: "Weather and time", text: "Switch the sky between clear, rain, storm, snow and fog, and the hour between day, sunset and night.", keys: "V weather, N time", touch: "Weather button" },
      { title: "Photo mode", text: "Snap the view as a shareable postcard.", keys: "C", touch: "Camera button" },
    ],
  },
];
