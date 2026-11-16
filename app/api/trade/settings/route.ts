import { NextRequest } from "next/server";
import { ensureRegionCatalog } from "@/lib/trade-regions";
import {
  DEFAULT_TRADE_SETTINGS,
  loadTradeSettings,
  saveTradeSettings,
  TRADE_HUBS,
  normalizeTradeSettings,
  type TradeSettings,
} from "@/lib/trade-settings";
import { listTradeRegions } from "@/lib/trade-regions";
import { loadTradeSyncMeta } from "@/lib/trade-sync";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const GET = withLocalUser(async () => {
  await ensureRegionCatalog();
  return Response.json({
    settings: loadTradeSettings(),
    defaults: DEFAULT_TRADE_SETTINGS,
    hubs: TRADE_HUBS,
    regions: listTradeRegions(),
    syncMeta: loadTradeSyncMeta(),
  });
});

export const PUT = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as { settings?: unknown };
  const settings = saveTradeSettings(normalizeTradeSettings(body.settings as Partial<TradeSettings>));
  return Response.json({ settings });
});