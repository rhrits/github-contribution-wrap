import { disabledResponse, PRIVATE_NO_STORE, readSession, viewerOf } from "@/lib/auth/session";

/** Who is signed in on this browser: `{ login, name, avatar }` or `null`. Read from the cookie alone; never the token. */
export async function GET() {
  const auth = await readSession();
  if (!auth) return disabledResponse();
  return Response.json(auth.session ? viewerOf(auth.session) : null, {
    headers: { "Cache-Control": PRIVATE_NO_STORE, Vary: "Cookie" },
  });
}
