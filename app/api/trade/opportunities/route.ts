import { NextRequest } from "next/server";
import { listTradeOpportunities } from "@/lib/trade-opportunities";
import { loadTradeSettings } from "@/lib/trade-settings";
import { ensureTradeOrderTypeNames } from "@/lib/type-names";
import { currentUserId } from "@/lib/user-context";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async (request: NextRequest) => {
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? 200);
  const minMarginIsk = Number(request.nextUrl.searchParams.get("minMargin") ?? 0);
  const settings = loadTradeSettings();
  await ensureTradeOrderTypeNames(currentUserId());
  const { opportunities, needsSync, fees } = await listTradeOpportunities(settings, {
    limit: Number.isFinite(limit) ? limit : 200,
    minMarginIsk: Number.isFinite(minMarginIsk) ? minMarginIsk : 0,
  });
  if (needsSync) {
    return Response.json(
      {
        opportunities: [],
        needsSync: true,
        fees,
        error: "Sync market data for your current filters first.",
      },
      { status: 200 },
    );
  }
  return Response.json({ opportunities, needsSync: false, fees });
});