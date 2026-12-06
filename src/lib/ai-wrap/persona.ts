import type { MascotId, MascotPose } from "@/engine/art";
import {
  FAILS,
  FREQUENCIES,
  MODES,
  PROMPT_STYLES,
  TRUSTS,
  USES,
  WHENS,
  cleanText,
  toolDef,
  usableTools,
  type AiAnswers,
  type FailId,
  type FrequencyId,
  type ModeId,
  type PromptId,
  type ToolDef,
  type ToolKind,
  type TrustId,
  type UseId,
  type WhenId,
} from "./questions";

export type PersonaId =
  | "vibe"
  | "duck"
  | "reviewer"
  | "wrangler"
  | "tab"
  | "midnight"
  | "sommelier"
  | "novelist"
  | "forecaster"
  | "librarian"
  | "detective"
  | "alchemist";

export type Persona = {
  id: PersonaId;
  name: string;
  line: string;
  traits: [string, string, string];
  mascot: MascotId;
  pose: MascotPose;
};

/** Order matters: it is the tie-break when two personas score the same. */
export const PERSONAS: Persona[] = [
  {
    id: "wrangler",
    name: "The Agent Wrangler",
    line: "You hand out tasks, pour a coffee and come back to a diff. Management suits you.",
    traits: ["delegates boldly", "reviews diffs", "many tabs, one plan"],
    mascot: "pip",
    pose: "cool",
  },
  {
    id: "vibe",
    name: "The Vibe Coder",
    line: "You describe the weather you want and ship whatever falls from the sky. Somehow, it holds.",
    traits: ["ships on instinct", "fearless", "fast"],
    mascot: "ember",
    pose: "cheer",
  },
  {
    id: "reviewer",
    name: "The Reviewer-in-Chief",
    line: "Nothing merges without your raised eyebrow. The model writes; you hold the red pen.",
    traits: ["reads the diff", "trusts tests", "hard to fool"],
    mascot: "pip",
    pose: "proud",
  },
  {
    id: "duck",
    name: "The Rubber-Duck Whisperer",
    line: "You think out loud and the answer wanders in. Half the time you solve it yourself mid-sentence.",
    traits: ["talks it through", "patient", "asks why"],
    mascot: "mote",
    pose: "happy",
  },
  {
    id: "tab",
    name: "The Tab-Key Virtuoso",
    line: "Your most-pressed key finishes your sentences. The two of you have a rhythm now.",
    traits: ["in the flow", "economical", "tab, tab, tab"],
    mascot: "pip",
    pose: "happy",
  },
  {
    id: "midnight",
    name: "The Midnight Prompter",
    line: "Your best ideas clock in after dark, and something is always awake to hear them.",
    traits: ["nocturnal", "persistent", "one more prompt"],
    mascot: "mote",
    pose: "sleepy",
  },
  {
    id: "sommelier",
    name: "The Model Sommelier",
    line: "A model for every mood. You can taste the difference, and you will explain it at parties.",
    traits: ["well stocked", "curious", "strong opinions"],
    mascot: "sprout",
    pose: "cool",
  },
  {
    id: "novelist",
    name: "The Prompt Novelist",
    line: "Context, constraints, three examples and a kind sign-off. Your prompts deserve a bookshelf.",
    traits: ["thorough", "well briefed", "never vague"],
    mascot: "sprout",
    pose: "proud",
  },
  {
    id: "detective",
    name: "The Screenshot Detective",
    line: "Why describe the bug when you can show the crime scene? Exhibit A: one red squiggle.",
    traits: ["shows, not tells", "visual", "case closed"],
    mascot: "ember",
    pose: "shocked",
  },
  {
    id: "librarian",
    name: "The Research Librarian",
    line: "Every question opens six more. You end the year knowing things you never planned to learn.",
    traits: ["always learning", "cites sources", "tab hoarder"],
    mascot: "sprout",
    pose: "happy",
  },
  {
    id: "forecaster",
    name: "The Careful Forecaster",
    line: "You check the sky before you trust the forecast. AI is one tool in the drawer, not the whole workshop.",
    traits: ["measured", "hands-on", "picks the moment"],
    mascot: "mote",
    pose: "idle",
  },
  {
    id: "alchemist",
    name: "The Everyday Alchemist",
    line: "Emails, plans, odd questions at odd hours. You turn small asks into a lighter week.",
    traits: ["practical", "resourceful", "gets it done"],
    mascot: "ember",
    pose: "happy",
  },
];

