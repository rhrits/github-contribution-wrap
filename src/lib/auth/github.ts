/**
 * Server-only: the three GitHub calls sign-in needs. Nothing here is cached or logged, and failures
 * are reported without the code, token or account they concerned.
 */
import type { AuthConfig } from "./config";
import { toViewer } from "./session";
import type { Viewer } from "./viewer";

const TIMEOUT_MS = 10_000;
const REVOKE_TIMEOUT_MS = 4_000;
/** Generic client name; never identify the deployment or its owner upstream. */
const USER_AGENT = "commit-almanac";

export function authorizeUrl(config: AuthConfig, state: string, scope: string): string {
  const url = new URL("https://github.com/login/oauth/authorize");
  url.searchParams.set("client_id", config.clientId);
  url.searchParams.set("scope", scope);
  url.searchParams.set("state", state);
  return url.toString();
}

/** Trades the one-time code for an access token; null on any failure. */
export async function exchangeCode(config: AuthConfig, code: string): Promise<string | null> {
  try {
    const response = await fetch("https://github.com/login/oauth/access_token", {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/json", "User-Agent": USER_AGENT },
      body: JSON.stringify({ client_id: config.clientId, client_secret: config.clientSecret, code }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { access_token?: unknown };
    return typeof body.access_token === "string" && body.access_token ? body.access_token : null;
  } catch {
    return null;
  }
}

export async function fetchViewer(token: string): Promise<Viewer | null> {
  try {
    const response = await fetch("https://api.github.com/user", {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: `Bearer ${token}`,
        "User-Agent": USER_AGENT,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { login?: unknown; name?: unknown; avatar_url?: unknown };
    return toViewer(body.login, body.name, body.avatar_url);
  } catch {
    return null;
  }
}

/** Best effort: asks GitHub to invalidate the token ("Delete an app token"). The cookie is cleared regardless. */
export async function revokeToken(config: AuthConfig, token: string): Promise<boolean> {
  try {
    const basic = Buffer.from(`${config.clientId}:${config.clientSecret}`).toString("base64");
    const response = await fetch(`https://api.github.com/applications/${encodeURIComponent(config.clientId)}/token`, {
      method: "DELETE",
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        Authorization: `Basic ${basic}`,
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify({ access_token: token }),
      cache: "no-store",
      signal: AbortSignal.timeout(REVOKE_TIMEOUT_MS),
    });
    return response.status === 204;
  } catch {
    return false;
  }
}
