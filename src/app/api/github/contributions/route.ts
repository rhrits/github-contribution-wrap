import { GithubDataError, loadWrapPayload } from "@/lib/github/load";
import { isValidUsername, normalizeUsername } from "@/lib/github/username";

export const maxDuration = 60;

const SUCCESS_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400";

function errorResponse(status: number, message: string) {
  // A missing user can be cached briefly; rate limits and upstream failures must not be.
  const cacheControl = status === 404 ? "public, s-maxage=300" : "no-store";
  return Response.json({ error: message }, { status, headers: { "Cache-Control": cacheControl } });
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const raw = url.searchParams.get("username") ?? "";
  const login = normalizeUsername(raw);
  if (!login) return errorResponse(400, "Add a GitHub username.");
  if (!isValidUsername(login)) return errorResponse(400, "That doesn't look like a GitHub username.");

  // One CDN entry per account: send "@Torvalds" and "torvalds " to the same lowercase URL.
  const canonical = login.toLowerCase();
  if (raw !== canonical || url.searchParams.size !== 1) {
    const target = new URL(url.pathname, url.origin);
    target.searchParams.set("username", canonical);
    return new Response(null, {
      status: 308,
      headers: { Location: `${target.pathname}${target.search}`, "Cache-Control": "public, s-maxage=86400" },
    });
  }

  try {
    const payload = await loadWrapPayload(canonical);
    return Response.json(payload, { headers: { "Cache-Control": SUCCESS_CACHE } });
  } catch (error) {
    if (error instanceof GithubDataError) return errorResponse(error.status, error.message);
    console.error("wrap payload failed", error);
    return errorResponse(502, "Could not reach GitHub. Try again in a moment.");
  }
}
