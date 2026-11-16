/** Client-safe trade constants and types (no DB / Node imports). */

export const DEFAULT_TRADE_REGION_IDS = [
  10000002, 10000043, 10000032, 10000030, 10000042,
] as const;

export const TRADE_HUBS = [
  { stationId: 60003760, name: "Jita 4-4", regionId: 10000002, regionName: "The Forge" },
  { stationId: 60008494, name: "Amarr VIII", regionId: 10000043, regionName: "Domain" },
  { stationId: 60011866, name: "Dodixie", regionId: 10000032, regionName: "Sinq Laison" },
  { stationId: 60004588, name: "Rens", regionId: 10000030, regionName: "Heimatar" },
  { stationId: 60005686, name: "Hek", regionId: 10000042, regionName: "Metropolis" },
] as const;

export type TradeSettings = {
  includeHighSec: boolean;
  includeLowSec: boolean;
  includeNullSec: boolean;
  regionIds: number[];
  hubStationIds: number[];
  /** When using hub regions, sync/list all stations in those regions (security-filtered), not just hub NPCs. */
  includeAllRegionSystems: boolean;
};

/**
 * Order prices outside [anchor ÷ cap, anchor × cap] are ignored for best buy/sell,
 * volume-weighted avg sell, and downstream profit (bait 0.01 buys, joke high sells).
 */
export const TRADE_AVG_SELL_OUTLIER_CAP = 3;

export const DEFAULT_TRADE_SETTINGS: TradeSettings = {
  includeHighSec: true,
  includeLowSec: false,
  includeNullSec: false,
  regionIds: [],
  hubStationIds: TRADE_HUBS.map((h) => h.stationId),
  includeAllRegionSystems: false,
};

/** Hub pickers define regions; optionally restrict to hub station IDs only. */
export function tradeSyncHubStationsOnly(settings: TradeSettings): boolean {
  if (settings.includeAllRegionSystems) return false;
  if (settings.regionIds.length > 0) return false;
  return settings.hubStationIds.length > 0;
}

export function resolvedTradeRegionIds(settings: TradeSettings): number[] {
  if (settings.regionIds.length) {
    return [...new Set(settings.regionIds.filter((id) => Number.isFinite(id) && id > 0))];
  }
  const hubRegions = new Set<number>();
  for (const id of settings.hubStationIds) {
    const hub = TRADE_HUBS.find((h) => h.stationId === id);
    if (hub) hubRegions.add(hub.regionId);
  }
  if (hubRegions.size) return [...hubRegions];
  return [...DEFAULT_TRADE_REGION_IDS];
}

/** Speculation sync: only the buy/sell hubs picked on the form (hub-station orders only). */
export function tradeSettingsForSpeculationSync(
  base: TradeSettings,
  buyHubStationId: number,
  sellHubStationId: number,
): TradeSettings | null {
  const hubStationIds = new Set<number>();
  for (const stationId of [buyHubStationId, sellHubStationId]) {
    if (!Number.isFinite(stationId) || stationId <= 0) continue;
    const hub = TRADE_HUBS.find((h) => h.stationId === stationId);
    if (hub) hubStationIds.add(hub.stationId);
  }
  if (!hubStationIds.size) return null;
  return {
    ...base,
    regionIds: [],
    hubStationIds: [...hubStationIds],
    includeAllRegionSystems: false,
  };
}

export function syncMatchesFilters(
  settings: TradeSettings,
  meta: TradeMarketSyncMeta | null | undefined,
): boolean {
  if (!meta) return false;
  const needed = [...resolvedTradeRegionIds(settings)].sort((a, b) => a - b);
  const synced = [...meta.regionIds].sort((a, b) => a - b);
  if (needed.length !== synced.length) return false;
  if (!needed.every((id, i) => id === synced[i])) return false;
  const expectHubOnly = tradeSyncHubStationsOnly(settings);
  return meta.hubOnly === expectHubOnly;
}

export type TradeLocationQuote = {
  locationId: number;
  locationName: string;
  regionId: number;
  regionName: string;
  systemId: number;
  security: number | null;
  bestSell: number | null;
  /** Volume-weighted mean sell price at this location (outliers capped, see TRADE_AVG_SELL_OUTLIER_CAP). */
  avgSell: number | null;
  /** Sell volume that contributed to avgSell (excludes outlier listings). */
  avgSellVolume: number;
  sellVolume: number;
  bestBuy: number | null;
  buyVolume: number;
};

export type TradeMarketSyncMeta = {
  lastSyncAt: string;
  regionIds: number[];
  ordersCount: number;
  hubOnly: boolean;
};

export type TradeItemPayload = {
  typeId: number;
  typeName: string;
  cheapestAsk: number | null;
  highestBid: number | null;
  regionsQueried: number[];
  locations: TradeLocationQuote[];
  source: "cache" | "live";
};

export type TradeOpportunity = {
  typeId: number;
  typeName: string;
  /** Buy from sell order (you pay). */
  buyPrice: number;
  buyLocationId: number;
  buyLocationName: string;
  buyRegionName: string;
  /** Sell to buy order (you receive). */
  sellPrice: number;
  sellLocationId: number;
  sellLocationName: string;
  sellRegionName: string;
  /** Gross spread (pre-fees). */
  marginIsk: number;
  marginPct: number;
  marginIskWithSkills: number;
  marginPctWithSkills: number;
  marginIskWithoutSkills: number;
  marginPctWithoutSkills: number;
  volume: number;
  /** Gate jumps buy → sell under current security filters; null if no valid route. */
  jumps: number | null;
};

export type TradeFeeSummary = {
  accountingLevel: number;
  brokerRelationsLevel: number;
  characterId: number | null;
  characterName: string | null;
  salesTaxPct: number;
  brokerFeePct: number;
};

export const TRADE_TAB_IDS = ["items", "trades"] as const;
export type TradeTabId = (typeof TRADE_TAB_IDS)[number];

export const TRADE_TAB_LABELS: Record<TradeTabId, string> = {
  items: "Item search",
  trades: "Buy / sell trades",
};