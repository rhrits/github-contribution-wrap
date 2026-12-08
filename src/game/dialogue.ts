/**
 * What people on the street say: small talk that knows where it is and what is going on, short overheard
 * exchanges, greetings in the local language, and the taunts and comebacks. Pure data and pickers; the
 * engine passes in what it knows and a seed, and the same seed always gives the same line.
 */

export type TalkContext = {
  /** Title of the region the passer-by is in, e.g. "Japan" or "Star Summit". */
  place: string | null;
  /** ISO country code when the region is a country, otherwise null. */
  country: string | null;
  /** Label of the weather that is showing, e.g. "Monsoon" or "Clear night". */
  weather: string;
  night: boolean;
  wet: boolean;
  /** Title of today's street event, null on an ordinary day. */
  event: string | null;
  /** The player's level title, e.g. "Senior Dev". */
  level: string;
  /** A current headline from the billboards, null before the news arrives. */
  headline: string | null;
};

const TAUNTS = [
  "Your code has more bugs than this street!",
  "I've seen cleaner diffs in a merge conflict!",
  "Did you test that, or just pray?",
  "Nice commit message. 'fix'. Very descriptive.",
  "You push to main on a Friday, don't you?",
  "My linter cries when it reads your code!",
  "Is that tech debt, or your whole architecture?",
  "Even the bugs filed a complaint about you!",
  "Your variable names are a cry for help!",
  "I've read error logs with a better plot than your README!",
  "You call that a refactor? You moved the mess to another file!",
  "Your tests only pass because they don't assert anything!",
  "That function is so long it needs a table of contents!",
  "You resolve merge conflicts by deleting the other side!",
  "Your branch is 400 commits behind and so are you!",
  "You comment out code and call it version control!",
];

const COMEBACKS = [
  "Says the one with 40 open TODOs.",
  "Bold words from someone who force-pushes.",
  "At least my tests pass. Sometimes.",
  "I'm telling the maintainers.",
  "Rude. I reviewed your PR last week!",
  "Come back when your build is green.",
  "That's going in the retro.",
  "You kiss your keyboard with that mouth?",
  "I'll remember this at your next code review.",
  "Big talk for someone who copies from the docs.",
  "Requesting changes on that attitude.",
  "My code works. Yours merely compiles.",
  "I've seen your commit history. Glass houses.",
  "Closing this as 'won't fix'.",
  "Filed under: not a bug, just your opinion.",
  "Wow. Blocked, muted and unassigned.",
];

