import { findRunningSuggestionsJobId } from "@/lib/industry-suggestions-job";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async () => {
  const jobId = findRunningSuggestionsJobId();
  return Response.json({ jobId }, { headers: { "Cache-Control": "no-store" } });
});