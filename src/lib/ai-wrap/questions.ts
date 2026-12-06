/**
 * The AI-wrap questionnaire: answer shape, option lists, validation and sanitising.
 * Everything here is self-reported by the user; nothing is measured or fetched.
 */

export type ToolKind = "chat" | "editor" | "agent" | "builder" | "search" | "media" | "other";

/** Product names are plain text; `mono` is a neutral two-letter monogram (no brand artwork anywhere). */
export type ToolDef = { id: string; name: string; mono: string; kind: ToolKind };

export const OTHER_TOOL_ID = "other";
export const MAX_TEXT = 24;

export const TOOLS: ToolDef[] = [
  { id: "claude", name: "Claude", mono: "Cl", kind: "chat" },
  { id: "chatgpt", name: "ChatGPT", mono: "Ch", kind: "chat" },
  { id: "gemini", name: "Gemini", mono: "Ge", kind: "chat" },
  { id: "copilot", name: "GitHub Copilot", mono: "Co", kind: "editor" },
  { id: "cursor", name: "Cursor", mono: "Cu", kind: "editor" },
  { id: "claude-code", name: "Claude Code", mono: "CC", kind: "agent" },
  { id: "codex", name: "Codex", mono: "Cx", kind: "agent" },
  { id: "windsurf", name: "Windsurf", mono: "Wi", kind: "editor" },
  { id: "lovable", name: "Lovable", mono: "Lo", kind: "builder" },
  { id: "v0", name: "v0", mono: "v0", kind: "builder" },
  { id: "bolt", name: "Bolt", mono: "Bo", kind: "builder" },
  { id: "replit", name: "Replit Agent", mono: "Re", kind: "builder" },
  { id: "perplexity", name: "Perplexity", mono: "Pe", kind: "search" },
  { id: "notebooklm", name: "NotebookLM", mono: "Nb", kind: "search" },
  { id: "grok", name: "Grok", mono: "Gr", kind: "chat" },
  { id: "deepseek", name: "DeepSeek", mono: "De", kind: "chat" },
  { id: "le-chat", name: "Le Chat", mono: "LC", kind: "chat" },
  { id: "midjourney", name: "Midjourney", mono: "Mj", kind: "media" },
  { id: "local", name: "Local models", mono: "LM", kind: "chat" },
];

export type Option<Id extends string = string> = { id: Id; label: string; hint?: string };

export const USES = [
  { id: "coding", label: "Writing code" },
  { id: "debugging", label: "Debugging" },
  { id: "review", label: "Code review" },
  { id: "writing", label: "Writing & editing" },
  { id: "learning", label: "Learning" },
  { id: "research", label: "Research" },
  { id: "brainstorm", label: "Brainstorming" },
  { id: "design", label: "Design & images" },
  { id: "data", label: "Data & spreadsheets" },
  { id: "life", label: "Life admin" },
] as const satisfies readonly Option[];
export type UseId = (typeof USES)[number]["id"];

export const FREQUENCIES = [
  { id: "rarely", label: "Now and then", hint: "When I remember it exists" },
  { id: "weekly", label: "A few times a week", hint: "For the tricky bits" },
  { id: "daily", label: "Most days", hint: "Part of the routine" },
  { id: "many", label: "Many times a day", hint: "It has its own monitor" },
  { id: "always", label: "All day", hint: "The tab that never closes" },
] as const satisfies readonly Option[];
export type FrequencyId = (typeof FREQUENCIES)[number]["id"];

export const WHENS = [
  { id: "morning", label: "Morning", hint: "Coffee first, prompt second" },
  { id: "afternoon", label: "Afternoon", hint: "The post-lunch push" },
  { id: "evening", label: "Evening", hint: "After the meetings stop" },
  { id: "night", label: "Late night", hint: "Well past a sensible hour" },
  { id: "all", label: "All hours", hint: "There is no pattern" },
] as const satisfies readonly Option[];
export type WhenId = (typeof WHENS)[number]["id"];

export const PROMPT_STYLES = [
  { id: "oneliner", label: "One-liners", hint: "Short, hopeful, lowercase" },
  { id: "essay", label: "Essays", hint: "Context, constraints, examples" },
  { id: "screenshot", label: "Screenshots", hint: "Just look at this" },
  { id: "fixit", label: "“fix it”", hint: "Two words, total faith" },
  { id: "spec", label: "Bullet-point specs", hint: "A tidy brief" },
] as const satisfies readonly Option[];
export type PromptId = (typeof PROMPT_STYLES)[number]["id"];

export const MODES = [
  { id: "agent", label: "Agent mode", hint: "Hand it the task, come back later" },
  { id: "chat", label: "Chat", hint: "Talk it through, copy what's good" },
  { id: "autocomplete", label: "Autocomplete", hint: "Tab, tab, tab" },
  { id: "mix", label: "A bit of everything", hint: "Whatever the job needs" },
] as const satisfies readonly Option[];
export type ModeId = (typeof MODES)[number]["id"];