const SMALL_TALK = [
  "Lovely day for a refactor.",
  "I only came out for coffee. Three pull requests later…",
  "Mind the merge conflicts on the corner.",
  "They say the tallest tower has the most stars.",
  "My build is green. I'm not touching anything.",
  "Have you tried turning the cache off and on again?",
  "I read the README. All of it. Twice.",
  "Somebody left a TODO on this pavement in 2019.",
  "Tabs or spaces? Don't answer that out loud here.",
  "Nice ride. Does it come with tests?",
  "The newsstand has today's trending repos.",
  "It works on my street.",
  "I'm between deploys at the moment.",
  "Sorry, can't stop. My CI has been running since breakfast.",
  "I named a variable 'temp' once. It's still in production.",
  "Rumour is the bugs come out when you drive too fast.",
  "The chai stall fixed more outages than our whole on-call rota.",
  "I don't always test my code, but when I do, it's in production.",
  "Every building here is a real repo. I checked the lobby.",
  "If you see a rubber duck, tell it I said thanks.",
  "I came for the stars and stayed for the issues.",
  "Do you know how to exit Vim? Asking for a friend. The friend is me.",
  "There are two hard problems here: parking and naming things.",
  "I've been rebasing since Tuesday.",
  "My pull request has been 'almost ready' for a month.",
  "The garage has a car called Force Push. Sounds dangerous.",
  "Someone squashed 200 commits into one called 'stuff'. Legend.",
  "I like this district. Good documentation, friendly maintainers.",
  "One does not simply close an issue as 'works for me'.",
  "Careful, that alley is full of deprecated APIs.",
  "I only review code after my second coffee.",
  "They say if you star a repo at midnight, the maintainer smiles.",
  "My dependencies have dependencies. It's dependencies all the way down.",
  "I wrote a one-line fix. The diff was 4,000 lines of lockfile.",
  "Green squares are the only currency I trust.",
  "The gear stall sells tyres that grip in the rain. Worth every coin.",
  "I'd tell you a UDP joke, but you might not get it.",
  "Walk into any tower and ask at the lobby desk. They know everything.",
  "That billboard changes every time I look. News moves fast.",
  "Somewhere in this city a test is flaky, and nobody knows why.",
  "I keep my streak alive by fixing typos. Don't judge me.",
  "It's not a bug, it's an undocumented street feature.",
  "Have you met the maintainers? Tired people. Lovely people.",
  "Forks to the left, stars to the right, issues straight ahead.",
  "Legend says the first commit is buried under the plaza.",
  "I asked for a small review. I got a philosophy lecture.",
  "The docs said 'simply'. Nothing after that was simple.",
  "My favourite colour is whatever the build status is, as long as it's green.",
  "I'm not lost. I'm exploring the directory tree.",
  "You can zap bugs out here, you know. Very satisfying.",
  "Did you get paid for your commits today? The payday desk is generous.",
  "I measure distance in commits. The harbour is about forty away.",
  "Never deploy on an empty stomach. The snack stall is that way.",
  "Whoever wrote this street forgot the semicolons.",
  "I heard a junior fixed a ten-year-old bug yesterday. Hero.",
  "Open the map and you can fly to any country. I do it for lunch.",
  "My code is self-documenting. Nobody else agrees.",
  "Stack overflow? No, I just walk around until the answer arrives.",
  "The lights look best from the top of a 100k-star tower.",
  "Pull requests welcome. Unsolicited advice, less so.",
  "I've got 99 problems and they're all open issues.",
  "It compiled on the first try. I'm suspicious.",
  "You look like someone who writes good commit messages.",
  "Backups? I have a copy of a copy on a laptop somewhere.",
  "Semantic versioning is a promise. Promises get broken.",
  "A cron job woke me at 3 am. We're not on speaking terms.",
  "I git blame the weather for everything.",
  "Take a photo up on the bridge. The whole island fits in the frame.",
];

/** Two voices, overheard. Shown on two lines; the second speaker is the passer-by's friend. */
const EXCHANGES: readonly (readonly [string, string])[] = [
  ["Did you fix the bug?", "I renamed it to a feature."],
  ["How's the new job?", "Great. I've been setting up my editor for three weeks."],
  ["Did you rebase before you merged?", "I closed my eyes and pressed the button."],
  ["What does your code do?", "Mostly it surprises me."],
  ["Is the deploy done?", "Define done."],
  ["Who approved this pull request?", "Me. From my other account."],
  ["Why is the build red?", "It's not red. It's festive."],
  ["Have you read the docs?", "I've read the title of the docs."],
  ["How many tabs do you have open?", "The browser stopped counting."],
  ["Can you review my code?", "Sure. LGTM."],
  ["When will it ship?", "Two weeks. It's always two weeks."],
  ["Is it backwards compatible?", "It's compatible with regret."],
  ["Where did you learn that trick?", "A comment from 2012 with one upvote."],
  ["Did the tests pass?", "The ones I didn't delete, yes."],
  ["What's your favourite language?", "Whichever one isn't on fire today."],
  ["Do you want to pair on this?", "Only if you type and I snack."],
];

/** Common everyday greetings by ISO country code. Countries not listed are greeted in English. */
const GREETINGS: Record<string, string> = {
  IN: "Namaste",
  NP: "Namaste",
  CN: "你好 (Nǐ hǎo)",
  TW: "你好 (Nǐ hǎo)",
  HK: "你好 (Néih hóu)",
  JP: "こんにちは (Konnichiwa)",
  KR: "안녕하세요 (Annyeonghaseyo)",
  DE: "Hallo",
  AT: "Servus",
  CH: "Grüezi",
  FR: "Bonjour",
  ES: "Hola",
  MX: "Hola",
  AR: "Hola",
  CO: "Hola",
  CL: "Hola",
  PE: "Hola",
  VE: "Hola",
  EC: "Hola",
  UY: "Hola",
  BR: "Olá",
  PT: "Olá",
  IT: "Ciao",
  NL: "Hallo",
  SE: "Hej",
  DK: "Hej",
  NO: "Hei",
  FI: "Hei",
  PL: "Cześć",
  CZ: "Ahoj",
  SK: "Ahoj",
  UA: "Привіт (Pryvit)",
  RU: "Привет (Privet)",
  BG: "Здравей (Zdravey)",
  RO: "Salut",
  GR: "Γεια σου (Yia sou)",
  HU: "Szia",
  RS: "Zdravo",
  HR: "Bok",
  SI: "Živjo",
  LT: "Labas",
  LV: "Sveiki",
  EE: "Tere",
  TR: "Merhaba",
  IL: "Shalom",
  EG: "Marhaba",
  SA: "Marhaba",
  AE: "Marhaba",
  MA: "Salam",
  IR: "Salaam",
  PK: "Assalam-o-Alaikum",
  BD: "Assalamu alaikum",
  ID: "Halo",
  MY: "Apa khabar",
  PH: "Kumusta",
  VN: "Xin chào",
  TH: "สวัสดี (Sawasdee)",
  KE: "Habari",
  TZ: "Habari",
  ET: "Selam",
  GE: "გამარჯობა (Gamarjoba)",
  AM: "Բարև (Barev)",
};

