import type { Metadata } from "next";
import { WrapApp } from "./wrap-app";
import { authEnabled } from "@/lib/auth/config";
import { isValidUsername, normalizeUsername } from "@/lib/github/username";
import { AUTHOR, GEO, OG_SIZE, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE, SITE_YEAR, ogImagePath } from "@/lib/seo";

type Search = Promise<{ u?: string | string[] }>;

function cleanUsername(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw && isValidUsername(raw) ? normalizeUsername(raw) : "";
}

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const username = cleanUsername((await searchParams).u);
  if (!username) return { title: { absolute: SITE_TITLE }, description: SITE_DESCRIPTION };
  const title = `@${username}'s GitHub Wrapped ${SITE_YEAR}`;
  const description = `@${username}'s GitHub year in review: contribution heatmap, longest streak, busiest day and top languages. Watch the story, share the cards and make your own GitHub Wrapped ${SITE_YEAR}.`;
  const url = `/?u=${encodeURIComponent(username)}`;
  const image = { url: ogImagePath(username), ...OG_SIZE, alt: `WRAP. The Commit Almanac forecast for @${username}` };
  return {
    title,
    description,
    alternates: { canonical: url },
    // A page-level openGraph replaces the layout's wholesale, so the shared fields are repeated here.
    openGraph: { type: "website", locale: GEO.locale, siteName: SITE_NAME, url, title: `${title} · ${SITE_NAME}`, description, images: [{ ...image, type: "image/png" }] },
    twitter: { card: "summary_large_image", creator: `@${AUTHOR.handle}`, title: `${title} · ${SITE_NAME}`, description, images: [image] },
  };
}

export default async function Home({ searchParams }: { searchParams: Search }) {
  // Read per request (the page is dynamic), so setting the three auth variables needs no code change.
  return <WrapApp initialUsername={cleanUsername((await searchParams).u)} authEnabled={authEnabled()} />;
}
