import { NextRequest } from "next/server";
import { loadTradeSettings, normalizeTradeSettings, type TradeSettings } from "@/lib/trade-settings";
import { loadTradeSyncMeta, syncTradeMarkets } from "@/lib/trade-sync";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = withLocalUser(async () => {
  const meta = loadTradeSyncMeta();
  const settings = loadTradeSettings();
  return Response.json({ meta, settings });
});

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as { settings?: Partial<TradeSettings> };
  const settings = body.settings
    ? normalizeTradeSettings(body.settings)
    : loadTradeSettings();
  const regionIds = settings.regionIds.length
    ? settings.regionIds
    : settings.hubStationIds.length
      ? "hub-derived regions"
      : "default trade regions";
  try {
    const result = await syncTradeMarkets(settings);
    return Response.json({
      ok: true,
      result,
      meta: loadTradeSyncMeta(),
      note:
        typeof regionIds === "string"
          ? `Synced orders for ${result.regionIds.length} region(s)${result.hubOnly ? " (hub stations only)" : ""}.`
          : undefined,
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 502 },
    );
  }
});