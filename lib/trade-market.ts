import { fetchMarketOrdersForType, mapPool, type EsiMarketOrder } from "./esi";
import { cachePlaceIds, locationName } from "./esi-locations";
import { regionName } from "./trade-regions";
import { typeName, getDb } from "./store";
import { locationAllowed, systemPassesSecurity } from "./trade-filters";
import { resolvedTradeRegionIds, type TradeSettings } from "./trade-settings";
import { warmSystemSecurities } from "./trade-security";
import { tradeSyncCoversRegions } from "./trade-sync";
import { currentUserId } from "./user-context";
import {
  TRADE_AVG_SELL_OUTLIER_CAP,
  type TradeItemPayload,
  type TradeLocationQuote,
} from "./trade-shared";

export type { TradeItemPayload, TradeLocationQuote } from "./trade-shared";

export type MarketTypeHit = {
  typeId: number;
  name: string;
};

type OrderRow = {
  region_id: number;
  location_id: number;
  system_id: number;
  is_buy_order: number;
  price: number;
  volume_remain: number;
};

export function searchTradeTypes(q: string, limit = 20): MarketTypeHit[] {
  const raw = q.trim();
  if (raw.length < 2 && !/^\d+$/.test(raw)) return [];
  const db = getDb();
  if (/^\d+$/.test(raw)) {
    const id = Number(raw);
    const row = db.prepare("SELECT type_id AS typeId, name FROM type_names WHERE type_id = ?").get(id) as
      | MarketTypeHit
      | undefined;
    if (row) return [row];
    const meta = db.prepare("SELECT type_id AS typeId, name FROM type_meta WHERE type_id = ?").get(id) as
      | MarketTypeHit
      | undefined;
    return meta ? [meta] : [{ typeId: id, name: typeName(id) }];
  }
  const like = `%${raw.replace(/[%_]/g, "")}%`;
  const prefix = `${raw.replace(/[%_]/g, "")}%`;
  const fromNames = db
    .prepare(
      `SELECT type_id AS typeId, name FROM type_names WHERE name LIKE ? COLLATE NOCASE
       ORDER BY CASE WHEN name LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, name LIMIT ?`,
    )
    .all(like, prefix, limit) as MarketTypeHit[];
  if (fromNames.length >= limit) return fromNames;
  const ids = new Set(fromNames.map((r) => r.typeId));
  const fromMeta = db
    .prepare(
      `SELECT type_id AS typeId, name FROM type_meta WHERE name LIKE ? COLLATE NOCASE
       ORDER BY CASE WHEN name LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, name LIMIT ?`,
    )
    .all(like, prefix, limit) as MarketTypeHit[];
  const out = [...fromNames];
  for (const row of fromMeta) {
    if (ids.has(row.typeId)) continue;
    out.push(row);
    ids.add(row.typeId);
    if (out.length >= limit) break;
  }
  return out;
}

type AggregatedOrder = {
  regionId: number;
  location_id: number;
  system_id: number;
  is_buy_order: boolean;
  price: number;
  volume_remain: number;
};

type OrderSlice = { price: number; volume: number };

function priceBand(anchor: number): { floor: number; cap: number } {
  return { floor: anchor / TRADE_AVG_SELL_OUTLIER_CAP, cap: anchor * TRADE_AVG_SELL_OUTLIER_CAP };
}

/** Skip bait low sells (0.01 ISK) when a real book exists — never skip a price tier with real depth. */
function referenceSellAnchor(sells: OrderSlice[]): number | null {
  if (!sells.length) return null;
  const volByPrice = new Map<number, number>();
  for (const s of sells) {
    if (!Number.isFinite(s.price) || s.price <= 0 || s.volume <= 0) continue;
    volByPrice.set(s.price, (volByPrice.get(s.price) ?? 0) + s.volume);
  }
  const tiers = [...volByPrice.entries()].sort((a, b) => a[0] - b[0]);
  if (!tiers.length) return null;
  const totalVol = tiers.reduce((sum, [, v]) => sum + v, 0);
  let i = 0;
  while (i < tiers.length - 1) {
    const [price, vol] = tiers[i]!;
    const [nextPrice] = tiers[i + 1]!;
    const gapToNext = price * TRADE_AVG_SELL_OUTLIER_CAP < nextPrice;
    const thinTier = vol < Math.min(25, totalVol * 0.05);
    if (gapToNext && thinTier) i++;
    else break;
  }
  return tiers[i]![0];
}

/** Min listed volume at a station before we trust it as a price reference for the wider market. */
const CONSENSUS_MIN_SELL_VOLUME = 25;

type LocQuoteScratch = TradeLocationQuote & {
  regionId: number;
  sellOrders: OrderSlice[];
  buyOrders: OrderSlice[];
};

