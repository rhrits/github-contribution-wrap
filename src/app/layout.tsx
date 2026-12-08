import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { fontVariables } from "@/lib/fonts";
import {
  AUTHOR,
  GEO,
  KEYWORDS,
  OG_ALT,
  OG_SIZE,
  SITE_DESCRIPTION,
  SITE_NAME,
  SITE_TITLE,
  SITE_URL,
  THEME_COLORS,
  jsonLd,
  ogImagePath,
} from "@/lib/seo";

const CF_BEACON = JSON.stringify({ token: "7e8695dcc74a4a0fbb3157740afedbcc" });

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: THEME_COLORS.light,
  colorScheme: "light",
};

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: SITE_TITLE,
    template: "%s · WRAP.",
  },
  description: SITE_DESCRIPTION,
  applicationName: SITE_NAME,
  authors: [{ name: AUTHOR.name, url: AUTHOR.url }],
  creator: AUTHOR.name,
  publisher: AUTHOR.name,
  keywords: KEYWORDS,
  category: "technology",
  alternates: {
    canonical: "/",
    languages: {
      "en-IN": "/",
      en: "/",
    },
  },
  openGraph: {
    type: "website",
    locale: GEO.locale,
    url: SITE_URL,
    siteName: SITE_NAME,
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    countryName: GEO.country,
    images: [{ url: ogImagePath(), ...OG_SIZE, type: "image/png", alt: OG_ALT }],
  },
  twitter: {
    card: "summary_large_image",
    title: SITE_TITLE,
    description: SITE_DESCRIPTION,
    creator: `@${AUTHOR.handle}`,
    images: [{ url: ogImagePath(), ...OG_SIZE, alt: OG_ALT }],
  },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, "max-image-preview": "large" },
  },
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "32x32" },
      { url: "/icon.png", type: "image/png", sizes: "512x512" },
      { url: "/logo.svg", type: "image/svg+xml" },
    ],
    apple: [{ url: "/apple-icon.png", sizes: "180x180" }],
    shortcut: "/favicon.ico",
  },
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: SITE_NAME,
    statusBarStyle: "default",
  },
  formatDetection: { telephone: false },
  other: {
    "geo.region": GEO.region,
    "geo.country": GEO.country,
    "geo.placename": GEO.placename,
    "geo.position": GEO.position,
    ICBM: GEO.icbm,
    language: GEO.language,
    "og:locale:alternate": "en_US",
    "content-language": GEO.language,
  },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang={GEO.language} className={fontVariables} data-palette="almanac-day">
      <body>
        {children}
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd()) }} />
        {/* Cloudflare Web Analytics: cookieless page counts, production only. */}
        {process.env.NODE_ENV === "production" ? (
          <script type="module" defer src="https://static.cloudflareinsights.com/beacon.min.js" data-cf-beacon={CF_BEACON} />
        ) : null}
      </body>
    </html>
  );
}
