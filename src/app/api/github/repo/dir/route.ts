import { REPO_REVALIDATE_SECONDS, loadRepoDir } from "@/lib/github/world/repo";
import { errorResponse, failureResponse, successCache } from "@/lib/github/world/respond";
import { parseDirPath, parseFullName } from "@/lib/github/world/validate";

export const maxDuration = 30;

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const raw = params.get("full_name") ?? "";
  if (!raw) return errorResponse(400, "Add a repository as owner/name.");
  const ref = parseFullName(raw);
  if (!ref) return errorResponse(400, "That doesn't look like a repository name (owner/name).");
  const segments = parseDirPath(params.get("path") ?? "");
  if (!segments) return errorResponse(400, "That doesn't look like a folder path.");

  try {
    const dir = await loadRepoDir(ref, segments);
    return Response.json(dir, { headers: { "Cache-Control": successCache(REPO_REVALIDATE_SECONDS, 86_400) } });
  } catch (error) {
    return failureResponse(error, "repo dir");
  }
}
