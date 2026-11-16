import { scheduleYield } from "./async-yield";
import { blueprintProductTypeId } from "./blueprint-products";
import { ensureEverefBlueprint } from "./industry-blueprint-everef-cache";
import {
  manufacturingActivity,
  materialLines,
  productForBlueprint,
  type EverefBlueprint,
} from "./everef-blueprint";
import { mapPool } from "./esi";
import type { IndustrySuggestionsProgress } from "./industry-suggestions";
import {
  ensureMarketHistory,
  regionIdForSellHub,
  sumHistoryVolume,
  type ProductLiquidity,
} from "./trade-market-history";
import { loadTradeItem, type TradeItemPayload } from "./trade-market";
import {
  avgSellFromItem,
  listedSellVolumeFromItem,
  quoteAtStationFromItem,
} from "./trade-hub-quotes";
import { ensureTypeMeta } from "./type-meta";
import { loadTradeSettings } from "./trade-settings";

export type HubQuote = { ask: number | null; bid: number | null };
export type SellHubQuote = HubQuote & { avgSell: number | null };

export type IndustryRankMarketCache = {
  blueprints: Map<number, EverefBlueprint>;
  buyAtHub: Map<number, HubQuote>;
  sellAtHub: Map<number, SellHubQuote>;
  liquidity: Map<number, ProductLiquidity>;
};

type PrepBlueprint = { blueprintTypeId: number };

function collectTypeIdsForBlueprint(
  blueprint: EverefBlueprint,
  blueprintTypeId: number,
): { materialAndRelated: number[]; productTypeId: number | null } {
  const mfg = manufacturingActivity(blueprint);
  if (!mfg) return { materialAndRelated: [], productTypeId: null };
  const cachedProductId = blueprintProductTypeId(blueprintTypeId);
  const product = productForBlueprint(blueprint, blueprintTypeId, cachedProductId);
  const materialIds = materialLines(mfg).map((m) => m.type_id);
  const researchTypeIds = [
    ...materialLines(blueprint.activities?.research_material),
    ...materialLines(blueprint.activities?.research_time),
  ].map((m) => m.type_id);
  const related = [...new Set([...materialIds, ...researchTypeIds, blueprintTypeId])];
  return { materialAndRelated: related, productTypeId: product?.typeId ?? null };
}

/** Parse blueprints, union all material/product type IDs, then load market + ESI history once. */
export async function buildIndustryRankMarketCache(
  blueprints: PrepBlueprint[],
  buyHubStationId: number | null,
  sellHubStationId: number | null,
  onProgress?: (progress: IndustrySuggestionsProgress) => void,
): Promise<IndustryRankMarketCache> {
  const settings = loadTradeSettings();

  const blueprintMap = new Map<number, EverefBlueprint>();
  const totalBp = blueprints.length;
  let bpDone = 0;
  await mapPool(blueprints, 8, async (row) => {
    await scheduleYield();
    const data = await ensureEverefBlueprint(row.blueprintTypeId);
    if (data) blueprintMap.set(row.blueprintTypeId, data);
    bpDone += 1;
    onProgress?.({
      phase: "prepare",
      done: bpDone,
      total: Math.max(1, totalBp),
      label: `Blueprint data ${bpDone}/${totalBp}`,
    });
  });

  const tradeTypeIds = new Set<number>();
  const productTypeIds = new Set<number>();
  for (const row of blueprints) {
    const bp = blueprintMap.get(row.blueprintTypeId);
    if (!bp) continue;
    const { materialAndRelated, productTypeId } = collectTypeIdsForBlueprint(bp, row.blueprintTypeId);
    for (const id of materialAndRelated) tradeTypeIds.add(id);
    if (productTypeId) {
      tradeTypeIds.add(productTypeId);
      productTypeIds.add(productTypeId);
    }
  }

  const allTradeIds = [...tradeTypeIds];
  onProgress?.({
    phase: "prepare",
    done: 0,
    total: Math.max(1, allTradeIds.length),
    label: `Type metadata for ${allTradeIds.length} items`,
  });
  await ensureTypeMeta(allTradeIds);

  const items = new Map<number, TradeItemPayload>();
  let itemDone = 0;
  await mapPool(allTradeIds, 4, async (typeId) => {
    await scheduleYield();
    items.set(typeId, await loadTradeItem(typeId, settings));
    itemDone += 1;
    onProgress?.({
      phase: "prepare",
      done: itemDone,
      total: Math.max(1, allTradeIds.length),
      label: `Hub prices ${itemDone}/${allTradeIds.length}`,
    });
  });

  const cache: IndustryRankMarketCache = {
    blueprints: blueprintMap,
    buyAtHub: new Map(),
    sellAtHub: new Map(),
    liquidity: new Map(),
  };

  for (const [typeId, item] of items) {
    const buy = quoteAtStationFromItem(item, buyHubStationId);
    cache.buyAtHub.set(typeId, { ask: buy.ask, bid: buy.bid });
    const sell = quoteAtStationFromItem(item, sellHubStationId);
    cache.sellAtHub.set(typeId, {
      ask: sell.ask,
      bid: sell.bid,
      avgSell: avgSellFromItem(item, sellHubStationId),
    });
  }

  const regionId = regionIdForSellHub(sellHubStationId);
  const products = [...productTypeIds];
  let histDone = 0;
  await mapPool(products, 2, async (typeId) => {
    await scheduleYield();
    if (regionId) await ensureMarketHistory(regionId, typeId);
    histDone += 1;
    onProgress?.({
      phase: "prepare",
      done: histDone,
      total: Math.max(1, products.length),
      label: `Sales history (ESI) ${histDone}/${products.length}`,
    });
  });

  for (const typeId of products) {
    const item = items.get(typeId);
    const listedSellVolume = item ? listedSellVolumeFromItem(item, sellHubStationId) : 0;
    const soldVolume30d = regionId ? sumHistoryVolume(regionId, typeId, 30) : 0;
    const dailySold = soldVolume30d / 30;
    const daysOfStock = dailySold > 0 ? listedSellVolume / dailySold : null;
    cache.liquidity.set(typeId, {
      regionId,
      listedSellVolume,
      soldVolume30d,
      daysOfStock,
    });
  }

  return cache;
}

function mergeMarketCaches(
  base: IndustryRankMarketCache,
  patch: IndustryRankMarketCache,
): IndustryRankMarketCache {
  for (const [k, v] of patch.blueprints) base.blueprints.set(k, v);
  for (const [k, v] of patch.buyAtHub) base.buyAtHub.set(k, v);
  for (const [k, v] of patch.sellAtHub) base.sellAtHub.set(k, v);
  for (const [k, v] of patch.liquidity) base.liquidity.set(k, v);
  return base;
}

/** Fetch market/ESI only for blueprints not already covered by the app snapshot. */
export async function extendMarketCache(
  base: IndustryRankMarketCache,
  blueprints: PrepBlueprint[],
  buyHubStationId: number | null,
  sellHubStationId: number | null,
  onProgress?: (progress: IndustrySuggestionsProgress) => void,
): Promise<IndustryRankMarketCache> {
  const missing = blueprints.filter((b) => !base.blueprints.has(b.blueprintTypeId));
  if (!missing.length) return base;
  onProgress?.({
    phase: "prepare",
    done: 0,
    total: missing.length,
    label: `Extending market snapshot for ${missing.length} new blueprint(s)`,
  });
  const patch = await buildIndustryRankMarketCache(missing, buyHubStationId, sellHubStationId, onProgress);
  return mergeMarketCaches(base, patch);
}