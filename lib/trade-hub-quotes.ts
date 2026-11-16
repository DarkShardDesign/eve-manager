import { loadTradeItem, type TradeItemPayload } from "./trade-market";
import { TRADE_HUBS } from "./trade-shared";
import type { TradeSettings } from "./trade-settings";

export function tradeHubByStationId(stationId: number): (typeof TRADE_HUBS)[number] | undefined {
  return TRADE_HUBS.find((h) => h.stationId === stationId);
}

export function tradeHubLabel(stationId: number | null | undefined): string {
  if (!stationId) return "Trade filters (all)";
  const hub = tradeHubByStationId(stationId);
  return hub?.name ?? `Station ${stationId}`;
}

function cheapestAskAmongTradeHubs(item: TradeItemPayload): number | null {
  const hubIds = new Set<number>(TRADE_HUBS.map((h) => h.stationId));
  const asks = item.locations
    .filter((l) => hubIds.has(l.locationId))
    .map((l) => l.bestSell)
    .filter((n): n is number => n != null && n > 0);
  return asks.length ? Math.min(...asks) : item.cheapestAsk;
}

export function quoteAtStationFromItem(
  item: TradeItemPayload,
  stationId: number | null | undefined,
): { ask: number | null; bid: number | null; locationName: string | null } {
  if (!stationId) {
    return { ask: item.cheapestAsk, bid: item.highestBid, locationName: null };
  }
  const loc = item.locations.find((l) => l.locationId === stationId);
  const ask = loc?.bestSell ?? cheapestAskAmongTradeHubs(item);
  return {
    ask,
    bid: loc?.bestBuy ?? null,
    locationName: loc?.locationName ?? tradeHubLabel(stationId),
  };
}

export async function tradeQuoteAtStation(
  typeId: number,
  settings: TradeSettings,
  stationId: number | null | undefined,
): Promise<{ ask: number | null; bid: number | null; locationName: string | null }> {
  const item = await loadTradeItem(typeId, settings);
  return quoteAtStationFromItem(item, stationId);
}

/** Same filtered cache as Trade item search — outlier-capped avg sell at hub or trade hubs only. */
export function avgSellFromItem(item: TradeItemPayload, stationId: number | null | undefined): number | null {
  const hubIds = new Set<number>(TRADE_HUBS.map((h) => h.stationId));
  if (stationId) {
    const loc = item.locations.find((l) => l.locationId === stationId);
    if (loc?.avgSell != null) return loc.avgSell;
    return avgSellFromItem(item, null);
  }
  let vol = 0;
  let notional = 0;
  for (const loc of item.locations) {
    if (!hubIds.has(loc.locationId)) continue;
    if (loc.avgSell == null) continue;
    const v = loc.avgSellVolume > 0 ? loc.avgSellVolume : loc.sellVolume;
    if (v <= 0) continue;
    vol += v;
    notional += loc.avgSell * v;
  }
  return vol > 0 ? notional / vol : null;
}

export function listedSellVolumeFromItem(item: TradeItemPayload, sellHubStationId: number | null): number {
  const hubIds = new Set<number>(TRADE_HUBS.map((h) => h.stationId));
  if (sellHubStationId) {
    const loc = item.locations.find((l) => l.locationId === sellHubStationId);
    return loc?.avgSellVolume ?? loc?.sellVolume ?? 0;
  }
  let vol = 0;
  for (const loc of item.locations) {
    if (!hubIds.has(loc.locationId)) continue;
    vol += loc.avgSellVolume > 0 ? loc.avgSellVolume : loc.sellVolume;
  }
  return vol;
}

export async function volumeWeightedAverageSell(
  typeId: number,
  settings: TradeSettings,
  stationId: number | null | undefined,
): Promise<number | null> {
  const item = await loadTradeItem(typeId, settings);
  return avgSellFromItem(item, stationId);
}