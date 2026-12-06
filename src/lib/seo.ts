function resolveSiteUrl() {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (explicit) return explicit;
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
export const SITE_TITLE = "WRAP. The Commit Almanac: your GitHub year, read as weather";
export const SITE_TAGLINE = "Your GitHub year, read as weather.";
export const SITE_DESCRIPTION =
  "Type any GitHub username and get the Commit Almanac: an animated forecast of your year, a studio of shareable cards and stickers for Instagram, X, Threads, WhatsApp and LinkedIn, a video made on your device, and a 3D game where you chase your own contribution storms. Free, public data only. Built in India by Hritik Raj (@rhrits).";

export const KEYWORDS = [
  "GitHub wrapped",
  "GitHub year in review",
  "GitHub contribution wrap",
  "developer year in review",
  "contribution graph",
  "GitHub stats card",
  "commit streak",
  "Commit Almanac",
  "WRAP",
  "Hritik Raj",
  "rhrits",
];

export const OG_SIZE = { width: 1200, height: 630 } as const;
export const OG_ALT = "WRAP. The Commit Almanac: your GitHub year, read as weather, beside a green contribution calendar";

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
        description: SITE_DESCRIPTION,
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
        ],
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
        url: SITE_URL,
        inLanguage: GEO.language,
        publisher: { "@type": "Person", name: AUTHOR.name, url: AUTHOR.url },
      },
    ],
  };
}
