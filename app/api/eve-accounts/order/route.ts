import { NextRequest } from "next/server";
import { reorderEveAccounts } from "@/lib/eve-identity";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as { accountIds?: unknown };
  const raw = body.accountIds;
  if (!Array.isArray(raw)) {
    return Response.json({ error: "accountIds must be an array." }, { status: 400 });
  }
  const accountIds = raw.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0);
  if (!accountIds.length) {
    return Response.json({ error: "No valid account ids." }, { status: 400 });
  }
  reorderEveAccounts(accountIds);
  return Response.json({ ok: true });
});