import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/config";
import { revokeToken } from "@/lib/auth/github";
import { disabledResponse, openSession, PRIVATE_NO_STORE, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { AUTH_INTENT_HEADER } from "@/lib/auth/viewer";

export const maxDuration = 15;

/** A sign-out must come from this site's own script: other origins cannot send the custom header. */
function sameSite(request: NextRequest): boolean {
  if (request.headers.get(AUTH_INTENT_HEADER) !== "sign-out") return false;
  const site = request.headers.get("sec-fetch-site");
  return site === null || site === "same-origin";
}

/** Clears the session cookie and asks GitHub to invalidate the token it held. */
export async function POST(request: NextRequest) {
  const config = authConfig();
  if (!config) return disabledResponse();
  if (!sameSite(request)) {
    return Response.json({ error: "Sign out from the site itself." }, { status: 403, headers: { "Cache-Control": PRIVATE_NO_STORE } });
  }

  const session = openSession(request.cookies.get(SESSION_COOKIE)?.value, config);
  const revoked = session ? await revokeToken(config, session.token) : false;
  const response = NextResponse.json({ ok: true, revoked }, { headers: { "Cache-Control": PRIVATE_NO_STORE } });
  response.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return response;
}
