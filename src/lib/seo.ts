/** The one public address of the app. Every canonical, sitemap and share URL points here. */
export const PRODUCTION_URL = "https://githubwrap.coderscookies.com";

function resolveSiteUrl() {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (explicit) return explicit;
  // Production builds always canonicalise to the custom domain, never to *.vercel.app.
  if (process.env.VERCEL_ENV === "production" || (!process.env.VERCEL && process.env.NODE_ENV === "production")) return PRODUCTION_URL;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.replace(/\/$/, "")}`;
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL.replace(/\/$/, "")}`;
  }
  return "http://localhost:3000";
}

export const SITE_URL = resolveSiteUrl();
export const SITE_NAME = "WRAP.";
export const SITE_YEAR = 2026;
export const SITE_TITLE = `GitHub Wrapped ${SITE_YEAR}: Your GitHub Year in Review | WRAP.`;
export const SITE_TAGLINE = "Your GitHub year, read as weather.";
export const SITE_DESCRIPTION = `Free GitHub Wrapped ${SITE_YEAR}: enter any GitHub username for your year in review. Contribution heatmap, streaks, top languages, shareable cards and video, plus LeetCode, Codeforces and AI wraps.`;

/** Longer copy for llms.txt, JSON-LD and AI search engines. */
export const SITE_SUMMARY =
  "WRAP. is a free GitHub Wrapped and developer year-in-review app. Type any GitHub username to get an animated story of your contribution year (heatmap, longest streak, busiest day, best month and weekday, top languages), a studio of shareable cards and stickers for Instagram Stories, X, Threads, WhatsApp and LinkedIn, an MP4 video rendered on your device, and Git GTA, a 3D driving game through a city paved with your contributions. You can also merge GitLab, LeetCode, Codeforces, AtCoder, CodeChef and HackerRank activity into one heatmap, and make an AI year wrap about how you used Claude, ChatGPT, Cursor, Copilot and other assistants. Public data only, no sign-in. Built in India by Hritik Raj (@rhrits).";

export const KEYWORDS = [
  "GitHub Wrapped",
  `GitHub Wrapped ${SITE_YEAR}`,
  "GitHub year in review",
  `GitHub year in review ${SITE_YEAR}`,
  "GitHub Unwrapped",
  "GitHub recap",
  "GitHub contribution graph",
  "GitHub contribution heatmap",
  "GitHub stats",
  "GitHub stats card",
  "GitHub streak",
  "commit streak",
  "developer wrapped",
  "developer year in review",
  "coding year in review",
  "Spotify Wrapped for developers",
  "LeetCode wrapped",
  "LeetCode heatmap",
  "Codeforces wrapped",
  "GitLab wrapped",
  "AI wrapped",
  "Claude wrapped",
  "ChatGPT wrapped",
  "Cursor wrapped",
  "GitHub game",
  "Git GTA",
  "Commit Almanac",
  "WRAP",
  "Hritik Raj",
  "rhrits",
];

/** Shown on the landing page and emitted as FAQPage JSON-LD: keep them identical. */
export const FAQ: { q: string; a: string }[] = [
  {
    q: `What is GitHub Wrapped ${SITE_YEAR}?`,
    a: `GitHub Wrapped is a Spotify Wrapped-style recap of your year on GitHub. WRAP. reads your public contribution calendar and turns ${SITE_YEAR} into an animated story with your total contributions, longest streak, busiest day, best month, favourite weekday and top languages, plus cards and a video you can share.`,
  },
  {
    q: "Is it free, and do I need to sign in?",
    a: "It is free and there is no sign-in. Type any GitHub username. Only public data is used: the contribution calendar, public profile and public repositories.",
  },
  {
    q: "Does it include private contributions?",
    a: "Private contributions appear only if their owner has turned on \"Include private contributions\" on their GitHub profile. Then they are counted in the calendar, without any repository details.",
  },
  {
    q: "Can I see a heatmap of which weekday I code most?",
    a: "Yes. Besides the classic GitHub contribution graph, WRAP. draws a day-of-week heatmap by month, so you can see whether you are a Monday or a weekend coder.",
  },
  {
    q: "Can I add LeetCode, Codeforces or GitLab?",
    a: "Yes, optionally. Add handles for GitLab, LeetCode, Codeforces, AtCoder, CodeChef or HackerRank and WRAP. charts each one and merges them with GitHub into a single heatmap you can download.",
  },
  {
    q: "What is the AI year wrap?",
    a: "A short questionnaire about the AI assistants you used this year, such as Claude, ChatGPT, Gemini, Cursor, GitHub Copilot or Lovable, what you used them for and how often. It turns your answers into a shareable story and an AI persona. It is self-reported, because these tools publish no per-user usage data, and it needs no GitHub account.",
  },
  {
    q: "How do I share it on Instagram, X or WhatsApp?",
    a: "Open the studio, pick a card and a size (Story 9:16, Post 4:5, Square, Wide or link card), then download a PNG or an MP4 video with music. On phones the share button opens your share sheet for Instagram Stories, WhatsApp Status, X, Threads and LinkedIn.",
  },
  {
    q: "What is Git GTA?",
    a: "A small 3D driving game: a city whose streets are paved with your contribution graph. Drive to each month, collect its contributions against the clock, and visit buildings named after top open-source repositories and developers.",
  },
];

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_ALT = "WRAP. GitHub Wrapped 2026: your GitHub year read as weather, with a green contribution calendar and Git GTA, a 3D city of 100,000 repos where commits pay coins";

