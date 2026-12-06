#!/usr/bin/env node
// Builds public/data/oss-city.json for the game's city: the most-starred public
// repositories and the most-followed users / organisations on GitHub.
//
//   GITHUB_TOKEN=$(gh auth token) node scripts/fetch-oss-data.mjs
//
// Works without a token too, but slowly (10 search requests/minute) and without
// follower counts, which need one API call per account.

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const TOKEN = process.env.GITHUB_TOKEN || "";
const OUT = resolve(dirname(fileURLToPath(import.meta.url)), "../public/data/oss-city.json");
const REPO_TARGET = Number(process.env.OSS_REPOS || 2400);
const USER_TARGET = Number(process.env.OSS_USERS || 800);
const ORG_TARGET = Number(process.env.OSS_ORGS || 300);
const MAX_BYTES = 400_000;
// Search API: 30 requests/minute with a token, 10 without.
const SEARCH_GAP_MS = TOKEN ? 2300 : 6500;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const headers = {
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
  "User-Agent": "oss-city-dataset-script",
  ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}),
};

async function api(url, init = {}, attempt = 0) {
  const res = await fetch(url, { ...init, headers: { ...headers, ...(init.headers || {}) } });
  if (res.ok) return res.json();
  const limited = res.status === 403 || res.status === 429;
  if (limited && attempt < 4) {
    const retryAfter = Number(res.headers.get("retry-after"));
    const reset = Number(res.headers.get("x-ratelimit-reset"));
    const remaining = res.headers.get("x-ratelimit-remaining");
    let wait = 20_000 * (attempt + 1);
    if (retryAfter > 0) wait = retryAfter * 1000 + 500;
    else if (remaining === "0" && reset > 0) wait = Math.max(1000, reset * 1000 - Date.now() + 1000);
    wait = Math.min(wait, 70_000);
    console.warn(`  rate limited (${res.status}); waiting ${Math.round(wait / 1000)}s`);
    await sleep(wait);
    return api(url, init, attempt + 1);
  }
  if (res.status >= 500 && attempt < 3) {
    await sleep(3000 * (attempt + 1));
    return api(url, init, attempt + 1);
  }
  throw new Error(`${res.status} ${res.statusText} for ${url}`);
}

async function searchPage(kind, q, sort, page) {
  const url = `https://api.github.com/search/${kind}?q=${encodeURIComponent(q)}&sort=${sort}&order=desc&per_page=100&page=${page}`;
  const data = await api(url);
  await sleep(SEARCH_GAP_MS);
  return Array.isArray(data.items) ? data.items : [];
}

function cleanDescription(text, max) {
  if (!text) return "";
  let s = String(text)
    .replace(/:[a-z0-9_+-]+:/gi, " ")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const chars = Array.from(s);
  if (chars.length > max) s = chars.slice(0, max - 1).join("").trimEnd() + "…";
  return s;
}

async function fetchRepos(target) {
  const seen = new Map();
  let ceiling = null;
  // The search API serves at most 1,000 results per query, so walk down the
  // star count in windows: each window starts at the lowest count already seen.
  while (seen.size < target) {
    const q = ceiling === null ? "stars:>20000" : `stars:1000..${ceiling}`;
    let lowest = ceiling ?? Infinity;
    let added = 0;
    for (let page = 1; page <= 10 && seen.size < target; page++) {
      let items;
      try {
        items = await searchPage("repositories", q, "stars", page);
      } catch (err) {
        console.warn(`  repo search stopped: ${err.message}`);
        return [...seen.values()];
      }
      if (!items.length) break;
      for (const it of items) {
        lowest = Math.min(lowest, it.stargazers_count);
        if (seen.has(it.full_name)) continue;
        seen.set(it.full_name, {
          name: it.full_name,
          stars: it.stargazers_count,
          lang: it.language || "",
          desc: it.description || "",
        });
        added++;
      }
      console.log(`  repos: ${seen.size} (window "${q}", page ${page})`);
    }
    if (!added || lowest === ceiling) break;
    ceiling = lowest;
  }
  return [...seen.values()];
}

