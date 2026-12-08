import { NextResponse, type NextRequest } from "next/server";
import { authConfig } from "@/lib/auth/config";
import { exchangeCode, fetchViewer } from "@/lib/auth/github";
import { safeEqual, safeReturnTo, withParam } from "@/lib/auth/seal";
import {
  disabledResponse,
  OAUTH_COOKIE,
  oauthCookieOptions,
  openIntent,
  sealSession,
  SESSION_COOKIE,
  sessionCookieOptions,
} from "@/lib/auth/session";
import { AUTH_NOTICE_PARAM, type AuthNotice } from "@/lib/auth/viewer";

export const maxDuration = 30;

/** Sends the visitor back to a path on this site; the one-time `state` cookie is always cleared. */
function back(path: string): NextResponse {
  const response = new NextResponse(null, {
    status: 302,
    headers: { Location: path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  response.cookies.set(OAUTH_COOKIE, "", oauthCookieOptions(0));
  return response;
}

function stopped(returnTo: string, notice: AuthNotice): NextResponse {
  return back(withParam(returnTo, AUTH_NOTICE_PARAM, notice));
}

/**
 * GitHub redirects here after the consent screen. The code is exchanged server-side and the token goes
 * straight into the encrypted session cookie: it is not written anywhere else and never reaches page scripts.
 */
export async function GET(request: NextRequest) {
  const config = authConfig();
  if (!config) return disabledResponse();

  const params = request.nextUrl.searchParams;
  const intent = openIntent(request.cookies.get(OAUTH_COOKIE)?.value, config);
  // Without our own cookie this request was not started from this browser: tell it nothing more.
  if (!intent) return stopped("/", "failed");
  const returnTo = safeReturnTo(intent.returnTo);

  const state = params.get("state") ?? "";
  if (!safeEqual(state, intent.state)) return stopped(returnTo, "failed");
  if (params.get("error")) return stopped(returnTo, "cancelled");

  const code = params.get("code") ?? "";
  if (!/^[\w-]{8,128}$/.test(code)) return stopped(returnTo, "failed");

  const token = await exchangeCode(config, code);
  if (!token) return stopped(returnTo, "failed");
  const viewer = await fetchViewer(token);
  if (!viewer) return stopped(returnTo, "failed");

  const response = back(returnTo);
  response.cookies.set(SESSION_COOKIE, sealSession({ ...viewer, token }, config), sessionCookieOptions());
  return response;
}
