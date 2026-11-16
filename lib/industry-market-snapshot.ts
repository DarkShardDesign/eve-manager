import type { IndustryRankMarketCache, HubQuote, SellHubQuote } from "./industry-rank-cache";
import type { ProductLiquidity } from "./trade-market-history";
import { loadEverefBlueprintCached } from "./industry-blueprint-everef-cache";
import type { EverefBlueprint } from "./everef-blueprint";
import { getDb } from "./store";
import { currentUserId } from "./user-context";

function tradeSyncAt(): string | null {
  const row = getDb()
    .prepare("SELECT last_sync_at AS at FROM trade_market_sync WHERE user_id = ?")
    .get(currentUserId()) as { at: string } | undefined;
  return row?.at ?? null;
}

function mapFromEntries<K extends number, V>(entries: [K, V][]): Map<K, V> {
  return new Map(entries);
}

export function loadIndustryMarketSnapshot(
  buyHubStationId: number | null,
  sellHubStationId: number | null,
): IndustryRankMarketCache | null {
  const syncAt = tradeSyncAt();
  if (!syncAt) return null;

  const row = getDb()
    .prepare(
      `SELECT trade_sync_at AS tradeSyncAt, buy_quotes_json AS buyJson, sell_quotes_json AS sellJson,
              liquidity_json AS liqJson, blueprint_ids_json AS bpIds
       FROM industry_market_snapshot
       WHERE user_id = ? AND buy_hub_station_id IS ? AND sell_hub_station_id IS ?`,
    )
    .get(currentUserId(), buyHubStationId, sellHubStationId) as
    | {
        tradeSyncAt: string;
        buyJson: string;
        sellJson: string;
        liqJson: string;
        bpIds: string;
      }
    | undefined;

  if (!row || row.tradeSyncAt !== syncAt) return null;

  let buyAtHub: Map<number, HubQuote>;
  let sellAtHub: Map<number, SellHubQuote>;
  let liquidity: Map<number, ProductLiquidity>;
  let blueprintIds: number[] = [];
  try {
    buyAtHub = mapFromEntries(JSON.parse(row.buyJson) as [number, HubQuote][]);
    sellAtHub = mapFromEntries(JSON.parse(row.sellJson) as [number, SellHubQuote][]);
    liquidity = mapFromEntries(JSON.parse(row.liqJson) as [number, ProductLiquidity][]);
    blueprintIds = JSON.parse(row.bpIds) as number[];
  } catch {
    return null;
  }

  const blueprints = new Map<number, EverefBlueprint>();
  for (const id of blueprintIds) {
    const bp = loadEverefBlueprintCached(id);
    if (bp) blueprints.set(id, bp);
  }

  return { blueprints, buyAtHub, sellAtHub, liquidity };
}

export function saveIndustryMarketSnapshot(
  cache: IndustryRankMarketCache,
  buyHubStationId: number | null,
  sellHubStationId: number | null,
): void {
  const syncAt = tradeSyncAt();
  if (!syncAt) return;

  const buyQuotesJson = JSON.stringify([...cache.buyAtHub.entries()]);
  const sellQuotesJson = JSON.stringify([...cache.sellAtHub.entries()]);
  const liquidityJson = JSON.stringify([...cache.liquidity.entries()]);
  const blueprintIdsJson = JSON.stringify([...cache.blueprints.keys()]);

  getDb()
    .prepare(
      `INSERT INTO industry_market_snapshot (
         user_id, buy_hub_station_id, sell_hub_station_id, trade_sync_at, built_at,
         buy_quotes_json, sell_quotes_json, liquidity_json, blueprint_ids_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, buy_hub_station_id, sell_hub_station_id) DO UPDATE SET
         trade_sync_at = excluded.trade_sync_at,
         built_at = excluded.built_at,
         buy_quotes_json = excluded.buy_quotes_json,
         sell_quotes_json = excluded.sell_quotes_json,
         liquidity_json = excluded.liquidity_json,
         blueprint_ids_json = excluded.blueprint_ids_json`,
    )
    .run(
      currentUserId(),
      buyHubStationId,
      sellHubStationId,
      syncAt,
      new Date().toISOString(),
      buyQuotesJson,
      sellQuotesJson,
      liquidityJson,
      blueprintIdsJson,
    );
}

export function marketSnapshotFresh(
  buyHubStationId: number | null,
  sellHubStationId: number | null,
): boolean {
  return loadIndustryMarketSnapshot(buyHubStationId, sellHubStationId) != null;
}

export function marketSnapshotBuiltAt(
  buyHubStationId: number | null,
  sellHubStationId: number | null,
): string | null {
  const row = getDb()
    .prepare(
      `SELECT built_at AS builtAt FROM industry_market_snapshot
       WHERE user_id = ? AND buy_hub_station_id IS ? AND sell_hub_station_id IS ?`,
    )
    .get(currentUserId(), buyHubStationId, sellHubStationId) as { builtAt: string } | undefined;
  return row?.builtAt ?? null;
}