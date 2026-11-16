import { getDb } from "./store";
import { currentUserId } from "./user-context";
import type { IndustrySuggestionsPayload } from "./industry-shared";
import {
  rescoreIndustrySuggestionsFromSnapshot,
  type IndustrySuggestionsOptions,
} from "./industry-suggestions";
import { loadCharacterIndustryTab } from "./industry-jobs";
import { loadCharacter } from "./eve-identity";
import { marketSnapshotBuiltAt, marketSnapshotFresh } from "./industry-market-snapshot";

export type SavedSuggestionsParams = {
  buyHubStationId: number | null;
  sellHubStationId: number | null;
  installStationId?: number | null;
  includeBpc: boolean;
  minSoldVolume30d: number;
  limit: number;
  maxSpendIsk?: number | null;
};

export type SavedSuggestionsMeta = SavedSuggestionsParams & {
  rankedAt: string;
  tradeSyncAt: string | null;
  marketBuiltAt: string | null;
  scanned: number;
  skipped: number;
  /** Margins were computed locally from snapshot + character skills. */
  scoredLocally: boolean;
};

export type SavedSuggestionsResponse = {
  meta: SavedSuggestionsMeta | null;
  payload: IndustrySuggestionsPayload | null;
  paramsMatch: boolean;
};

function tradeSyncAt(): string | null {
  const row = getDb()
    .prepare("SELECT last_sync_at AS at FROM trade_market_sync WHERE user_id = ?")
    .get(currentUserId()) as { at: string } | undefined;
  return row?.at ?? null;
}

function paramsMatch(saved: SavedSuggestionsParams, query: SavedSuggestionsParams): boolean {
  return (
    saved.buyHubStationId === query.buyHubStationId &&
    saved.sellHubStationId === query.sellHubStationId &&
    (saved.installStationId ?? saved.sellHubStationId) === (query.installStationId ?? query.sellHubStationId) &&
    saved.includeBpc === query.includeBpc &&
    saved.minSoldVolume30d === query.minSoldVolume30d &&
    saved.limit === query.limit &&
    (saved.maxSpendIsk ?? null) === (query.maxSpendIsk ?? null)
  );
}

export function saveIndustrySuggestionsMeta(
  options: IndustrySuggestionsOptions,
  scanned: number,
  skipped: number,
): void {
  const character = loadCharacter(options.characterId);
  if (!character) return;
  const userId = currentUserId();
  const syncAt = tradeSyncAt();
  const rankedAt = new Date().toISOString();

  getDb()
    .prepare(
      `INSERT INTO industry_suggestions_saved (
         user_id, character_id, buy_hub_station_id, sell_hub_station_id,
         include_bpc, min_sold_volume_30d, limit_rows, trade_sync_at, ranked_at,
         scanned, skipped, suggestions_json
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, character_id) DO UPDATE SET
         buy_hub_station_id = excluded.buy_hub_station_id,
         sell_hub_station_id = excluded.sell_hub_station_id,
         include_bpc = excluded.include_bpc,
         min_sold_volume_30d = excluded.min_sold_volume_30d,
         limit_rows = excluded.limit_rows,
         trade_sync_at = excluded.trade_sync_at,
         ranked_at = excluded.ranked_at,
         scanned = excluded.scanned,
         skipped = excluded.skipped,
         suggestions_json = excluded.suggestions_json`,
    )
    .run(
      userId,
      options.characterId,
      options.buyHubStationId,
      options.sellHubStationId,
      options.includeBpc ? 1 : 0,
      options.minSoldVolume30d,
      options.limit,
      syncAt,
      rankedAt,
      scanned,
      skipped,
      "[]",
    );
}

export async function loadIndustrySuggestionsSaved(
  characterId: number,
  query: SavedSuggestionsParams,
): Promise<SavedSuggestionsResponse> {
  const syncAt = tradeSyncAt();
  const options: IndustrySuggestionsOptions = {
    characterId,
    buyHubStationId: query.buyHubStationId,
    sellHubStationId: query.sellHubStationId,
    installStationId: query.installStationId ?? null,
    includeBpc: query.includeBpc,
    minSoldVolume30d: query.minSoldVolume30d,
    limit: query.limit,
    maxSpendIsk: query.maxSpendIsk ?? null,
  };

  const row = getDb()
    .prepare(
      `SELECT buy_hub_station_id AS buyHub, sell_hub_station_id AS sellHub,
              include_bpc AS includeBpc, min_sold_volume_30d AS minSold,
              limit_rows AS limitRows, ranked_at AS rankedAt, scanned, skipped
       FROM industry_suggestions_saved
       WHERE user_id = ? AND character_id = ?`,
    )
    .get(currentUserId(), characterId) as
    | {
        buyHub: number | null;
        sellHub: number | null;
        includeBpc: number;
        minSold: number;
        limitRows: number;
        rankedAt: string;
        scanned: number;
        skipped: number;
      }
    | undefined;

  const snapshotOk = marketSnapshotFresh(query.buyHubStationId, query.sellHubStationId);
  const scored = snapshotOk ? await rescoreIndustrySuggestionsFromSnapshot(options) : null;

  const character = loadCharacter(characterId);
  const jobs = loadCharacterIndustryTab(characterId);

  if (scored) {
    const meta: SavedSuggestionsMeta = {
      buyHubStationId: query.buyHubStationId,
      sellHubStationId: query.sellHubStationId,
      installStationId: query.installStationId,
      includeBpc: query.includeBpc,
      minSoldVolume30d: query.minSoldVolume30d,
      limit: query.limit,
      maxSpendIsk: query.maxSpendIsk ?? null,
      tradeSyncAt: syncAt,
      marketBuiltAt: marketSnapshotBuiltAt(query.buyHubStationId, query.sellHubStationId),
      rankedAt: row?.rankedAt ?? new Date().toISOString(),
      scanned: scored.scanned,
      skipped: scored.skipped,
      scoredLocally: true,
    };
    const payload: IndustrySuggestionsPayload = {
      characterId,
      characterName: character?.name ?? null,
      scanned: scored.scanned,
      skipped: scored.skipped,
      suggestions: scored.rows,
      jobs,
    };
    const savedParams: SavedSuggestionsParams = row
      ? {
          buyHubStationId: row.buyHub,
          sellHubStationId: row.sellHub,
          installStationId: query.installStationId,
          includeBpc: Boolean(row.includeBpc),
          minSoldVolume30d: row.minSold,
          limit: row.limitRows,
        }
      : query;
    return { meta, payload, paramsMatch: paramsMatch(savedParams, query) };
  }

  if (!row) return { meta: null, payload: null, paramsMatch: false };

  const meta: SavedSuggestionsMeta = {
    buyHubStationId: row.buyHub,
    sellHubStationId: row.sellHub,
    includeBpc: Boolean(row.includeBpc),
    minSoldVolume30d: row.minSold,
    limit: row.limitRows,
    tradeSyncAt: syncAt,
    marketBuiltAt: null,
    rankedAt: row.rankedAt,
    scanned: row.scanned,
    skipped: row.skipped,
    scoredLocally: false,
  };

  return {
    meta,
    payload: {
      characterId,
      characterName: character?.name ?? null,
      scanned: row.scanned,
      skipped: row.skipped,
      suggestions: [],
      jobs,
    },
    paramsMatch: paramsMatch(
      {
        buyHubStationId: row.buyHub,
        sellHubStationId: row.sellHub,
        includeBpc: Boolean(row.includeBpc),
        minSoldVolume30d: row.minSold,
        limit: row.limitRows,
      },
      query,
    ),
  };
}