const FALLBACK: PersonaId = "alchemist";

/** Deterministic persona scores for a set of answers (higher wins, PERSONAS order breaks ties). */
export function scorePersonas(a: AiAnswers): Record<PersonaId, number> {
  const tools = usableTools(a).map((id) => toolDef(id, a.otherTool));
  const main = a.main ? toolDef(a.main, a.otherTool) : null;
  const has = (id: string) => tools.some((tool) => tool.id === id);
  const kinds = (kind: ToolKind) => tools.filter((tool) => tool.kind === kind).length;
  const did = (id: UseId) => a.uses.includes(id);
  const top = a.topUse;
  const share = a.codes ? a.aiShare : null;
  const busy = a.frequency === "many" || a.frequency === "always";
  const softTop = top === "life" || top === "design" || top === "writing" || top === "brainstorm";

  return {
    wrangler:
      (a.mode === "agent" ? 3 : 0) + Math.min(2, kinds("agent")) + (main?.kind === "agent" ? 1 : 0) + (busy ? 0.75 : 0) + (a.promptStyle === "spec" ? 1 : 0),
    vibe:
      (a.trust === "ship" ? 3 : a.trust === "skim" ? 1.25 : 0) +
      (share !== null ? (share >= 75 ? 2 : share >= 50 ? 1 : 0) : 0) +
      (a.promptStyle === "fixit" ? 1.5 : 0) +
      Math.min(2, kinds("builder")) +
      (main?.kind === "builder" ? 1 : 0),
    reviewer:
      (a.trust === "read" ? 3 : a.trust === "test" ? 2 : 0) + (top === "review" ? 3 : did("review") ? 1.5 : 0) + (share !== null && share >= 20 && share <= 60 ? 0.5 : 0),
    duck:
      (a.mode === "chat" ? 2 : 0) +
      (top === "debugging" ? 2.5 : did("debugging") ? 1.25 : 0) +
      (did("brainstorm") ? 1 : 0) +
      (did("learning") ? 0.5 : 0) +
      (main?.kind === "chat" ? 0.5 : 0),
    tab: (a.mode === "autocomplete" ? 3.5 : 0) + (has("copilot") ? 1 : 0) + (main?.kind === "editor" ? 0.75 : 0) + (a.promptStyle === "oneliner" ? 1 : 0),
    midnight: (a.when === "night" ? 3.5 : a.when === "evening" ? 0.5 : 0) + (busy ? 1 : 0),
    sommelier: (tools.length >= 8 ? 5 : tools.length >= 6 ? 4 : tools.length >= 5 ? 3 : tools.length >= 4 ? 1.5 : 0) + (a.mode === "mix" ? 0.75 : 0),
    novelist: (a.promptStyle === "essay" ? 3.25 : a.promptStyle === "spec" ? 0.5 : 0) + (top === "writing" ? 2 : did("writing") ? 1 : 0),
    detective: (a.promptStyle === "screenshot" ? 3.5 : 0) + (did("debugging") ? 1 : 0) + (did("design") ? 0.75 : 0),
    librarian:
      (top === "research" ? 3 : did("research") ? 1 : 0) + (top === "learning" ? 2.5 : did("learning") ? 1 : 0) + (main?.kind === "search" ? 1.5 : kinds("search") > 0 ? 0.75 : 0),
    forecaster:
      (a.frequency === "rarely" ? 3.25 : a.frequency === "weekly" ? 1.5 : 0) + (share !== null && share <= 15 ? 1.5 : 0) + (a.trust === "read" ? 0.75 : 0) + (tools.length === 1 ? 0.5 : 0),
    alchemist: (!a.codes ? 2.5 : 0) + (softTop ? 2 : 0) + (did("life") ? 1 : 0) + (top === "data" ? 1.5 : 0),
  };
}

