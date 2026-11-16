import { fetchMarketOrdersForRegion, type EsiMarketOrder } from "./esi";
import { getDb } from "./store";
import { currentUserId } from "./user-context";
import { regionName } from "./trade-regions";
import { syncMatchesFilters, tradeSyncHubStationsOnly, type TradeSettings } from "./trade-shared";
import { resolvedTradeRegionIds } from "./trade-settings";
import { warmSystemSecurities } from "./trade-security";
import { ensureTradeOrderTypeNames } from "./type-names";
import type { TradeMarketSyncMeta } from "./trade-shared";

export type TradeSyncResult = {
  ordersCount: number;
  regionIds: number[];
  hubOnly: boolean;
  lastSyncAt: string;
};


export function loadTradeSyncMeta(): TradeMarketSyncMeta | null {
  const row = getDb()
    .prepare(
      `SELECT last_sync_at AS lastSyncAt, region_ids_json AS regionIdsJson,
              orders_count AS ordersCount, hub_only AS hubOnly
       FROM trade_market_sync WHERE user_id = ?`,
    )
    .get(currentUserId()) as
    | { lastSyncAt: string; regionIdsJson: string; ordersCount: number; hubOnly: number }
    | undefined;
  if (!row) return null;
  try {
    const regionIds = JSON.parse(row.regionIdsJson) as number[];
    return {
      lastSyncAt: row.lastSyncAt,
      regionIds: Array.isArray(regionIds) ? regionIds : [],
      ordersCount: row.ordersCount,
      hubOnly: Boolean(row.hubOnly),
    };
  } catch {
    return null;
  }
}

export function tradeSyncCoversRegions(settings: TradeSettings): boolean {
  return syncMatchesFilters(settings, loadTradeSyncMeta());
}

export async function syncTradeMarkets(settings: TradeSettings): Promise<TradeSyncResult> {
  const userId = currentUserId();
  const regionIds = resolvedTradeRegionIds(settings);
  const hubOnly = tradeSyncHubStationsOnly(settings);
  const hubSet = new Set(settings.hubStationIds);
  const db = getDb();

  db.prepare("DELETE FROM trade_market_orders WHERE user_id = ?").run(userId);

  const ins = db.prepare(
    `INSERT INTO trade_market_orders (
       user_id, order_id, region_id, type_id, system_id, location_id,
       is_buy_order, price, volume_remain, issued
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, order_id) DO UPDATE SET
       region_id = excluded.region_id,
       type_id = excluded.type_id,
       system_id = excluded.system_id,
       location_id = excluded.location_id,
       is_buy_order = excluded.is_buy_order,
       price = excluded.price,
       volume_remain = excluded.volume_remain,
       issued = excluded.issued`,
  );

  let ordersCount = 0;
  const systemIds: number[] = [];
  const seenOrderIds = new Set<number>();

  function insertOrders(orders: EsiMarketOrder[], regionId: number) {
    for (const order of orders) {
      if (!Number.isFinite(order.order_id) || seenOrderIds.has(order.order_id)) continue;
      if (hubOnly && !hubSet.has(order.location_id)) continue;
      seenOrderIds.add(order.order_id);
      ins.run(
        userId,
        order.order_id,
        regionId,
        order.type_id,
        order.system_id,
        order.location_id,
        order.is_buy_order ? 1 : 0,
        order.price,
        order.volume_remain,
        order.issued,
      );
      ordersCount++;
      systemIds.push(order.system_id);
    }
  }

  const uniqueRegionIds = [...new Set(regionIds)];
  for (const regionId of uniqueRegionIds) {
    const orders = await fetchMarketOrdersForRegion(regionId);
    db.exec("BEGIN");
    try {
      insertOrders(orders, regionId);
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }

  await warmSystemSecurities([...new Set(systemIds)]);
  await ensureTradeOrderTypeNames(userId);

  const lastSyncAt = new Date().toISOString();
  db.prepare(
    `INSERT INTO trade_market_sync (user_id, last_sync_at, region_ids_json, orders_count, hub_only)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       last_sync_at = excluded.last_sync_at,
       region_ids_json = excluded.region_ids_json,
       orders_count = excluded.orders_count,
       hub_only = excluded.hub_only`,
  ).run(userId, lastSyncAt, JSON.stringify(uniqueRegionIds), ordersCount, hubOnly ? 1 : 0);

  return { ordersCount, regionIds: uniqueRegionIds, hubOnly, lastSyncAt };
}

export function describeSyncedRegions(regionIds: number[]): string {
  return regionIds.map((id) => regionName(id)).join(", ");
}