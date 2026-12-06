import { REPO_REVALIDATE_SECONDS, loadRepoDetail } from "@/lib/github/world/repo";
import { errorResponse, failureResponse, successCache } from "@/lib/github/world/respond";
import { parseFullName } from "@/lib/github/world/validate";

export const maxDuration = 30;

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("full_name") ?? "";
  if (!raw) return errorResponse(400, "Add a repository as owner/name.");
  const ref = parseFullName(raw);
  if (!ref) return errorResponse(400, "That doesn't look like a repository name (owner/name).");

  try {
    const detail = await loadRepoDetail(ref);
    return Response.json(detail, { headers: { "Cache-Control": successCache(REPO_REVALIDATE_SECONDS, 86_400) } });
  } catch (error) {
    return failureResponse(error, "repo detail");
  }
}