export function pickPersona(a: AiAnswers): Persona {
  const scores = scorePersonas(a);
  let best: Persona | null = null;
  let bestScore = 0;
  for (const persona of PERSONAS) {
    const score = scores[persona.id];
    if (score > bestScore) {
      best = persona;
      bestScore = score;
    }
  }
  if (!best || bestScore < 2) best = PERSONAS.find((persona) => persona.id === FALLBACK) ?? PERSONAS[0];
  return best;
}

/* ------------------------------------------------------------------------------------------------
 * Copy tables (the almanac voice)
 * ---------------------------------------------------------------------------------------------- */

const KIND_LABEL: Record<ToolKind, string> = {
  chat: "Chat assistant",
  editor: "Editor companion",
  agent: "Coding agent",
  builder: "App builder",
  search: "Research engine",
  media: "Image maker",
  other: "Off the map",
};

const MAIN_LINE: Record<ToolKind, string> = {
  chat: "First tab of the day, last question of the night. If loyalty cards existed, you'd be owed a coffee.",
  editor: "It lived in your editor and finished more of your thoughts than you'd care to admit.",
  agent: "You gave it the keys, and it mostly brought the car back in one piece.",
  builder: "You described it, it built it. Somewhere a blank canvas is still waiting for you.",
  search: "Citations or it didn't happen. You asked, it fetched, you learned.",
  media: "You typed a sentence and got a picture. It still feels like a small magic trick.",
  other: "An off-the-map pick. Our meteorologists are still studying this front.",
};

const USE_SHORT: Record<UseId, string> = {
  coding: "Writing code",
  debugging: "Debugging",
  review: "Code review",
  writing: "Writing",
  learning: "Learning",
  research: "Research",
  brainstorm: "Brainstorming",
  design: "Design",
  data: "Data",
  life: "Life admin",
};

const USE_LINE: Record<UseId, string> = {
  coding: "Mostly, you built things. Your keyboard is grateful for the help.",
  debugging: "Mostly, you chased bugs. It's nice to have company at the crime scene.",
  review: "Mostly, you wanted a second pair of eyes. A wise habit in any weather.",
  writing: "Mostly, you wrote. Every blank page got a friendlier first draft.",
  learning: "Mostly, you learned. The most patient tutor you've ever had never once sighed.",
  research: "Mostly, you dug. Down the rabbit hole, with a very well-read torch.",
  brainstorm: "Mostly, you tossed ideas around. Some of them were even good.",
  design: "Mostly, you made things look right. Pixels were nudged; moods were boarded.",
  data: "Mostly, you tamed data. The spreadsheets never saw it coming.",
  life: "Mostly, you ran your life with it. Emails answered, plans made, dinner decided.",
};

const FREQ_HEAD: Record<FrequencyId, string> = {
  rarely: "Scattered showers",
  weekly: "A steady drizzle",
  daily: "Daily rain",
  many: "Rolling storms",
  always: "A permanent monsoon",
};

const WHEN_LINE: Record<WhenId, string> = {
  morning: "Coffee first, prompt second. You front-load the thinking while the day is still quiet.",
  afternoon: "The post-lunch push. When the energy dips, the prompts pick up the slack.",
  evening: "Sundown is when the real questions come out. The meetings are over; the work begins.",
  night: "The house is quiet, the cursor is blinking, and nothing asks why you're still up.",
  all: "No pattern detected. This front never fully passes, it just changes shape.",
};

const WHEN_TAIL: Record<WhenId, string> = {
  morning: "before lunch",
  afternoon: "through the afternoon",
  evening: "after sundown",
  night: "after dark",
  all: "around the clock",
};

const PROMPT_QUIP: Record<PromptId, string> = {
  oneliner: "Few words, high hopes.",
  essay: "Context is a love language.",
  screenshot: "A picture is worth a thousand tokens.",
  fixit: "Two words. Infinite trust.",
  spec: "A tidy brief for an untidy problem.",
};

const MODE_QUIP: Record<ModeId, string> = {
  agent: "Delegate first, review later.",
  chat: "A good conversation gets you most of the way.",
  autocomplete: "Tab, tab, tab, ship.",
  mix: "Right tool, right cloud.",
};

const TRUST_QUIP: Record<TrustId, string> = {
  ship: "Confidence is a deployment strategy.",
  skim: "A glance, a nod, a merge.",
  test: "Trust, but verify.",
  read: "Nothing gets past you. Nothing.",
};

