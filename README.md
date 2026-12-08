# WRAP. The Commit Almanac

![WRAP. The Commit Almanac](public/og.png)

Your GitHub year, read as weather. Type any GitHub username and WRAP. prints a riso-style field guide to "Commit Isle", a volcanic island where every contribution is an ember:

- **Story**: an animated, swipeable forecast of the year. You get a climate type, a storm rating, your longest heatwave (streak), the big storm (busiest day), the rainy season (best month) and the clear-sky days you took off.
- **Studio**: shareable cards for Instagram Stories and posts, WhatsApp Status, Threads, X and LinkedIn (9:16, 4:5, 1:1, 16:9 and a 1200×630 link card). Pick palettes, slap on stickers you unlocked and hide anything you'd rather not show. Export a PNG, or an MP4 with music.
- **Game**: a 3D run through your own contribution calendar, catching embers to a soundtrack generated from your year.
- **Video export happens on your device**: frames are rendered and encoded in the browser, so nothing is uploaded.

By default only public data is read: the contribution calendar, the public profile, and public repos and their languages. No sign-in is needed, and the server stores nothing about visitors: there is no database and no account.

An optional "Sign in with GitHub" can be switched on by the site owner (see [Sign in with GitHub (optional)](#sign-in-with-github-optional)). A visitor who chooses it can add their own private contribution counts and private repository count to their own wrap. That sign-in is kept only in an encrypted cookie in the visitor's browser for up to 8 hours and is never written to the server.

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
| `GITHUB_CLIENT_ID` | optional | Client ID of a GitHub OAuth App. Together with the next two variables it switches on the optional sign-in. |
| `GITHUB_CLIENT_SECRET` | optional | Client secret of the same OAuth App. Server-side only. |
| `AUTH_SECRET` | optional | At least 32 characters of random text (`openssl rand -base64 32`). The key for the encrypted sign-in cookies. |

Copy `.env.example` to `.env.local` for local development. If any of the three sign-in variables is missing (or `AUTH_SECRET` is shorter than 32 characters) the feature is off: no sign-in is shown and every `/api/auth/*` route answers 404.

## Sign in with GitHub (optional)

The site works fully without sign-in. Signing in only adds the visitor's own private numbers to their own wrap.

### What it does

- Requests one GitHub permission, `read:user` (read-only profile data). It never asks for `repo`, so the site cannot read code, private repository names or anything inside a repository, and cannot change anything.
- When a signed-in visitor opens their own username, the calendar is read as GitHub shows it to them, which includes private contributions (as counts per day), plus the number of private repositories they own. Other usernames always stay public-only.
- "Include my private contributions" is on after sign-in and can be switched off. When it is off the normal public path is used.

### What is kept

- Nothing on the server. No database, no account record, no log of tokens or logins.
- The GitHub access token lives only inside an AES-256-GCM encrypted, `HttpOnly`, `Secure`, `SameSite=Lax` cookie in the visitor's browser, for at most 8 hours. Page scripts cannot read it.
- Responses that depend on the session are sent with `Cache-Control: private, no-store`, and requests made with a visitor's token skip the server fetch cache. Public responses keep their normal CDN caching.
- "Sign out" clears the cookie and asks GitHub to invalidate the token. A visitor can also revoke the app at <https://github.com/settings/applications>.
- Changing `AUTH_SECRET` signs everyone out, because existing cookies can no longer be opened.

### Switch it on

1. On GitHub open **Settings → Developer settings → OAuth Apps → New OAuth App**.
2. Fill in:
   - **Application name**: the name visitors will see on the consent screen, for example `WRAP. The Commit Almanac`.
   - **Homepage URL**: `https://githubwrap.coderscookies.com`
   - **Authorization callback URL**: `https://githubwrap.coderscookies.com/api/auth/callback`
   - Leave **Enable Device Flow** off.
3. Register the app, copy the **Client ID**, then press **Generate a new client secret** and copy it (GitHub shows it once).
4. Generate the cookie key: `openssl rand -base64 32`.
5. In the hosting provider set `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `AUTH_SECRET` for the production environment.
6. Redeploy. The landing page now shows "Sign in with GitHub (optional)" and `/api/auth/me` answers `null` instead of 404.

For local development register a second OAuth App with Homepage URL `http://localhost:3000` and callback URL `http://localhost:3000/api/auth/callback` (an OAuth App has a single callback URL), and put its values in `.env.local`.

Routes: `GET /api/auth/login` (starts the flow), `GET /api/auth/callback` (GitHub returns here), `POST /api/auth/logout`, `GET /api/auth/me` (`{ login, name, avatar }` or `null`, never the token) and `GET /api/github/contributions/mine` (the signed-in visitor's own wrap with private counts).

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