export const TRUSTS = [
  { id: "ship", label: "Ship it", hint: "It compiled. We're done here" },
  { id: "skim", label: "Skim and ship", hint: "A glance, a nod, a merge" },
  { id: "test", label: "Run it, then trust it", hint: "Tests are the judge" },
  { id: "read", label: "Read every line", hint: "Nothing gets past me" },
] as const satisfies readonly Option[];
export type TrustId = (typeof TRUSTS)[number]["id"];

export const FAILS = [
  { id: "invented", label: "It invented a function that never existed" },
  { id: "confident", label: "Confidently wrong, beautifully formatted" },
  { id: "whack", label: "Fixed one bug, made two more" },
  { id: "apology", label: "“You're absolutely right!”, then did it again" },
  { id: "rewrite", label: "Asked for a tweak, got a rewrite" },
  { id: "deleted", label: "Something I needed quietly vanished" },
  { id: "none", label: "Honestly, it's been suspiciously fine" },
] as const satisfies readonly Option[];
export type FailId = (typeof FAILS)[number]["id"];

export const WORD_IDEAS = ["chaotic", "turbo", "humbling", "magic", "symbiotic", "caffeinated"];

export type AiAnswers = {
  /** Tool ids in the order they were tapped (may include OTHER_TOOL_ID). */
  tools: string[];
  /** Free-text name used when OTHER_TOOL_ID is selected. */
  otherTool: string;
  main: string | null;
  /** Use-case ids in the order they were tapped. */
  uses: UseId[];
  topUse: UseId | null;
  frequency: FrequencyId | null;
  when: WhenId | null;
  /** False when the user says they don't write code; `aiShare` is then ignored. */
  codes: boolean;
  /** Self-estimated share of this year's code that was AI-assisted, 0..100; null when skipped. */
  aiShare: number | null;
  promptStyle: PromptId | null;
  mode: ModeId | null;
  trust: TrustId | null;
  fail: FailId | null;
  word: string;
};

export const EMPTY_ANSWERS: AiAnswers = {
  tools: [],
  otherTool: "",
  main: null,
  uses: [],
  topUse: null,
  frequency: null,
  when: null,
  codes: true,
  aiShare: null,
  promptStyle: null,
  mode: null,
  trust: null,
  fail: null,
  word: "",
};

export type QuestionId = "tools" | "main" | "uses" | "frequency" | "when" | "share" | "prompt" | "mode" | "trust" | "fail" | "word";

export type QuestionDef = {
  id: QuestionId;
  title: string;
  help: string;
  optional: boolean;
};

export const QUESTIONS: QuestionDef[] = [
  { id: "tools", title: "Which assistants did you use this year?", help: "Tap every one that earned a spot. Roughly most-used first, if you can.", optional: false },
  { id: "main", title: "Which one did you reach for most?", help: "Your prevailing model. The one your fingers open on their own.", optional: false },
  { id: "uses", title: "What did you use AI for?", help: "Pick all that apply, then tell us the big one.", optional: false },
  { id: "frequency", title: "How often did you check in?", help: "Be honest. Nobody is counting. Literally: we can't.", optional: false },
  { id: "when", title: "When did most of it happen?", help: "The hour the prompts tend to roll in.", optional: false },
  { id: "share", title: "How much of your code was AI-assisted?", help: "A gut-feel estimate for this year. No one will audit it.", optional: true },
  { id: "prompt", title: "What's your prompting style?", help: "How a typical ask leaves your keyboard.", optional: true },
  { id: "mode", title: "How do you like to work with it?", help: "Your default way in.", optional: true },
  { id: "trust", title: "How far do you trust the output?", help: "From blind faith to forensic review.", optional: true },
  { id: "fail", title: "Favourite AI fail of the year?", help: "The one that still makes you laugh. Or wince.", optional: true },
  { id: "word", title: "One word for your year with AI?", help: `Up to ${MAX_TEXT} characters. It gets stamped on your card.`, optional: true },
];

