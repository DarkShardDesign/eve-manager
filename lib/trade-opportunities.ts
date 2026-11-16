import { cachePlaceIds, locationName } from "./esi-locations";
import { locationPassesFilters } from "./trade-filters";
import { resolvedTradeRegionIds, type TradeSettings } from "./trade-settings";
import { tradeSyncCoversRegions } from "./trade-sync";
import { regionName } from "./trade-regions";
import { getDb, typeName } from "./store";
import { currentUserId } from "./user-context";
import {
  feeProfileForActiveCharacter,
  feeProfileWithoutSkills,
  netMarginPct,
  totalNetMargin,
  brokerFeeRate,
  salesTaxRate,
  type TradeFeeProfile,
} from "./trade-fees";
import { attachRouteJumps } from "./trade-routes";
import type { TradeFeeSummary, TradeOpportunity } from "./trade-shared";

type OpportunityDraft = TradeOpportunity & { buySystemId: number; sellSystemId: number };

type LocAgg = {
  typeId: number;
  locationId: number;
  regionId: number;
  systemId: number;
  bestSell: number | null;
  sellVolume: number;
  bestBuy: number | null;
  buyVolume: number;
};

type AggRow = {
  type_id: number;
  location_id: number;
  region_id: number;
  system_id: number;
  best_sell: number | null;
  sell_vol: number;
  best_buy: number | null;
  buy_vol: number;
};

export async function listTradeOpportunities(
  settings: TradeSettings,
  opts?: { limit?: number; minMarginIsk?: number; feeProfile?: TradeFeeProfile },
): Promise<{ opportunities: TradeOpportunity[]; needsSync: boolean; fees: TradeFeeSummary }> {
  const withSkills = opts?.feeProfile ?? feeProfileForActiveCharacter();
  const withoutSkills = feeProfileWithoutSkills();
  const fees: TradeFeeSummary = {
    accountingLevel: withSkills.accountingLevel,
    brokerRelationsLevel: withSkills.brokerRelationsLevel,
    characterId: withSkills.characterId,
    characterName: withSkills.characterName,
    salesTaxPct: salesTaxRate(withSkills.accountingLevel) * 100,
    brokerFeePct: brokerFeeRate(withSkills.brokerRelationsLevel) * 100,
  };
  if (!tradeSyncCoversRegions(settings)) {
    return { opportunities: [], needsSync: true, fees };
  }

  const regionIds = resolvedTradeRegionIds(settings);
  if (!regionIds.length) return { opportunities: [], needsSync: false, fees };

  const placeholders = regionIds.map(() => "?").join(",");
  const rows = getDb()
    .prepare(
      `SELECT type_id, location_id, region_id, system_id,
              MIN(CASE WHEN is_buy_order = 0 THEN price END) AS best_sell,
              SUM(CASE WHEN is_buy_order = 0 THEN volume_remain ELSE 0 END) AS sell_vol,
              MAX(CASE WHEN is_buy_order = 1 THEN price END) AS best_buy,
              SUM(CASE WHEN is_buy_order = 1 THEN volume_remain ELSE 0 END) AS buy_vol
       FROM trade_market_orders
       WHERE user_id = ? AND region_id IN (${placeholders})
       GROUP BY type_id, location_id`,
    )
    .all(currentUserId(), ...regionIds) as AggRow[];

  const byType = new Map<number, LocAgg[]>();
  for (const row of rows) {
    if (!locationPassesFilters(row.location_id, row.system_id, settings)) continue;
    const bestSell = row.best_sell != null && Number.isFinite(row.best_sell) ? row.best_sell : null;
    const bestBuy = row.best_buy != null && Number.isFinite(row.best_buy) ? row.best_buy : null;
    if (bestSell == null && bestBuy == null) continue;

    const entry: LocAgg = {
      typeId: row.type_id,
      locationId: row.location_id,
      regionId: row.region_id,
      systemId: row.system_id,
      bestSell,
      sellVolume: row.sell_vol,
      bestBuy,
      buyVolume: row.buy_vol,
    };
    const list = byType.get(row.type_id) ?? [];
    list.push(entry);
    byType.set(row.type_id, list);
  }

  const minMargin = opts?.minMarginIsk ?? 0;
  const limit = Math.min(500, Math.max(1, opts?.limit ?? 200));
  const opportunities: OpportunityDraft[] = [];

  for (const [typeId, locs] of byType) {
    let bestBuyLoc: LocAgg | null = null;
    let bestSellLoc: LocAgg | null = null;

    for (const loc of locs) {
      if (loc.bestBuy != null && (bestBuyLoc == null || loc.bestBuy > (bestBuyLoc.bestBuy ?? 0))) {
        bestBuyLoc = loc;
      }
      if (loc.bestSell != null && (bestSellLoc == null || loc.bestSell < (bestSellLoc.bestSell ?? Infinity))) {
        bestSellLoc = loc;
      }
    }

    if (!bestBuyLoc?.bestBuy || !bestSellLoc?.bestSell) continue;
    const grossPerUnit = bestBuyLoc.bestBuy - bestSellLoc.bestSell;

    const volume = Math.min(bestSellLoc.sellVolume, bestBuyLoc.buyVolume);
    if (volume <= 0) continue;

    const marginIskWithSkills = totalNetMargin(
      bestSellLoc.bestSell,
      bestBuyLoc.bestBuy,
      volume,
      withSkills,
    );
    if (marginIskWithSkills < minMargin) continue;

    const marginIskWithoutSkills = totalNetMargin(
      bestSellLoc.bestSell,
      bestBuyLoc.bestBuy,
      volume,
      withoutSkills,
    );

    const marginPct = bestSellLoc.bestSell > 0 ? (grossPerUnit / bestSellLoc.bestSell) * 100 : 0;

    opportunities.push({
      typeId,
      typeName: typeName(typeId),
      buyPrice: bestSellLoc.bestSell,
      buyLocationId: bestSellLoc.locationId,
      buyLocationName: "",
      buyRegionName: regionName(bestSellLoc.regionId),
      sellPrice: bestBuyLoc.bestBuy,
      sellLocationId: bestBuyLoc.locationId,
      sellLocationName: "",
      sellRegionName: regionName(bestBuyLoc.regionId),
      marginIsk: grossPerUnit * volume,
      marginPct,
      marginIskWithSkills,
      marginPctWithSkills: netMarginPct(bestSellLoc.bestSell, bestBuyLoc.bestBuy, withSkills),
      marginIskWithoutSkills,
      marginPctWithoutSkills: netMarginPct(bestSellLoc.bestSell, bestBuyLoc.bestBuy, withoutSkills),
      volume,
      jumps: null,
      buySystemId: bestSellLoc.systemId,
      sellSystemId: bestBuyLoc.systemId,
    });
  }

  opportunities.sort(
    (a, b) =>
      b.marginIskWithSkills - a.marginIskWithSkills ||
      b.marginPctWithSkills - a.marginPctWithSkills,
  );

  const top = opportunities.slice(0, limit);
  await attachRouteJumps(top, settings);
  const placeIds = new Set<string>();
  for (const o of top) {
    placeIds.add(String(o.buyLocationId));
    placeIds.add(String(o.sellLocationId));
  }
  void cachePlaceIds([...placeIds]);
  const result: TradeOpportunity[] = top.map((o) => {
    o.buyLocationName = locationName(o.buyLocationId);
    o.sellLocationName = locationName(o.sellLocationId);
    const { buySystemId: _b, sellSystemId: _s, ...rest } = o;
    return rest;
  });

  return { opportunities: result, needsSync: false, fees };
}