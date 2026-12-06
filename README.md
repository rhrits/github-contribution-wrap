# WRAP. The Commit Almanac

![WRAP. The Commit Almanac](public/og.png)

Your GitHub year, read as weather. Type any GitHub username and WRAP. prints a riso-style field guide to "Commit Isle", a volcanic island where every contribution is an ember:

- **Story**: an animated, swipeable forecast of the year. You get a climate type, a storm rating, your longest heatwave (streak), the big storm (busiest day), the rainy season (best month) and the clear-sky days you took off.
- **Studio**: shareable cards for Instagram Stories and posts, WhatsApp Status, Threads, X and LinkedIn (9:16, 4:5, 1:1, 16:9 and a 1200×630 link card). Pick palettes, slap on stickers you unlocked and hide anything you'd rather not show. Export a PNG, or an MP4 with music.
- **Game**: a 3D run through your own contribution calendar, catching embers to a soundtrack generated from your year.
- **Video export happens on your device**: frames are rendered and encoded in the browser, so nothing is uploaded.

Only public data is read: the contribution calendar, the public profile, and public repos and their languages. There is no sign-in and nothing is stored.

## Run locally

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Add `?u=your-username` to load a profile straight away.

### Environment

| Variable | Required | Purpose |
| --- | --- | --- |
| `GITHUB_TOKEN` | optional | A GitHub token (no scopes needed). It is used server-side for higher API rate limits when reading profiles, repos and languages. |
| `NEXT_PUBLIC_SITE_URL` | production | Public origin (for example `https://your-domain.com`). Sitemap, Open Graph and canonical URLs are built from it. |

## Design system

The Ember Almanac look has warm paper stock, misregistered riso inks, torn edges, washi tape, die-cut stickers and glass lantern panes over fire. The heat ramp runs ash → amber → ember → flame → oxblood. It never uses GitHub green.

- Tokens and materials: `src/app/globals.css`. Palettes switch with `data-palette="almanac-day | soot-night | cyanotype | bubblegum-riso | tide-glass"`.
- Palettes for canvas rendering: `src/engine/palettes.ts`. Fonts: `src/lib/fonts.ts`. The faces are Young Serif, Bagel Fat One, Familjen Grotesk, Martian Mono and Shantell Sans.
- UI kit: `src/components/ui`. Mascots and wordmark: `src/components/brand`. The mascots are Pip, Ember, Sprout and Mote.

Regenerate the logo, icons, favicon and Open Graph image with headless Chrome:

```bash
node scripts/generate-brand-assets.mjs
```

## Cursor Cloud Agents

This repository is the origin for Cursor Cloud Agents. `.cursor/environment.json` installs dependencies with `npm ci` and starts the Next.js dev server on port 3000.

Start a Cloud Agent from [github.com/rhrits/github-contribution-wrap](https://github.com/rhrits/github-contribution-wrap).

---

Built by Hritik Raj · [@rhrits](https://github.com/rhrits). This is an independent project and is not affiliated with GitHub.