/** Strips control characters and markup-ish symbols, collapses whitespace and caps the length. */
export function sanitiseText(value: string, max = MAX_TEXT): string {
  const cleaned = value
    .normalize("NFKC")
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u2028-\u202F\u2060-\u206F\uFEFF]/g, " ")
    .replace(/[<>{}\[\]\\`|^~]/g, "")
    .replace(/\s+/g, " ");
  return Array.from(cleaned).slice(0, max).join("");
}

/** `sanitiseText` plus trimming; use for stored/displayed values (not while typing). */
export const cleanText = (value: string, max = MAX_TEXT) => sanitiseText(value, max).trim();

const TOOL_IDS = new Set([...TOOLS.map((tool) => tool.id), OTHER_TOOL_ID]);

function pickId<T extends readonly Option[]>(list: T, value: unknown): T[number]["id"] | null {
  return typeof value === "string" && list.some((item) => item.id === value) ? (value as T[number]["id"]) : null;
}

function uniqueStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const item of value) if (typeof item === "string" && !out.includes(item)) out.push(item);
  return out;
}

/** Keeps dependent answers consistent (main ∈ tools, topUse ∈ uses, "other" needs a name). */
export function normaliseAnswers(a: AiAnswers): AiAnswers {
  const otherTool = sanitiseText(a.otherTool);
  const tools = a.tools.filter((id) => TOOL_IDS.has(id));
  const usable = tools.filter((id) => id !== OTHER_TOOL_ID || otherTool.trim().length > 0);
  let main = a.main && usable.includes(a.main) ? a.main : null;
  if (!main && usable.length === 1) main = usable[0];
  let topUse = a.topUse && a.uses.includes(a.topUse) ? a.topUse : null;
  if (!topUse && a.uses.length === 1) topUse = a.uses[0];
  const aiShare = a.aiShare === null ? null : Math.max(0, Math.min(100, Math.round(a.aiShare)));
  return { ...a, tools, otherTool, main, topUse, aiShare, word: sanitiseText(a.word) };
}

/** Tool ids that count (drops "other" while its name is still blank). */
export function usableTools(a: AiAnswers): string[] {
  return a.tools.filter((id) => TOOL_IDS.has(id) && (id !== OTHER_TOOL_ID || a.otherTool.trim().length > 0));
}

/** Parses anything read back from storage into a valid answer set (never throws). */
export function parseAnswers(raw: unknown): AiAnswers {
  if (!raw || typeof raw !== "object") return EMPTY_ANSWERS;
  const r = raw as Record<string, unknown>;
  const uses = uniqueStrings(r.uses)
    .map((id) => pickId(USES, id))
    .filter((id): id is UseId => id !== null);
  return normaliseAnswers({
    tools: uniqueStrings(r.tools),
    otherTool: typeof r.otherTool === "string" ? r.otherTool : "",
    main: typeof r.main === "string" ? r.main : null,
    uses,
    topUse: pickId(USES, r.topUse),
    frequency: pickId(FREQUENCIES, r.frequency),
    when: pickId(WHENS, r.when),
    codes: r.codes !== false,
    aiShare: typeof r.aiShare === "number" && Number.isFinite(r.aiShare) ? r.aiShare : null,
    promptStyle: pickId(PROMPT_STYLES, r.promptStyle),
    mode: pickId(MODES, r.mode),
    trust: pickId(TRUSTS, r.trust),
    fail: pickId(FAILS, r.fail),
    word: typeof r.word === "string" ? r.word : "",
  });
}

/** Questions shown for the current answers ("main" is implied when only one tool was picked). */
export function visibleQuestions(a: AiAnswers): QuestionDef[] {
  const single = usableTools(a).length === 1;
  return QUESTIONS.filter((q) => !(q.id === "main" && single));
}

/** True when the question has an answer good enough to move on. */
export function isAnswered(id: QuestionId, a: AiAnswers): boolean {
  switch (id) {
    case "tools":
      return usableTools(a).length > 0;
    case "main":
      return a.main !== null && usableTools(a).includes(a.main);
    case "uses":
      return a.uses.length > 0 && a.topUse !== null && a.uses.includes(a.topUse);
    case "frequency":
      return a.frequency !== null;
    case "when":
      return a.when !== null;
    case "share":
      return !a.codes || a.aiShare !== null;
    case "prompt":
      return a.promptStyle !== null;
    case "mode":
      return a.mode !== null;
    case "trust":
      return a.trust !== null;
    case "fail":
      return a.fail !== null;
    case "word":
      return a.word.trim().length > 0;
  }
}

/** True when every required question is answered, i.e. the story can be drawn. */
export function isComplete(a: AiAnswers): boolean {
  return visibleQuestions(a).every((q) => q.optional || isAnswered(q.id, a));
}

export function toolDef(id: string, otherName: string): ToolDef {
  if (id === OTHER_TOOL_ID) {
    const name = cleanText(otherName) || "Something else";
    const letters = Array.from(name.replace(/[^\p{L}\p{N}]/gu, ""));
    const mono = letters.length ? (letters[0].toUpperCase() + (letters[1] ?? "").toLowerCase()) : "?";
    return { id, name, mono, kind: "other" };
  }
  return TOOLS.find((tool) => tool.id === id) ?? { id, name: id, mono: "?", kind: "other" };
}