/** A well-mixed non-negative integer from a seed, so neighbouring seeds pick unrelated lines. */
function mix(seed: number, salt: number): number {
  let h = (Math.floor(seed) ^ (salt * 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

function pick<T>(list: readonly T[], seed: number, salt: number): T {
  return list[mix(seed, salt) % list.length];
}

/** Lines that only make sense right here, right now. Empty when the context has nothing to offer. */
function situational(context: TalkContext): string[] {
  const out: string[] = [];
  const { place, weather, level, event, headline } = context;
  if (place) {
    out.push(
      `Welcome to ${place}. Mind the open issues.`,
      `First time in ${place}? The best repos are a few blocks in.`,
      `I moved to ${place} for the commit history. No regrets.`,
      `People in ${place} ship fast. Try to keep up.`,
    );
  }
  if (context.wet) {
    out.push(`${weather} again. My laptop bag is not waterproof.`, "Roads are slick. Brake early, or buy the grippy tyres.", "Perfect weather for staying in and closing issues.");
  } else if (context.night) {
    out.push(`${weather}. The best commits happen after dark.`, "Still up? Me too. The build won't watch itself.", "The city glows at night. So does my dark theme.");
  } else {
    out.push(`${weather} today. Good visibility for spotting bugs.`, "Too nice a day to be stuck in a code review.");
  }
  if (event) {
    out.push(`It's ${event} today. The whole street is buzzing.`, `Have you heard? ${event} is on. Don't miss it.`, `${event}! I cleared my calendar for this.`);
  }
  if (level) {
    const a = /^[aeiou]/i.test(level) ? "an" : "a";
    out.push(`You carry yourself like ${a} ${level}. Respect.`, `${a === "an" ? "An" : "A"} ${level}, out here on foot? The streets are honoured.`, `My cousin is ${a} ${level} too. Never stops talking about it.`);
  }
  if (headline) {
    out.push(`Did you see the board? "${headline}"`, `Everyone is talking about it: "${headline}"`, `Hot off the press: "${headline}"`);
  }
  return out;
}

/** What a passer-by says when the player stops next to them. Exchanges come back as two lines. */
export function smallTalk(context: TalkContext, seed: number): string {
  const kind = mix(seed, 1) % 10;
  const greeting = context.country ? GREETINGS[context.country.toUpperCase()] : undefined;
  if (kind < 3) {
    const lines = situational(context);
    if (lines.length) return pick(lines, seed, 2);
  }
  if (kind === 3) {
    const [ask, answer] = pick(EXCHANGES, seed, 3);
    return `${ask}\nFriend: ${answer}`;
  }
  if (kind === 4 && greeting && context.place) {
    return pick([`${greeting}! Welcome to ${context.place}.`, `${greeting}! That's how we say hello in ${context.place}.`, `${greeting}! You picked a good day to visit ${context.place}.`], seed, 4);
  }
  const line = pick(SMALL_TALK, seed, 5);
  // Now and then the local hello comes first.
  return greeting && kind >= 8 ? `${greeting}! ${line}` : line;
}

/** Something rude about someone's code, for the player to shout. */
export function taunt(seed: number): string {
  return TAUNTS[Math.abs(Math.floor(seed)) % TAUNTS.length];
}

/** What a passer-by in earshot shouts back. */
export function comeback(seed: number): string {
  return COMEBACKS[Math.abs(Math.floor(seed)) % COMEBACKS.length];
}
