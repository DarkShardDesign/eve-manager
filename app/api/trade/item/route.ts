import { NextRequest } from "next/server";
import { loadTradeItem } from "@/lib/trade-market";
import { loadTradeSettings } from "@/lib/trade-settings";
import { ensureTypeNames } from "@/lib/type-names";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async (request: NextRequest) => {
  const typeId = Number(request.nextUrl.searchParams.get("typeId"));
  if (!Number.isFinite(typeId) || typeId <= 0) {
    return Response.json({ error: "Invalid typeId." }, { status: 400 });
  }
  try {
    await ensureTypeNames([typeId]);
    const item = await loadTradeItem(typeId, loadTradeSettings());
    return Response.json({ item });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
});