/**
 * Boxing rules and the rival's AI, as plain data and functions: no three.js, no DOM, no clock of its
 * own. The engine feeds `stepBout` the player's intent every simulation step and drains `bout.events`.
 *
 * The rules in one breath: a jab is fast and light, a hook is slow and heavy, a raised guard soaks
 * most of a punch but costs stamina, and a well-timed dodge makes the puncher miss and leaves them
 * open for a harder counter. A jab does not stop a hook that is already on its way.
 */

export type BoxMove = "jab" | "hook";
export type BoxAct = "idle" | "jab" | "hook" | "block" | "dodge" | "hit" | "down";
export type BoxPhase = "intro" | "fight" | "rest" | "over";
export type BoxResult = "win" | "loss" | "draw";

export type MoveSpec = {
  /** Seconds from the start of the punch to the moment it lands. */
  wind: number;
  /** Seconds after landing before the puncher can act again. */
  recover: number;
  damage: number;
  /** Stamina it takes to throw. */
  cost: number;
  /** Seconds the target reels when it lands clean. */
  stun: number;
  /** Stamina a guard loses soaking it. */
  guardCost: number;
};

/** The player's punches. The rival shares damage, cost and stun, and winds up slower (see its tier). */
export const MOVES: Record<BoxMove, MoveSpec> = {
  jab: { wind: 0.14, recover: 0.24, damage: 6, cost: 9, stun: 0.12, guardCost: 5 },
  hook: { wind: 0.38, recover: 0.44, damage: 15, cost: 20, stun: 0.4, guardCost: 13 },
};

export const DODGE = { total: 0.42, safeFrom: 0.03, safeTo: 0.34, cost: 10 };
export const ROUNDS = 3;
export const ROUND_SECONDS = 35;
export const REST_SECONDS = 4;
export const INTRO_SECONDS = 1.6;
/** Seconds a fighter stays open after missing a dodged punch. */
const OPEN_SECONDS = 0.9;
const COUNTER_BONUS = 1.6;
const GUARD_SOAK = 0.15;
/** A punch thrown on empty lungs lands with this share of its weight. */
const TIRED_FORCE = 0.45;
/** Seconds the rival stays riled after a clean hit: it answers pressure with hooks. */
const RILED_SECONDS = 1.3;
const INPUT_BUFFER = 0.18;
const PLAYER_HEALTH = 100;

export type BoxTier = {
  /** Named after the dev ranks; each one unlocks by beating the one before. */
  name: string;
  fee: number;
  prize: number;
  xp: number;
  health: number;
  /** Multiplies the rival's damage. */
  power: number;
  /** Wind-up of the rival's jab and hook: the time the player has to read it. */
  jabWind: number;
  hookWind: number;
  /** Seconds the rival waits between attacks, picked between the two. */
  pauseMin: number;
  pauseMax: number;
  /** Chance it raises its guard when it sees a punch coming. */
  guard: number;
  /** Chance it slips a hook and counters. */
  slip: number;
  /** Chance a jab is followed straight away by another punch. */
  combo: number;
};

export const BOX_TIERS: BoxTier[] = [
  { name: "Intern", fee: 10, prize: 25, xp: 40, health: 80, power: 0.7, jabWind: 0.62, hookWind: 1.05, pauseMin: 1.5, pauseMax: 2.6, guard: 0.1, slip: 0, combo: 0 },
  { name: "Junior Dev", fee: 20, prize: 55, xp: 70, health: 100, power: 0.85, jabWind: 0.54, hookWind: 0.94, pauseMin: 1.25, pauseMax: 2.2, guard: 0.22, slip: 0, combo: 0.1 },
  { name: "Developer", fee: 40, prize: 100, xp: 110, health: 120, power: 1, jabWind: 0.47, hookWind: 0.84, pauseMin: 1.0, pauseMax: 1.9, guard: 0.34, slip: 0.1, combo: 0.2 },
  { name: "Senior Dev", fee: 70, prize: 170, xp: 160, health: 140, power: 1.15, jabWind: 0.41, hookWind: 0.74, pauseMin: 0.8, pauseMax: 1.6, guard: 0.46, slip: 0.18, combo: 0.3 },
  { name: "Staff Engineer", fee: 110, prize: 280, xp: 240, health: 165, power: 1.3, jabWind: 0.35, hookWind: 0.64, pauseMin: 0.6, pauseMax: 1.3, guard: 0.56, slip: 0.25, combo: 0.42 },
];

export function boxTier(index: number): BoxTier {
  return BOX_TIERS[Math.max(0, Math.min(BOX_TIERS.length - 1, Math.floor(Number.isFinite(index) ? index : 0)))];
}

