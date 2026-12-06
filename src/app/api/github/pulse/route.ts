import { PULSE_REVALIDATE_SECONDS, loadPulse } from "@/lib/github/world/pulse";
import { failureResponse, successCache } from "@/lib/github/world/respond";

export const maxDuration = 30;
// Always answered at request time; the CDN (and the upstream data cache) hold it for ten minutes.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const pulse = await loadPulse();
    return Response.json(pulse, { headers: { "Cache-Control": successCache(PULSE_REVALIDATE_SECONDS, 3_600) } });
  } catch (error) {
    return failureResponse(error, "pulse");
  }
}