/** Path of the generated share card; with a login it names that GitHub user. */
export function ogImagePath(login?: string) {
  return login ? `/og?u=${encodeURIComponent(login)}` : "/og";
}

/** Browser chrome colours for the light and dark paper stocks. */
export const THEME_COLORS = { light: "#F3ECDD", dark: "#17131F", ember: "#FF5B23" } as const;

export const GEO = {
  region: "IN",
  country: "India",
  placename: "India",
  latitude: 20.5937,
  longitude: 78.9629,
  position: "20.5937;78.9629",
  icbm: "20.5937, 78.9629",
  locale: "en_IN",
  language: "en-IN",
} as const;

export const AUTHOR = {
  name: "Hritik Raj",
  handle: "rhrits",
  url: "https://github.com/rhrits",
  sameAs: ["https://github.com/rhrits", "https://x.com/rhrits"],
} as const;

export function jsonLd() {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebApplication",
        name: SITE_NAME,
        alternateName: ["The Commit Almanac", "GitHub Contribution Wrap"],
        url: SITE_URL,
        image: new URL(ogImagePath(), SITE_URL).toString(),
        logo: new URL("/logo.svg", SITE_URL).toString(),
        applicationCategory: "DeveloperApplication",
        operatingSystem: "Web",
        description: SITE_SUMMARY,
        keywords: KEYWORDS.join(", "),
        browserRequirements: "Requires JavaScript and a modern browser",
        isAccessibleForFree: true,
        screenshot: new URL(ogImagePath(), SITE_URL).toString(),
        inLanguage: ["en", "en-IN"],
        countryOfOrigin: { "@type": "Country", name: GEO.country },
        spatialCoverage: {
          "@type": "Place",
          name: GEO.country,
          geo: {
            "@type": "GeoCoordinates",
            latitude: GEO.latitude,
            longitude: GEO.longitude,
            addressCountry: GEO.region,
          },
        },
        author: {
          "@type": "Person",
          name: AUTHOR.name,
          url: AUTHOR.url,
          sameAs: AUTHOR.sameAs,
          nationality: "Indian",
        },
        offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
        featureList: [
          "Animated year-in-review story",
          "Customisable share cards in story, post, square and wide formats",
          "MP4 video export rendered in the browser",
          "3D contribution game with generated music",
          "AI year wrap that needs no GitHub account",
          "GitHub contribution heatmap and day-of-week heatmap",
          "Longest streak, busiest day, best month and top languages",
          "Merged heatmap with GitLab, LeetCode, Codeforces, AtCoder, CodeChef and HackerRank",
          "Git GTA: a 3D city game paved with your contributions",
        ],
      },
      {
        "@type": "FAQPage",
        mainEntity: FAQ.map(({ q, a }) => ({ "@type": "Question", name: q, acceptedAnswer: { "@type": "Answer", text: a } })),
      },
      {
        "@type": "Person",
        name: AUTHOR.name,
        url: AUTHOR.url,
        nationality: "Indian",
        homeLocation: {
          "@type": "Place",
          name: GEO.country,
          geo: {
            "@type": "GeoCoordinates",
            latitude: GEO.latitude,
            longitude: GEO.longitude,
          },
        },
        sameAs: AUTHOR.sameAs,
      },
      {
        "@type": "WebSite",
        name: SITE_NAME,
        alternateName: ["GitHub Wrap", "GitHub Wrapped by WRAP."],
        url: SITE_URL,
        description: SITE_DESCRIPTION,
        inLanguage: GEO.language,
        publisher: { "@type": "Person", name: AUTHOR.name, url: AUTHOR.url },
      },
    ],
  };
}