export type Fighter = {
  health: number;
  maxHealth: number;
  /** 0..100 */
  stamina: number;
  act: BoxAct;
  /** Seconds spent in `act`. */
  t: number;
  /** Which way a dodge leans. */
  side: -1 | 1;
  /** Wind-up and full length of the punch being thrown. */
  wind: number;
  total: number;
  /** The punch being thrown has already landed, missed or been blocked. */
  resolved: boolean;
  /** 0..1 weight behind the punch being thrown: less when it was thrown tired. */
  force: number;
  /** How long a "hit" lasts. */
  hold: number;
  /** Seconds left of being open to a counter. */
  open: number;
};

export type BoxEvent =
  | { type: "bell" }
  | { type: "punch"; heavy: boolean; onPlayer: boolean }
  | { type: "block"; onPlayer: boolean }
  | { type: "miss" }
  | { type: "ko"; onPlayer: boolean };

/** What the player is asking for this step. `punch` and `dodge` are presses, `block` is held. */
export type BoxIntent = { punch: BoxMove | null; dodge: -1 | 0 | 1; block: boolean };

export type Bout = {
  tier: number;
  phase: BoxPhase;
  /** 1-based. */
  round: number;
  /** Seconds left in the phase. */
  clock: number;
  player: Fighter;
  rival: Fighter;
  result: BoxResult | null;
  /** The bout ended with someone on the canvas, not on the cards. */
  ko: boolean;
  /** Filled by `stepBout`; the caller reads them and sets `length = 0`. */
  events: BoxEvent[];
  /** A short call-out for the HUD ("Counter!"); `noteId` changes with every new one. */
  note: string;
  noteId: number;
  /** The player's last press, kept for a moment so a press just before recovering still counts. */
  queued: BoxMove | "left" | "right" | null;
  queuedFor: number;
  /** Rival AI: seconds until its next attack, whether it has reacted to the punch in the air, and timers. */
  wait: number;
  judged: boolean;
  guardFor: number;
  slipIn: number;
  riled: number;
};

function fighter(health: number): Fighter {
  return { health, maxHealth: health, stamina: 100, act: "idle", t: 0, side: 1, wind: 0, total: 0, resolved: true, force: 1, hold: 0, open: 0 };
}

export function createBout(tierIndex: number): Bout {
  const tier = Math.max(0, Math.min(BOX_TIERS.length - 1, Math.floor(tierIndex)));
  return {
    tier,
    phase: "intro",
    round: 1,
    clock: INTRO_SECONDS,
    player: fighter(PLAYER_HEALTH),
    rival: fighter(BOX_TIERS[tier].health),
    result: null,
    ko: false,
    events: [],
    note: "",
    noteId: 0,
    queued: null,
    queuedFor: 0,
    wait: 1.2,
    judged: false,
    guardFor: 0,
    slipIn: -1,
    riled: 0,
  };
}

/** The rival's punch that is still winding up, for the HUD's warning. */
export function tellOf(bout: Bout): BoxMove | null {
  const rival = bout.rival;
  return bout.phase === "fight" && (rival.act === "jab" || rival.act === "hook") && !rival.resolved ? rival.act : null;
}

/**
 * Where a punch is in its swing: 0 at rest, down to -1 as it is drawn back, up to 1 at the moment it
 * lands, and back to 0 through the recovery.
 */
export function punchPhase(f: Fighter): number {
  if (f.act !== "jab" && f.act !== "hook") return 0;
  if (f.t >= f.wind) return Math.max(0, 1 - (f.t - f.wind) / Math.max(0.01, f.total - f.wind));
  const u = f.t / Math.max(0.01, f.wind);
  if (u < 0.65) {
    const k = u / 0.65;
    return -k * (2 - k);
  }
  return -1 + 2 * ((u - 0.65) / 0.35);
}

function say(bout: Bout, text: string) {
  bout.note = text;
  bout.noteId += 1;
}

function rest(f: Fighter) {
  f.act = "idle";
  f.t = 0;
  f.resolved = true;
}

function throwPunch(f: Fighter, move: BoxMove, wind: number) {
  f.act = move;
  f.t = 0;
  f.wind = wind;
  f.total = wind + MOVES[move].recover;
  f.resolved = false;
  f.force = TIRED_FORCE + (1 - TIRED_FORCE) * (f.stamina / 100);
  f.stamina = Math.max(0, f.stamina - MOVES[move].cost);
}