const FAIL_SHORT: Record<FailId, string> = {
  invented: "The imaginary function",
  confident: "Confidently wrong",
  whack: "Fix one, break two",
  apology: "“You're absolutely right!”",
  rewrite: "The surprise rewrite",
  deleted: "The vanishing file",
  none: "Suspiciously fine",
};

const FAIL_QUIP: Record<FailId, string> = {
  invented: "A lovely function. It never existed.",
  confident: "Beautifully formatted, though.",
  whack: "Bug whack-a-mole, the home edition.",
  apology: "And then it did it again.",
  rewrite: "Asked for a tweak, got a renovation.",
  deleted: "Gone, but version-controlled. Hopefully.",
  none: "No incidents to report. We're as surprised as you.",
};

const USE_TIERS = ["prevailing", "steady", "steady", "scattered", "scattered", "scattered", "passing", "passing", "passing", "passing"];
const USE_WEIGHTS = [1, 0.78, 0.64, 0.53, 0.45, 0.39, 0.34, 0.3, 0.27, 0.24];

/* ------------------------------------------------------------------------------------------------
 * Derived facts
 * ---------------------------------------------------------------------------------------------- */

export type ToolView = ToolDef & { rank: number; isMain: boolean; kindLabel: string };
export type UseView = { id: UseId; label: string; tier: string; weight: number };
export type StyleRow = { label: string; value: string; quip: string };

export type AiFacts = {
  /** Ranked: the main tool first, then the rest in the order they were named. */
  tools: ToolView[];
  main: ToolView;
  mainLine: string;
  rosterLine: string;
  /** Ranked: the top use first, then the rest in the order they were named. */
  uses: UseView[];
  useLine: string;
  frequency: FrequencyId;
  frequencyLabel: string;
  when: WhenId;
  whenLabel: string;
  rhythmHead: string;
  /** e.g. "Many times a day, mostly after dark." */
  rhythmSub: string;
  rhythmLine: string;
  /** e.g. "Rolling storms after dark". */
  forecast: string;
  codes: boolean;
  aiShare: number | null;
  shareLine: string;
  styleRows: StyleRow[];
  persona: Persona;
  word: string;
  /** Label/value pairs for the summary card, most important first. */
  summary: { label: string; value: string }[];
  /** Stable seed for decorative jitter. */
  seed: number;
};

function rosterLine(count: number): string {
  if (count <= 1) return "One model, one loyalty. Monogamy is underrated.";
  if (count <= 3) return "A tight crew. Everyone knows their job.";
  if (count <= 6) return "A healthy rotation. Different skies, different umbrellas.";
  return "More assistants than a film set. Every one of them got a call.";
}

function shareLine(share: number): string {
  if (share <= 5) return "Hand-rolled, start to finish. Artisanal code.";
  if (share <= 25) return "A light seasoning. You did the cooking.";
  if (share <= 50) return "A fair split. Pair programming, more or less.";
  if (share <= 75) return "More theirs than yours, and you directed every scene.";
  if (share < 100) return "You steered. Something else did most of the typing.";
  return "All of it. You are now, officially, management.";
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items[0] ?? "";
  return `${items.slice(0, -1).join(", ")} & ${items[items.length - 1]}`;
}

