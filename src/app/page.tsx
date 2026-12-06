import type { Metadata } from "next";
import { WrapApp } from "./wrap-app";
import { SITE_DESCRIPTION, SITE_TITLE } from "@/lib/seo";

type Search = Promise<{ u?: string | string[] }>;

function cleanUsername(value: string | string[] | undefined) {
  const raw = Array.isArray(value) ? value[0] : value;
  const username = (raw ?? "").trim().replace(/^@/, "");
  return /^[a-zA-Z0-9](?:[a-zA-Z0-9]|-(?=[a-zA-Z0-9])){0,38}$/.test(username) ? username : "";
}

export async function generateMetadata({ searchParams }: { searchParams: Search }): Promise<Metadata> {
  const username = cleanUsername((await searchParams).u);
  if (!username) return { title: SITE_TITLE, description: SITE_DESCRIPTION };
  const title = `@${username} · the forecast`;
  const description = `The Commit Almanac for @${username}: a year of GitHub contributions read as weather. Story, shareable cards, video and a 3D run.`;
  return {
    title,
    description,
    alternates: { canonical: `/?u=${encodeURIComponent(username)}` },
    openGraph: { title, description, images: ["/og.png"] },
    twitter: { card: "summary_large_image", title, description, images: ["/og.png"] },
  };
}

export default async function Home({ searchParams }: { searchParams: Search }) {
  return <WrapApp initialUsername={cleanUsername((await searchParams).u)} />;
}