function dodge(f: Fighter, side: -1 | 1) {
  f.act = "dodge";
  f.t = 0;
  f.side = side;
  f.stamina = Math.max(0, f.stamina - DODGE.cost);
}

/** `attacker`'s punch arrives at `target`. */
function strike(bout: Bout, attacker: Fighter, target: Fighter, move: BoxMove, power: number, onPlayer: boolean) {
  if (target.act === "down") return;
  const spec = MOVES[move];
  if (target.act === "dodge" && target.t >= DODGE.safeFrom && target.t <= DODGE.safeTo) {
    attacker.open = OPEN_SECONDS;
    bout.events.push({ type: "miss" });
    say(bout, onPlayer ? "Dodged! Counter now" : "Slipped it!");
    return;
  }
  let damage = spec.damage * power * attacker.force;
  if (target.act === "block" && target.stamina > 0) {
    target.stamina = Math.max(0, target.stamina - spec.guardCost);
    target.health -= damage * GUARD_SOAK;
    bout.events.push({ type: "block", onPlayer });
    if (target.stamina <= 0) {
      target.act = "hit";
      target.t = 0;
      target.hold = 0.5;
      say(bout, onPlayer ? "Guard broken!" : "You broke the guard!");
    } else if (onPlayer) say(bout, "Blocked");
  } else {
    const counter = target.open > 0;
    if (counter) damage *= COUNTER_BONUS;
    target.health -= damage;
    // A jab does not stop a hook that is already on its way.
    const committed = target.act === "hook" && !target.resolved && move === "jab";
    if (!committed) {
      target.act = "hit";
      target.t = 0;
      target.hold = spec.stun;
    }
    if (!onPlayer) bout.riled = RILED_SECONDS;
    bout.events.push({ type: "punch", heavy: move === "hook" || counter, onPlayer });
    if (counter && !onPlayer) say(bout, "Counter!");
    else if (move === "hook" && !onPlayer) say(bout, "Big hook!");
  }
  if (target.health <= 0) {
    target.health = 0;
    target.act = "down";
    target.t = 0;
  }
}

function advance(bout: Bout, f: Fighter, other: Fighter, power: number, isPlayer: boolean, dt: number) {
  f.t += dt;
  f.open = Math.max(0, f.open - dt);
  if (f.act === "jab" || f.act === "hook") {
    if (!f.resolved && f.t >= f.wind) {
      f.resolved = true;
      strike(bout, f, other, f.act, power, !isPlayer);
    }
    if (f.t >= f.total) rest(f);
  } else if (f.act === "dodge") {
    if (f.t >= DODGE.total) rest(f);
  } else if (f.act === "hit") {
    if (f.t >= f.hold) rest(f);
  } else if (f.act === "block") {
    f.stamina = Math.min(100, f.stamina + dt * 5);
  } else if (f.act === "idle") {
    f.stamina = Math.min(100, f.stamina + dt * 16);
  }
}

function steerPlayer(bout: Bout, intent: BoxIntent, dt: number) {
  const p = bout.player;
  if (intent.punch) {
    bout.queued = intent.punch;
    bout.queuedFor = INPUT_BUFFER;
  } else if (intent.dodge !== 0) {
    bout.queued = intent.dodge < 0 ? "left" : "right";
    bout.queuedFor = INPUT_BUFFER;
  }
  const free = p.act === "idle" || p.act === "block";
  if (free && bout.queued) {
    const want = bout.queued;
    bout.queued = null;
    if (want === "jab" || want === "hook") {
      if (p.stamina >= MOVES[want].cost) throwPunch(p, want, MOVES[want].wind);
      else say(bout, "Out of breath");
    } else if (p.stamina >= DODGE.cost) dodge(p, want === "left" ? -1 : 1);
    else say(bout, "Out of breath");
  } else if (free) {
    // A guard stays up until it is beaten down, and takes a little breath to raise.
    const guard = intent.block && (p.act === "block" ? p.stamina > 0 : p.stamina >= 8);
    if (guard !== (p.act === "block")) {
      p.act = guard ? "block" : "idle";
      p.t = 0;
    }
  }
  if (bout.queued) {
    bout.queuedFor -= dt;
    if (bout.queuedFor <= 0) bout.queued = null;
  }
}

