import { USERNAME_PATTERN } from "./username";

export const AVATAR_MIN_SIZE = 64;
export const AVATAR_MAX_SIZE = 512;
export const AVATAR_DEFAULT_SIZE = 256;

export function clampAvatarSize(size: number): number {
  if (!Number.isFinite(size)) return AVATAR_DEFAULT_SIZE;
  return Math.min(AVATAR_MAX_SIZE, Math.max(AVATAR_MIN_SIZE, Math.round(size)));
}

/**
 * Same-origin URL for a GitHub avatar so canvases that draw it stay untainted for PNG/MP4 export.
 * Accepts `https://avatars.githubusercontent.com/u/{id}?v=4`, `https://avatars.githubusercontent.com/{login}`
 * and `https://github.com/{login}.png`; anything else is returned unchanged.
 */
export function avatarProxyUrl(avatarUrl: string, size: number = AVATAR_DEFAULT_SIZE): string {
  const s = clampAvatarSize(size);
  let url: URL;
  try {
    url = new URL(avatarUrl);
  } catch {
    return avatarUrl;
  }
  if (url.protocol !== "https:") return avatarUrl;

  if (url.hostname === "avatars.githubusercontent.com") {
    const byId = url.pathname.match(/^\/u\/(\d{1,12})\/?$/);
    if (byId) return `/api/avatar?u=${byId[1]}&s=${s}`;
    const byLogin = url.pathname.match(/^\/([^/]+)\/?$/);
    if (byLogin && USERNAME_PATTERN.test(byLogin[1])) return `/api/avatar?login=${byLogin[1]}&s=${s}`;
  }
  if (url.hostname === "github.com") {
    const png = url.pathname.match(/^\/([^/]+)\.png$/);
    if (png && USERNAME_PATTERN.test(png[1])) return `/api/avatar?login=${png[1]}&s=${s}`;
  }
  return avatarUrl;
}
