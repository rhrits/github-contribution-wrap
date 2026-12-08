/**
 * Keyless public sources behind the news board besides the GitHub API: release feeds of well-known projects,
 * the GitHub changelog feed and Hacker News. Every host is fixed here; nothing fetched is ever followed
 * anywhere else, and every string is cleaned before it leaves this module.
 */

import { USER_AGENT, isRecord, list, num, record, str } from "./client";
import { decodeEntities, truncate } from "./readme";
import type { PulseNews, PulseRelease, PulseStory } from "./types";

const TIMEOUT_MS = 8_000;
const MAX_BODY_CHARS = 2_000_000;
const MAX_TITLE = 200;
const MAX_URL = 600;

export const RELEASES_REVALIDATE_SECONDS = 1_800;
export const STORIES_REVALIDATE_SECONDS = 600;
export const CHANGELOG_REVALIDATE_SECONDS = 1_800;

const MAX_RELEASES = 14;
const MAX_STORIES = 20;
const MAX_CHANGELOG = 10;

/** Projects whose newest stable release is worth a line in the paper. */
const RELEASE_REPOS = [
  "vercel/next.js",
  "facebook/react",
  "nodejs/node",
  "microsoft/TypeScript",
  "rust-lang/rust",
  "golang/go",
  "denoland/deno",
  "oven-sh/bun",
  "vitejs/vite",
  "sveltejs/svelte",
  "tailwindlabs/tailwindcss",
  "kubernetes/kubernetes",
  "ollama/ollama",
  "huggingface/transformers",
  "langchain-ai/langchain",
  "ggml-org/llama.cpp",
  "astral-sh/uv",
  "neovim/neovim",
] as const;

/** Release tags that are not a finished version. */
const PRERELEASE = /(?:canary|alpha|beta|nightly|preview|snapshot|insiders|experimental|\bdev\b|[-.]rc(?:[-.\d]|$)|\brc\d)/i;

/** Words that mark a headline or repository as part of the AI beat. Checked against whole words only. */
const AI_WORDS =
  /\b(?:ai|a\.i\.|agi|llms?|gpt(?:-?\d\w*)?|chatgpt|openai|anthropic|claude|gemini|deepmind|mistral|llama|ollama|hugging ?face|transformers?|diffusion|neural|machine learning|deep learning|language models?|agentic|ai agents?|copilot|rag|embeddings?|fine-?tun\w+|inference|prompts?|mcp|tokeni[sz]ers?)\b/i;

export function isAiText(text: string | null): boolean {
  return text !== null && AI_WORDS.test(text);
}

/**
 * Untrusted text made safe to show: entities decoded, control, zero-width and direction-override characters
 * dropped, blanks collapsed, clipped to `limit`. Null when nothing readable is left.
 */
export function cleanText(raw: string | null, limit: number = MAX_TITLE): string | null {
  if (!raw) return null;
  const text = decodeEntities(raw.slice(0, 4_000))
    .replace(/<[^>]*>/g, " ")
    .replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁠-⁩﻿]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text ? truncate(text, limit) : null;
}

/** An https link with no credentials, optionally limited to `hosts`. Anything else is null. */
export function httpsUrl(raw: string | null, hosts?: ReadonlySet<string>): string | null {
  if (!raw || raw.length > MAX_URL) return null;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "https:" || url.username || url.password || !url.hostname.includes(".")) return null;
    if (hosts && !hosts.has(url.hostname.toLowerCase())) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function isoTime(raw: string | null): string | null {
  const stamp = Date.parse(raw ?? "");
  return Number.isFinite(stamp) ? new Date(stamp).toISOString() : null;
}

function byNewest<T extends { publishedAt: string | null }>(a: T, b: T): number {
  return (b.publishedAt ?? "").localeCompare(a.publishedAt ?? "");
}

type GetOptions = { accept: string; revalidate: number; hosts: ReadonlySet<string> };

/**
 * GETs a fixed https URL. Redirects are followed by hand, once, and only to a host in `hosts`.
 * Resolves to null on any failure: these sources are extras and must never break the page.
 */
async function get(url: string, options: GetOptions): Promise<Response | null> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  const request = (target: string): Promise<Response> => {
    const init: RequestInit = {
      headers: { Accept: options.accept, "User-Agent": USER_AGENT },
      redirect: "manual",
      signal,
      next: { revalidate: options.revalidate },
    };
    return fetch(target, init);
  };
  try {
    let response = await request(url);
    if (response.status >= 300 && response.status < 400) {
      const target = httpsUrl(response.headers.get("location"), options.hosts);
      if (!target) return null;
      response = await request(target);
    }
    return response.ok ? response : null;
  } catch {
    return null;
  }
}

/** Text content of the first `<tag>` in an XML block, CDATA unwrapped. Not cleaned yet. */
function xmlText(block: string, tag: string): string | null {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  if (!match) return null;
  const cdata = match[1].match(/^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/);
  return cdata ? cdata[1] : match[1];
}

// --- Releases (github.com Atom feeds, which do not count against the API rate limit) ---

const GITHUB_HOSTS: ReadonlySet<string> = new Set(["github.com"]);

/** The newest entry of a releases feed that is a finished version. */
export function parseReleaseFeed(repo: string, xml: string): PulseRelease | null {
  const entries = xml.slice(0, MAX_BODY_CHARS).match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  for (const entry of entries) {
    const href = entry.match(/<link\b[^>]*\bhref="([^"]+)"/i);
    const url = httpsUrl(href ? decodeEntities(href[1]) : null, GITHUB_HOSTS);
    const title = cleanText(xmlText(entry, "title"), 60);
    if (!url || !title || !url.includes("/releases/tag/")) continue;
    const tag = cleanText(decodeURIComponentSafe(url.slice(url.indexOf("/releases/tag/") + 14)), 60) ?? title;
    if (PRERELEASE.test(tag) || PRERELEASE.test(title)) continue;
    return { repo, tag, title, url, publishedAt: isoTime(xmlText(entry, "updated")) };
  }
  return null;
}