async function fetchAccounts(q, target) {
  const out = [];
  const seen = new Set();
  for (let page = 1; page <= 10 && out.length < target; page++) {
    let items;
    try {
      items = await searchPage("users", q, "followers", page);
    } catch (err) {
      console.warn(`  account search stopped: ${err.message}`);
      break;
    }
    if (!items.length) break;
    for (const it of items) {
      if (seen.has(it.login) || out.length >= target) continue;
      seen.add(it.login);
      out.push({ login: it.login, type: it.type === "Organization" ? "Organization" : "User", followers: 0 });
    }
    console.log(`  accounts: ${out.length} ("${q}", page ${page})`);
  }
  return out;
}

async function enrichUsersGraphql(users) {
  for (let i = 0; i < users.length; i += 100) {
    const chunk = users.slice(i, i + 100);
    const body = chunk
      .map((u, k) => `u${k}: user(login: ${JSON.stringify(u.login)}) { followers { totalCount } }`)
      .join("\n");
    try {
      const data = await api("https://api.github.com/graphql", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: `query {\n${body}\n}` }),
      });
      chunk.forEach((u, k) => {
        const n = data?.data?.[`u${k}`]?.followers?.totalCount;
        if (typeof n === "number") u.followers = n;
      });
    } catch (err) {
      console.warn(`  follower lookup failed for a batch: ${err.message}`);
    }
    console.log(`  user followers: ${Math.min(i + 100, users.length)}/${users.length}`);
  }
}

async function enrichOrgsRest(orgs) {
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < orgs.length) {
      const org = orgs[next++];
      try {
        const data = await api(`https://api.github.com/orgs/${encodeURIComponent(org.login)}`);
        if (typeof data.followers === "number") org.followers = data.followers;
      } catch {
        // keep 0; the entry is still valid without a count
      }
      if (++done % 50 === 0) console.log(`  org followers: ${done}/${orgs.length}`);
    }
  }
  await Promise.all(Array.from({ length: 6 }, worker));
}

function pack(repos, accounts, descMax) {
  const langCount = new Map();
  for (const r of repos) langCount.set(r.lang, (langCount.get(r.lang) || 0) + 1);
  const langs = [...langCount.entries()].sort((a, b) => b[1] - a[1]).map(([l]) => l);
  const langIndex = new Map(langs.map((l, i) => [l, i]));
  return {
    v: 1,
    generated: new Date().toISOString().slice(0, 10),
    langs,
    // [full_name, stars, index into langs, description]
    repos: repos.map((r) => [r.name, r.stars, langIndex.get(r.lang), cleanDescription(r.desc, descMax)]),
    // [login, followers, 0 = user | 1 = organisation]
    users: accounts.map((u) => [u.login, u.followers, u.type === "Organization" ? 1 : 0]),
  };
}

async function main() {
  console.log(TOKEN ? "Using GITHUB_TOKEN." : "No GITHUB_TOKEN: slower, and follower counts will be missing.");

  console.log("Repositories by stars…");
  const repos = (await fetchRepos(REPO_TARGET)).sort((a, b) => b.stars - a.stars);

  console.log("Users by followers…");
  const users = await fetchAccounts("type:user followers:>1500", USER_TARGET);
  console.log("Organisations by followers…");
  const orgs = await fetchAccounts("type:org followers:>300", ORG_TARGET);

  if (TOKEN) {
    console.log("Follower counts…");
    await enrichUsersGraphql(users);
    await enrichOrgsRest(orgs);
  }
  const accounts = [...users, ...orgs];
  if (accounts.some((a) => a.followers > 0)) accounts.sort((a, b) => b.followers - a.followers);

  if (!repos.length && !accounts.length) throw new Error("Nothing fetched; not writing an empty dataset.");

  let json = "";
  for (const descMax of [90, 80, 70, 60, 50]) {
    json = JSON.stringify(pack(repos, accounts, descMax));
    if (Buffer.byteLength(json) <= MAX_BYTES) break;
    console.log(`  ${Buffer.byteLength(json)} bytes with ${descMax}-char descriptions; tightening`);
  }
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, json);
  console.log(
    `Wrote ${OUT}: ${repos.length} repos, ${users.length} users, ${orgs.length} orgs, ${Buffer.byteLength(json)} bytes`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
