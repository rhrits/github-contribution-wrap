import { isValidUsername, normalizeUsername } from "@/lib/github/username";
import { errorResponse, failureResponse, successCache } from "@/lib/github/world/respond";
import { USER_REVALIDATE_SECONDS, loadUserDetail } from "@/lib/github/world/user";

export const maxDuration = 30;

export async function GET(request: Request) {
  const login = normalizeUsername(new URL(request.url).searchParams.get("login") ?? "");
  if (!login) return errorResponse(400, "Add a GitHub login.");
  if (!isValidUsername(login)) return errorResponse(400, "That doesn't look like a GitHub login.");

  try {
    const detail = await loadUserDetail(login);
    return Response.json(detail, { headers: { "Cache-Control": successCache(USER_REVALIDATE_SECONDS, 86_400) } });
  } catch (error) {
    return failureResponse(error, "user detail");
  }
}
