import { NextResponse, type NextRequest } from "next/server";
import { authConfig, OAUTH_SCOPE } from "@/lib/auth/config";
import { authorizeUrl } from "@/lib/auth/github";
import { randomState, safeReturnTo } from "@/lib/auth/seal";
import { disabledResponse, OAUTH_COOKIE, oauthCookieOptions, sealIntent } from "@/lib/auth/session";

/** Starts the GitHub OAuth web flow. The `state` lives only in a ten-minute encrypted cookie. */
export async function GET(request: NextRequest) {
  const config = authConfig();
  if (!config) return disabledResponse();

  const state = randomState();
  const returnTo = safeReturnTo(request.nextUrl.searchParams.get("returnTo"));
  const response = new NextResponse(null, {
    status: 302,
    headers: { Location: authorizeUrl(config, state, OAUTH_SCOPE), "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });
  response.cookies.set(OAUTH_COOKIE, sealIntent({ state, returnTo }, config), oauthCookieOptions());
  return response;
}
