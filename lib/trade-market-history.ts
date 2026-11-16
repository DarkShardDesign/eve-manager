import { scheduleYield } from "./async-yield";
import { esiFetch } from "./esi";
import { getDb } from "./store";
import { TRADE_AVG_SELL_OUTLIER_CAP, TRADE_HUBS } from "./trade-shared";
import { loadTradeItem } from "./trade-market";

export type EsiMarketHistoryDay = {
  average: number;
  date: string;
  highest: number;
  lowest: number;
  order_count: number;
  volume: number;
};

const HISTORY_STALE_MS = 12 * 60 * 60 * 1000;
const DEFAULT_HISTORY_DAYS = 30;
/** Min units traded in region over the window before history-based sell price is used for margins. */
export const MIN_HISTORY_VOLUME_FOR_PRICING = 10;

type HistoryDayRow = { volume: number; average: number };

function median(values: number[]): number | null {
  const v = values.filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  if (!v.length) return null;
  const mid = Math.floor(v.length / 2);
  return v.length % 2 === 1 ? v[mid]! : (v[mid - 1]! + v[mid]!) / 2;
}

function loadHistoryDayRows(regionId: number, typeId: number, lastDays = DEFAULT_HISTORY_DAYS): HistoryDayRow[] {
  const db = getDb();
  return db
    .prepare(
      `SELECT volume, average FROM trade_market_history
       WHERE region_id = ? AND type_id = ?
       ORDER BY day DESC
       LIMIT ?`,
    )
    .all(regionId, typeId, lastDays) as HistoryDayRow[];
}

/**
 * Volume-weighted mean from ESI regional history (completed trades, not listings).
 * Days whose average is far from the recent median are dropped — similar to EVE’s price history outlier handling.
 */
export function volumeWeightedHistoryAverage(
  regionId: number,
  typeId: number,
  lastDays = DEFAULT_HISTORY_DAYS,
): number | null {
  const rows = loadHistoryDayRows(regionId, typeId, lastDays).filter((r) => r.volume > 0 && r.average > 0);
  if (!rows.length) return null;
  const med = median(rows.map((r) => r.average));
  if (med == null || med <= 0) return null;
  const floor = med / TRADE_AVG_SELL_OUTLIER_CAP;
  const cap = med * TRADE_AVG_SELL_OUTLIER_CAP;
  let vol = 0;
  let notional = 0;
  for (const r of rows) {
    if (r.average < floor || r.average > cap) continue;
    vol += r.volume;
    notional += r.average * r.volume;
  }
  if (vol > 0) return notional / vol;
  return med;
}

export function regionIdForSellHub(sellHubStationId: number | null | undefined): number | null {
  if (!sellHubStationId) return null;
  return TRADE_HUBS.find((h) => h.stationId === sellHubStationId)?.regionId ?? null;
}

export async function ensureMarketHistory(regionId: number, typeId: number): Promise<void> {
  if (!Number.isFinite(regionId) || regionId <= 0 || !Number.isFinite(typeId) || typeId <= 0) return;
  const db = getDb();
  const row = db
    .prepare("SELECT fetched_at AS fetchedAt FROM trade_market_history_fetched WHERE region_id = ? AND type_id = ?")
    .get(regionId, typeId) as { fetchedAt: string } | undefined;
  if (row?.fetchedAt) {
    const age = Date.now() - Date.parse(row.fetchedAt);
    if (Number.isFinite(age) && age >= 0 && age < HISTORY_STALE_MS) return;
  }
  const res = await esiFetch(`/markets/${regionId}/history/`, { type_id: typeId });
  if (!res.ok) return;
  const days = (await res.json()) as EsiMarketHistoryDay[];
  if (!Array.isArray(days)) return;
  await scheduleYield();
  const ins = db.prepare(
    `INSERT INTO trade_market_history (region_id, type_id, day, volume, order_count, average)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(region_id, type_id, day) DO UPDATE SET
       volume = excluded.volume,
       order_count = excluded.order_count,
       average = excluded.average`,
  );
  db.exec("BEGIN");
  try {
    for (const d of days) {
      if (!d?.date) continue;
      ins.run(regionId, typeId, d.date, Math.max(0, Math.round(d.volume ?? 0)), Math.max(0, d.order_count ?? 0), d.average ?? 0);
    }
    db.prepare(
      `INSERT INTO trade_market_history_fetched (region_id, type_id, fetched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(region_id, type_id) DO UPDATE SET fetched_at = excluded.fetched_at`,
    ).run(regionId, typeId, new Date().toISOString());
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
  }
}

export function sumHistoryVolume(regionId: number, typeId: number, lastDays = DEFAULT_HISTORY_DAYS): number {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT volume FROM trade_market_history
       WHERE region_id = ? AND type_id = ?
       ORDER BY day DESC
       LIMIT ?`,
    )
    .all(regionId, typeId, lastDays) as { volume: number }[];
  return rows.reduce((s, r) => s + (Number.isFinite(r.volume) ? r.volume : 0), 0);
}

async function listedSellVolumeAtHub(
  productTypeId: number,
  sellHubStationId: number | null,
): Promise<number> {
  const item = await loadTradeItem(productTypeId, { includeHighSec: true, includeLowSec: false, includeNullSec: false, regionIds: [], hubStationIds: TRADE_HUBS.map((h) => h.stationId), includeAllRegionSystems: false });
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

export type ProductLiquidity = {
  regionId: number | null;
  listedSellVolume: number;
  soldVolume30d: number;
  /** Listed volume ÷ (30d sold / 30). Null if no recent sales in history. */
  daysOfStock: number | null;
};

export async function productLiquidityAtSellHub(
  productTypeId: number,
  sellHubStationId: number | null,
): Promise<ProductLiquidity> {
  const regionId = regionIdForSellHub(sellHubStationId);
  const listedSellVolume = await listedSellVolumeAtHub(productTypeId, sellHubStationId);
  if (!regionId) {
    return { regionId: null, listedSellVolume, soldVolume30d: 0, daysOfStock: null };
  }
  await ensureMarketHistory(regionId, productTypeId);
  const soldVolume30d = sumHistoryVolume(regionId, productTypeId, DEFAULT_HISTORY_DAYS);
  const dailySold = soldVolume30d / DEFAULT_HISTORY_DAYS;
  const daysOfStock = dailySold > 0 ? listedSellVolume / dailySold : null;
  return { regionId, listedSellVolume, soldVolume30d, daysOfStock };
}