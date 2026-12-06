import { PlatformError, loadPlatformActivity } from "@/lib/platforms/fetchers";
import { isValidHandle, normalizeHandle, platformInfo } from "@/lib/platforms/registry";
import type { PlatformErrorBody } from "@/lib/platforms/types";

export const maxDuration = 60;

const SUCCESS_CACHE = "public, s-maxage=3600, stale-while-revalidate=86400";

function errorResponse(status: number, message: string) {
  // A missing profile can be cached briefly; upstream failures must not be.
  const cacheControl = status === 404 ? "public, s-maxage=300" : "no-store";
  const body: PlatformErrorBody = { error: message };
  return Response.json(body, { status, headers: { "Cache-Control": cacheControl } });
}

export async function GET(request: Request, { params }: { params: Promise<{ platform: string }> }) {
  const { platform } = await params;
  const info = platformInfo(platform);
  if (!info) return errorResponse(404, "That platform isn't supported.");

  const username = normalizeHandle(new URL(request.url).searchParams.get("username") ?? "");
  if (!username) return errorResponse(400, `Add a ${info.name} handle.`);
  if (!isValidHandle(info.id, username)) return errorResponse(400, `That doesn't look like a ${info.name} handle.`);

  try {
    const activity = await loadPlatformActivity(info.id, username);
    return Response.json(activity, { headers: { "Cache-Control": SUCCESS_CACHE } });
  } catch (error) {
    if (error instanceof PlatformError) return errorResponse(error.status, error.message);
    console.error("platform activity failed", info.id, error);
    return errorResponse(502, `${info.name} didn't answer. Try again in a moment.`);
  }
}
