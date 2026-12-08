/**
 * Server-only: the sign-in session. It exists solely as an encrypted cookie in the visitor's browser;
 * the server keeps no copy, no account record and no log of it.
 */
import { cookies } from "next/headers";
import { isValidUsername } from "@/lib/github/username";
import { authConfig, type AuthConfig } from "./config";
import { seal, unseal } from "./seal";
import type { Viewer } from "./viewer";

export const SESSION_TTL_SECONDS = 8 * 3600;
export const OAUTH_TTL_SECONDS = 600;
export const PRIVATE_NO_STORE = "private, no-store";

/** Browsers send `Secure` cookies to http://localhost too, but plain names keep every dev browser working. */
const SECURE = process.env.NODE_ENV === "production";
export const SESSION_COOKIE = SECURE ? "__Host-wrap_session" : "wrap_session";
export const OAUTH_COOKIE = SECURE ? "__Secure-wrap_oauth" : "wrap_oauth";
const OAUTH_PATH = "/api/auth";

export type Session = Viewer & { token: string };
export type OauthIntent = { state: string; returnTo: string };

type CookieOptions = { httpOnly: true; secure: boolean; sameSite: "lax"; path: string; maxAge: number };

function cookieOptions(path: string, maxAge: number): CookieOptions {
  return { httpOnly: true, secure: SECURE, sameSite: "lax", path, maxAge };
}

export const sessionCookieOptions = (maxAge: number = SESSION_TTL_SECONDS): CookieOptions => cookieOptions("/", maxAge);
export const oauthCookieOptions = (maxAge: number = OAUTH_TTL_SECONDS): CookieOptions => cookieOptions(OAUTH_PATH, maxAge);

const AVATAR_PATTERN = /^https:\/\/avatars\.githubusercontent\.com\/[\w\-./?=&%]{1,200}$/;

/** Builds a viewer from GitHub's `/user` fields; null when they are not what GitHub sends. */
export function toViewer(login: unknown, name: unknown, avatar: unknown): Viewer | null {
  if (typeof login !== "string" || !isValidUsername(login)) return null;
  return {
    login,
    name: typeof name === "string" && name.trim() ? name.trim().slice(0, 120) : null,
    avatar: typeof avatar === "string" && AVATAR_PATTERN.test(avatar) ? avatar : `https://avatars.githubusercontent.com/${login}`,
  };
}

export function sealSession(session: Session, config: AuthConfig): string {
  return seal({ t: session.token, l: session.login, n: session.name, a: session.avatar }, "session", config.secret, SESSION_TTL_SECONDS);
}

export function openSession(value: string | undefined, config: AuthConfig): Session | null {
  const data = unseal(value, "session", config.secret) as { t?: unknown; l?: unknown; n?: unknown; a?: unknown } | null;
  if (!data || typeof data.t !== "string" || !/^[\w-]{20,255}$/.test(data.t)) return null;
  const viewer = toViewer(data.l, data.n, data.a);
  return viewer ? { ...viewer, token: data.t } : null;
}

export function sealIntent(intent: OauthIntent, config: AuthConfig): string {
  return seal({ s: intent.state, r: intent.returnTo }, "oauth", config.secret, OAUTH_TTL_SECONDS);
}

export function openIntent(value: string | undefined, config: AuthConfig): OauthIntent | null {
  const data = unseal(value, "oauth", config.secret) as { s?: unknown; r?: unknown } | null;
  if (!data || typeof data.s !== "string" || typeof data.r !== "string") return null;
  return { state: data.s, returnTo: data.r };
}

/** The current request's session, or null when sign-in is off, absent, expired or forged. */
export async function readSession(): Promise<{ config: AuthConfig; session: Session | null } | null> {
  const config = authConfig();
  if (!config) return null;
  const store = await cookies();
  return { config, session: openSession(store.get(SESSION_COOKIE)?.value, config) };
}

export function viewerOf(session: Session): Viewer {
  return { login: session.login, name: session.name, avatar: session.avatar };
}

/** Every auth route answers like a route that does not exist until the owner configures sign-in. */
export function disabledResponse(): Response {
  return Response.json({ error: "Sign-in is not enabled on this site." }, { status: 404, headers: { "Cache-Control": "no-store" } });
}