/** Volume-weighted typical sell across stations with real depth — catches thin bait hubs. */
function consensusSellAnchor(locations: LocQuoteScratch[]): number | null {
  let vol = 0;
  let notional = 0;
  for (const loc of locations) {
    const v = loc.avgSellVolume > 0 ? loc.avgSellVolume : loc.sellVolume;
    if (v < CONSENSUS_MIN_SELL_VOLUME) continue;
    const p = loc.avgSell ?? loc.bestSell;
    if (p == null || p <= 0) continue;
    vol += v;
    notional += p * v;
  }
  if (vol > 0) return notional / vol;
  const trusted = locations
    .filter((l) => l.sellVolume >= CONSENSUS_MIN_SELL_VOLUME && l.bestSell != null && l.bestSell > 0)
    .map((l) => l.bestSell!)
    .sort((a, b) => a - b);
  return trusted[0] ?? null;
}

/** Re-quote a location when only bait high (or thin scam) sells exist vs the rest of the book. */
function resanitizeHubSells(loc: LocQuoteScratch, consensus: number): void {
  const localRef = loc.bestSell ?? referenceSellAnchor(loc.sellOrders);
  if (localRef == null || localRef <= 0) return;
  const cap = consensus * TRADE_AVG_SELL_OUTLIER_CAP;
  if (localRef <= cap) return;
  if (loc.sellVolume >= CONSENSUS_MIN_SELL_VOLUME) return;

  const sellAnchor = referenceSellAnchor(loc.sellOrders);
  const buyAnchor = referenceBuyAnchor(loc.buyOrders);
  const bookAnchor = consensus;
  const { avgSell, avgSellVolume } = avgSellFromOrders(bookAnchor, loc.sellOrders);
  loc.avgSell = avgSell;
  loc.avgSellVolume = avgSellVolume;
  loc.bestSell = robustBestSell(loc.sellOrders, sellAnchor ?? consensus, avgSell);
  loc.bestBuy = robustBestBuy(loc.buyOrders, buyAnchor, avgSell, loc.bestSell ?? consensus);
}

/** Skip bait high buys when a real book exists. */
function referenceBuyAnchor(buys: OrderSlice[]): number | null {
  const prices = [...new Set(buys.map((b) => b.price).filter((p) => p > 0))].sort((a, b) => b - a);
  if (!prices.length) return null;
  let i = 0;
  while (i < prices.length - 1 && prices[i]! > prices[i + 1]! * TRADE_AVG_SELL_OUTLIER_CAP) i++;
  return prices[i]!;
}

function avgSellFromOrders(anchor: number | null, sells: OrderSlice[]): {
  avgSell: number | null;
  avgSellVolume: number;
} {
  if (anchor == null || anchor <= 0 || !sells.length) {
    return { avgSell: null, avgSellVolume: 0 };
  }
  const { floor, cap } = priceBand(anchor);
  let vol = 0;
  let notional = 0;
  for (const o of sells) {
    if (!Number.isFinite(o.price) || o.price <= 0 || o.volume <= 0) continue;
    if (o.price < floor || o.price > cap) continue;
    vol += o.volume;
    notional += o.price * o.volume;
  }
  if (vol > 0) return { avgSell: notional / vol, avgSellVolume: vol };
  return { avgSell: anchor, avgSellVolume: 0 };
}

function robustBestSell(sells: OrderSlice[], anchor: number | null, avgSell: number | null): number | null {
  const ref = avgSell ?? anchor;
  if (ref == null || ref <= 0) return anchor;
  const { floor, cap } = priceBand(ref);
  let best: number | null = null;
  for (const o of sells) {
    if (o.price < floor || o.price > cap) continue;
    best = best == null ? o.price : Math.min(best, o.price);
  }
  return best;
}

function robustBestBuy(
  buys: OrderSlice[],
  anchor: number | null,
  avgSell: number | null,
  sellRef: number | null,
): number | null {
  const ref = avgSell ?? sellRef ?? anchor;
  if (ref == null || ref <= 0) return anchor;
  const { floor, cap } = priceBand(ref);
  let best: number | null = null;
  for (const o of buys) {
    if (o.price < floor || o.price > cap) continue;
    best = best == null ? o.price : Math.max(best, o.price);
  }
  return best;
}

