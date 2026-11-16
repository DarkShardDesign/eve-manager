import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Preloads the heavy rank module in dev so the first Rank click is not blocked on compile. */
export const GET = withLocalUser(async () => {
  void import("@/lib/industry-suggestions-run");
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
});