function steerRival(bout: Bout, tier: BoxTier, rng: () => number, dt: number) {
  const r = bout.rival;
  const p = bout.player;
  const incoming = (p.act === "jab" || p.act === "hook") && !p.resolved;
  if (!incoming) {
    bout.judged = false;
    bout.slipIn = -1;
  }
  if (r.act === "block") {
    bout.guardFor -= dt;
    if (bout.guardFor <= 0) rest(r);
    return;
  }
  bout.riled = Math.max(0, bout.riled - dt);
  // Reeling still counts toward its next attack, so pressure is answered.
  if (r.act === "hit") bout.wait -= dt;
  if (r.act !== "idle") return;
  bout.wait -= dt;
  if (bout.slipIn >= 0) {
    bout.slipIn -= dt;
    if (bout.slipIn <= 0) {
      bout.slipIn = -1;
      dodge(r, rng() < 0.5 ? -1 : 1);
      // The counter comes straight after the slip.
      bout.wait = Math.min(bout.wait, 0.05);
    }
    return;
  }
  // One look at each punch: guard it, slip it, or carry on.
  if (incoming && !bout.judged) {
    bout.judged = true;
    const left = p.wind - p.t;
    if (r.open <= 0 && r.stamina > MOVES[p.act === "hook" ? "hook" : "jab"].guardCost) {
      const roll = rng();
      if (p.act === "hook" && roll < tier.slip && r.stamina >= DODGE.cost) {
        bout.slipIn = Math.max(0, left - 0.14);
        return;
      }
      if (roll < tier.slip + tier.guard) {
        r.act = "block";
        r.t = 0;
        bout.guardFor = left + 0.25;
        return;
      }
    }
  }
  if (bout.wait > 0) return;
  const hook = r.stamina >= MOVES.hook.cost && rng() < (p.act === "block" ? 0.6 : bout.riled > 0 ? 0.75 : 0.34);
  const move: BoxMove = hook ? "hook" : "jab";
  if (r.stamina < MOVES[move].cost) {
    bout.wait = 0.6;
    return;
  }
  throwPunch(r, move, move === "hook" ? tier.hookWind : tier.jabWind);
  const follow = move === "jab" && rng() < tier.combo;
  // The wait only runs down while the rival is standing ready, so it starts after the recovery.
  bout.wait = follow ? 0.08 : tier.pauseMin + (tier.pauseMax - tier.pauseMin) * rng();
}

function finish(bout: Bout, result: BoxResult, ko: boolean) {
  bout.phase = "over";
  bout.clock = 0;
  bout.result = result;
  bout.ko = ko;
  bout.queued = null;
  bout.events.push({ type: "bell" });
}

/** Advances the bout by `dt` seconds. `rng` returns 0..1 (the rival's choices). */
export function stepBout(bout: Bout, dt: number, intent: BoxIntent, rng: () => number) {
  const p = bout.player;
  const r = bout.rival;
  if (bout.phase === "over") {
    // Whoever is down keeps falling; nothing else moves.
    p.t += dt;
    r.t += dt;
    return;
  }
  if (bout.phase === "intro" || bout.phase === "rest") {
    bout.clock -= dt;
    if (bout.clock <= 0) {
      if (bout.phase === "rest") bout.round += 1;
      bout.phase = "fight";
      bout.clock = ROUND_SECONDS;
      bout.wait = 0.9 + rng() * 0.6;
      bout.events.push({ type: "bell" });
      say(bout, `Round ${bout.round}`);
    }
    return;
  }

  const tier = BOX_TIERS[bout.tier];
  bout.clock -= dt;
  steerPlayer(bout, intent, dt);
  steerRival(bout, tier, rng, dt);
  advance(bout, p, r, 1, true, dt);
  if (r.act !== "down") advance(bout, r, p, tier.power, false, dt);

  if (r.act === "down" || p.act === "down") {
    // Both down in the same instant cannot happen: the rival does not swing once it is down.
    const lost = p.act === "down";
    rest(lost ? r : p);
    bout.events.push({ type: "ko", onPlayer: lost });
    say(bout, lost ? "Knocked out" : "Knockout!");
    finish(bout, lost ? "loss" : "win", true);
    return;
  }
  if (bout.clock > 0) return;
  if (bout.round >= ROUNDS) {
    const edge = p.health / p.maxHealth - r.health / r.maxHealth;
    rest(p);
    rest(r);
    say(bout, edge > 0.02 ? "You win on points" : edge < -0.02 ? "Lost on points" : "A draw");
    finish(bout, edge > 0.02 ? "win" : edge < -0.02 ? "loss" : "draw", false);
    return;
  }
  bout.phase = "rest";
  bout.clock = REST_SECONDS;
  bout.queued = null;
  bout.events.push({ type: "bell" });
  say(bout, `End of round ${bout.round}`);
  for (const f of [p, r]) {
    rest(f);
    f.open = 0;
    f.stamina = 100;
    f.health = Math.min(f.maxHealth, f.health + f.maxHealth * 0.15);
  }
}