function seedOf(a: AiAnswers): number {
  const text = [a.tools.join(","), a.main, a.uses.join(","), a.frequency, a.when, a.word].join("|");
  let h = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const cache = new WeakMap<AiAnswers, AiFacts>();

/** Everything the cards show, derived purely from the answers. */
export function deriveFacts(a: AiAnswers): AiFacts {
  const hit = cache.get(a);
  if (hit) return hit;

  const ids = usableTools(a);
  const mainId = a.main && ids.includes(a.main) ? a.main : (ids[0] ?? "other");
  const ordered = [mainId, ...ids.filter((id) => id !== mainId)];
  const tools: ToolView[] = ordered.map((id, i) => {
    const def = toolDef(id, a.otherTool);
    return { ...def, rank: i + 1, isMain: i === 0, kindLabel: KIND_LABEL[def.kind] };
  });
  const main = tools[0];

  const topUse = a.topUse && a.uses.includes(a.topUse) ? a.topUse : (a.uses[0] ?? null);
  const useIds = topUse ? [topUse, ...a.uses.filter((id) => id !== topUse)] : [];
  const uses: UseView[] = useIds.map((id, i) => ({
    id,
    label: USES.find((item) => item.id === id)?.label ?? id,
    tier: USE_TIERS[Math.min(i, USE_TIERS.length - 1)],
    weight: USE_WEIGHTS[Math.min(i, USE_WEIGHTS.length - 1)],
  }));

  const frequency = a.frequency ?? "daily";
  const when = a.when ?? "all";
  const frequencyLabel = FREQUENCIES.find((item) => item.id === frequency)?.label ?? "";
  const whenLabel = WHENS.find((item) => item.id === when)?.label ?? "";
  const aiShare = a.codes ? a.aiShare : null;

  const styleRows: StyleRow[] = [];
  if (a.promptStyle) styleRows.push({ label: "Prompt style", value: PROMPT_STYLES.find((item) => item.id === a.promptStyle)?.label ?? "", quip: PROMPT_QUIP[a.promptStyle] });
  if (a.mode) styleRows.push({ label: "Preferred mode", value: MODES.find((item) => item.id === a.mode)?.label ?? "", quip: MODE_QUIP[a.mode] });
  if (a.trust) styleRows.push({ label: "Trust level", value: TRUSTS.find((item) => item.id === a.trust)?.label ?? "", quip: TRUST_QUIP[a.trust] });
  if (a.fail && FAILS.some((item) => item.id === a.fail)) styleRows.push({ label: "Fail of the year", value: FAIL_SHORT[a.fail], quip: FAIL_QUIP[a.fail] });

  const persona = pickPersona(a);
  const word = cleanText(a.word);
  const forecast = `${FREQ_HEAD[frequency]} ${WHEN_TAIL[when]}`;

  const others = tools.slice(1, 4).map((tool) => tool.name);
  const more = tools.length - 1 - others.length;
  const rosterValue =
    tools.length === 1 ? "Just the one" : `${tools.length} tools · ${others.join(", ")}${more > 0 ? ` +${more}` : ""}`;
  const useNames = uses.map((item) => USE_SHORT[item.id]);
  const usesValue = useNames.length <= 1 ? (useNames[0] ?? "A bit of everything") : `${useNames[0]}, then ${joinList(useNames.slice(1, 3)).toLowerCase()}`;

  const summary: { label: string; value: string }[] = [
    { label: "Prevailing model", value: main.name },
    { label: "Roster", value: rosterValue },
    { label: "Mostly for", value: usesValue },
    { label: "Rhythm", value: `${frequencyLabel} · ${whenLabel.toLowerCase()}` },
  ];
  if (aiShare !== null) summary.push({ label: "AI-assisted code", value: `${aiShare}% (own estimate)` });
  for (const row of styleRows) summary.push({ label: row.label, value: row.value });
  if (word) summary.push({ label: "In a word", value: `“${word}”` });

  const facts: AiFacts = {
    tools,
    main,
    mainLine: MAIN_LINE[main.kind],
    rosterLine: rosterLine(tools.length),
    uses,
    useLine: topUse ? USE_LINE[topUse] : "",
    frequency,
    frequencyLabel,
    when,
    whenLabel,
    rhythmHead: FREQ_HEAD[frequency],
    rhythmSub: `${frequencyLabel}, ${when === "all" ? "" : "mostly "}${WHEN_TAIL[when]}.`,
    rhythmLine: WHEN_LINE[when],
    forecast,
    codes: a.codes,
    aiShare,
    shareLine: aiShare !== null ? shareLine(aiShare) : "",
    styleRows,
    persona,
    word,
    summary,
    seed: seedOf(a),
  };
  cache.set(a, facts);
  return facts;
}

/** Plain-text line for the share sheet. */
export function shareText(a: AiAnswers, year: number): string {
  const facts = deriveFacts(a);
  return `My ${year} with AI: ${facts.persona.name}. Prevailing model: ${facts.main.name}. Forecast: ${facts.forecast.toLowerCase()}. (Self-reported, obviously.)`;
}
