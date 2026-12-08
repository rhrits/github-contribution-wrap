import { NextResponse } from "next/server";
import { disabledResponse, PRIVATE_NO_STORE, readSession, SESSION_COOKIE, sessionCookieOptions } from "@/lib/auth/session";
import { GithubDataError, loadWrapPayload } from "@/lib/github/load";
import { PrivateAccessError, withPrivateActivity } from "@/lib/github/private";

export const maxDuration = 60;

function errorResponse(status: number, message: string, signOut = false): NextResponse {
  const response = NextResponse.json({ error: message }, { status, headers: { "Cache-Control": PRIVATE_NO_STORE } });
  if (signOut) response.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(0));
  return response;
}

/**
 * The signed-in visitor's own wrap, with private contribution counts. It takes no username: the account
 * comes from the session, so nobody can ask for someone else's private numbers. Never cached anywhere.
 */
export async function GET() {
  const auth = await readSession();
  if (!auth) return disabledResponse();
  if (!auth.session) return errorResponse(401, "Sign in with GitHub to include your private contributions.");

  try {
    const publicPayload = await loadWrapPayload(auth.session.login.toLowerCase());
    const payload = await withPrivateActivity(publicPayload, auth.session.token);
    return Response.json(payload, { headers: { "Cache-Control": PRIVATE_NO_STORE, Vary: "Cookie" } });
  } catch (error) {
    if (error instanceof PrivateAccessError) return errorResponse(401, "Your sign-in has ended. Sign in again to include private contributions.", true);
    if (error instanceof GithubDataError) return errorResponse(error.status, error.message);
    console.error("private wrap failed", error instanceof Error ? error.name : "unknown error");
    return errorResponse(502, "Could not reach GitHub. Try again in a moment.");
  }
}