function buildTradeItemPayload(
  typeId: number,
  settings: TradeSettings,
  allOrders: AggregatedOrder[],
  source: "cache" | "live",
): TradeItemPayload {
  const typeNameResolved = typeName(typeId);
  const regionIds = resolvedTradeRegionIds(settings);
  const db = getDb();
  const secStmt = db.prepare("SELECT security FROM esi_systems WHERE system_id = ?");
  const filtered = allOrders.filter((order) => {
    if (!locationAllowed(order.location_id, settings)) return false;
    if (!systemPassesSecurity(order.system_id, settings)) return false;
    return true;
  });

  const byLocation = new Map<string, LocQuoteScratch>();

  for (const order of filtered) {
    const key = `${order.regionId}:${order.location_id}`;
    const secRow = secStmt.get(order.system_id) as { security: number } | undefined;
    const existing =
      byLocation.get(key) ??
      {
        locationId: order.location_id,
        locationName: locationName(order.location_id),
        regionId: order.regionId,
        regionName: regionName(order.regionId),
        systemId: order.system_id,
        security: secRow?.security ?? null,
        bestSell: null,
        avgSell: null,
        avgSellVolume: 0,
        sellVolume: 0,
        sellOrders: [],
        buyOrders: [],
        bestBuy: null,
        buyVolume: 0,
      };
    if (order.is_buy_order) {
      existing.buyVolume += order.volume_remain;
      existing.buyOrders.push({ price: order.price, volume: order.volume_remain });
    } else {
      existing.sellVolume += order.volume_remain;
      existing.sellOrders.push({ price: order.price, volume: order.volume_remain });
    }
    byLocation.set(key, existing);
  }

  const locScratch = [...byLocation.values()];
  for (const loc of locScratch) {
    const sellAnchor = referenceSellAnchor(loc.sellOrders);
    const buyAnchor = referenceBuyAnchor(loc.buyOrders);
    const bookAnchor = sellAnchor ?? buyAnchor;
    const { avgSell, avgSellVolume } = avgSellFromOrders(bookAnchor, loc.sellOrders);
    loc.avgSell = avgSell;
    loc.avgSellVolume = avgSellVolume;
    loc.bestSell = robustBestSell(loc.sellOrders, sellAnchor, avgSell);
    loc.bestBuy = robustBestBuy(loc.buyOrders, buyAnchor, avgSell, loc.bestSell ?? sellAnchor);
  }

  const consensus = consensusSellAnchor(locScratch);
  if (consensus != null) {
    for (const loc of locScratch) resanitizeHubSells(loc, consensus);
  }

  const locations = [...byLocation.values()]
    .map((row) => {
      const { sellOrders: _s, buyOrders: _b, ...loc } = row;
      return loc;
    })
    .sort(
      (a, b) => a.regionName.localeCompare(b.regionName) || a.locationName.localeCompare(b.locationName),
    );
  const asks = locations.map((l) => l.bestSell).filter((n): n is number => n != null && n > 0);
  const bids = locations.map((l) => l.bestBuy).filter((n): n is number => n != null && n > 0);

  return {
    typeId,
    typeName: typeNameResolved,
    cheapestAsk: asks.length ? Math.min(...asks) : null,
    highestBid: bids.length ? Math.max(...bids) : null,
    regionsQueried: regionIds,
    locations,
    source,
  };
}

function loadTradeItemFromCache(typeId: number, settings: TradeSettings): TradeItemPayload | null {
  if (!tradeSyncCoversRegions(settings)) return null;
  const regionIds = resolvedTradeRegionIds(settings);
  if (!regionIds.length) return null;
  const placeholders = regionIds.map(() => "?").join(",");
  const rows = getDb()
    .prepare(
      `SELECT region_id, location_id, system_id, is_buy_order, price, volume_remain
       FROM trade_market_orders
       WHERE user_id = ? AND type_id = ? AND region_id IN (${placeholders})`,
    )
    .all(currentUserId(), typeId, ...regionIds) as OrderRow[];

  if (!rows.length) {
    const any = getDb()
      .prepare("SELECT 1 FROM trade_market_sync WHERE user_id = ?")
      .get(currentUserId());
    if (!any) return null;
  }

  const orders: AggregatedOrder[] = rows.map((r) => ({
    regionId: r.region_id,
    location_id: r.location_id,
    system_id: r.system_id,
    is_buy_order: Boolean(r.is_buy_order),
    price: r.price,
    volume_remain: r.volume_remain,
  }));

  void cachePlaceIds(orders.map((o) => String(o.location_id)));
  return buildTradeItemPayload(typeId, settings, orders, "cache");
}

async function loadTradeItemLive(typeId: number, settings: TradeSettings): Promise<TradeItemPayload> {
  const regionIds = resolvedTradeRegionIds(settings);
  const ordersByRegion = await mapPool(regionIds, 3, async (regionId) => {
    try {
      const orders = await fetchMarketOrdersForType(regionId, typeId);
      return { regionId, orders };
    } catch {
      return { regionId, orders: [] as EsiMarketOrder[] };
    }
  });

  const allOrders: AggregatedOrder[] = ordersByRegion.flatMap((r) =>
    r.orders.map((o) => ({
      regionId: r.regionId,
      location_id: o.location_id,
      system_id: o.system_id,
      is_buy_order: o.is_buy_order,
      price: o.price,
      volume_remain: o.volume_remain,
    })),
  );
  await warmSystemSecurities(allOrders.map((o) => o.system_id));
  await cachePlaceIds(allOrders.map((o) => String(o.location_id)));
  return buildTradeItemPayload(typeId, settings, allOrders, "live");
}

export async function loadTradeItem(typeId: number, settings: TradeSettings): Promise<TradeItemPayload> {
  const cached = loadTradeItemFromCache(typeId, settings);
  if (cached) return cached;
  return loadTradeItemLive(typeId, settings);
}