function decodeURIComponentSafe(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

async function fetchRelease(repo: string): Promise<PulseRelease | null> {
  const response = await get(`https://github.com/${repo}/releases.atom`, {
    accept: "application/atom+xml, application/xml;q=0.9",
    revalidate: RELEASES_REVALIDATE_SECONDS,
    hosts: GITHUB_HOSTS,
  });
  return response ? parseReleaseFeed(repo, await response.text()) : null;
}

/** Newest stable release of each well-known project, newest first. Rejects only when every feed failed. */
export async function fetchReleases(): Promise<PulseRelease[]> {
  const settled = await Promise.allSettled(RELEASE_REPOS.map(fetchRelease));
  const out: PulseRelease[] = [];
  for (const result of settled) if (result.status === "fulfilled" && result.value) out.push(result.value);
  if (!out.length) throw new Error("no release feed answered");
  return out.sort(byNewest).slice(0, MAX_RELEASES);
}

// --- GitHub changelog (RSS) ---

const CHANGELOG_URL = "https://github.blog/changelog/feed/";
/** github.blog answers with a redirect to blog.github.com; both are GitHub's. */
const BLOG_HOSTS: ReadonlySet<string> = new Set(["github.blog", "blog.github.com"]);

export function parseChangelog(xml: string): PulseNews[] {
  const news: PulseNews[] = [];
  for (const item of xml.slice(0, MAX_BODY_CHARS).match(/<item[\s>][\s\S]*?<\/item>/gi) ?? []) {
    const title = cleanText(xmlText(item, "title"));
    const url = httpsUrl(cleanText(xmlText(item, "link"), MAX_URL), BLOG_HOSTS);
    if (!title || !url) continue;
    news.push({ title, url, publishedAt: isoTime(xmlText(item, "pubDate")) });
    if (news.length >= MAX_CHANGELOG) break;
  }
  return news;
}

export async function fetchChangelog(): Promise<PulseNews[]> {
  const response = await get(CHANGELOG_URL, { accept: "application/rss+xml, application/xml;q=0.9, text/xml;q=0.8", revalidate: CHANGELOG_REVALIDATE_SECONDS, hosts: BLOG_HOSTS });
  if (!response) throw new Error("changelog feed failed");
  return parseChangelog(await response.text());
}

// --- Hacker News (Algolia's public search API) ---

const HN_API = "https://hn.algolia.com/api/v1";
const HN_HOSTS: ReadonlySet<string> = new Set(["hn.algolia.com"]);
const HN_ITEM = "https://news.ycombinator.com/item?id=";

/** Stories from an Algolia response. Titles are cleaned; article links must be https or are dropped. */
export function parseStories(payload: unknown): PulseStory[] {
  const out: PulseStory[] = [];
  const seen = new Set<string>();
  for (const item of list(record(payload).hits)) {
    if (!isRecord(item)) continue;
    const id = str(item.objectID);
    const title = cleanText(str(item.title));
    if (!id || !/^\d{1,12}$/.test(id) || !title || seen.has(id)) continue;
    seen.add(id);
    out.push({
      title,
      url: httpsUrl(str(item.url)),
      discussUrl: `${HN_ITEM}${id}`,
      points: Math.max(0, Math.floor(num(item.points))),
      comments: Math.max(0, Math.floor(num(item.num_comments))),
      publishedAt: isoTime(str(item.created_at)),
    });
  }
  return out;
}

async function searchStories(path: string): Promise<PulseStory[]> {
  const response = await get(`${HN_API}${path}`, { accept: "application/json", revalidate: STORIES_REVALIDATE_SECONDS, hosts: HN_HOSTS });
  if (!response) throw new Error("hacker news failed");
  let payload: unknown;
  try {
    payload = (await response.json()) as unknown;
  } catch {
    throw new Error("hacker news sent an unreadable response");
  }
  return parseStories(payload);
}

/** What is on the Hacker News front page right now, most points first. */
export async function fetchFrontPage(): Promise<PulseStory[]> {
  const stories = await searchStories("/search?tags=front_page&hitsPerPage=40");
  return stories.sort((a, b) => b.points - a.points).slice(0, MAX_STORIES);
}

/**
 * Well-received AI stories of the last three days. The time floor moves in six-hour steps so the request
 * URL (the data-cache key) stays the same between steps.
 */
export async function fetchAiStories(now: number): Promise<PulseStory[]> {
  const step = 6 * 3_600;
  const floor = Math.floor(now / 1000 / step) * step - 3 * 86_400;
  const filters = encodeURIComponent(`points>40,created_at_i>${floor}`);
  const queries = ["AI", "LLM"].map((query) => searchStories(`/search?tags=story&query=${query}&numericFilters=${filters}&hitsPerPage=30`));
  const settled = await Promise.allSettled(queries);
  if (settled.every((result) => result.status === "rejected")) throw new Error("hacker news failed");
  const seen = new Set<string>();
  const out: PulseStory[] = [];
  for (const result of settled) {
    if (result.status !== "fulfilled") continue;
    for (const story of result.value) {
      // The search also matches comments and body text; only headlines that are about AI are kept.
      if (seen.has(story.discussUrl) || !isAiText(story.title)) continue;
      seen.add(story.discussUrl);
      out.push(story);
    }
  }
  return out.sort((a, b) => b.points - a.points).slice(0, MAX_STORIES);
}
