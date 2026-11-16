import { scheduleYield } from "./async-yield";
import { blueprintProductTypeId, ensureBlueprintProducts } from "./blueprint-products";
import { loadIndustryBlueprints } from "./industry-blueprints";
import {
  buildIndustryRankMarketCache,
  extendMarketCache,
  type IndustryRankMarketCache,
} from "./industry-rank-cache";
import {
  loadIndustryMarketSnapshot,
  marketSnapshotFresh,
  saveIndustryMarketSnapshot,
} from "./industry-market-snapshot";
import { analyzeIndustrySpeculation } from "./industry-speculation";
import { scoreIndustrySuggestion } from "./industry-suggestion-score";
import { ensureMarketAdjustedPrices } from "./market-adjusted-prices";
import type { IndustryBlueprintRow, IndustrySuggestionRow } from "./industry-shared";

export type IndustrySuggestionsOptions = {
  characterId: number;
  buyHubStationId: number | null;
  sellHubStationId: number | null;
  installStationId: number | null;
  includeBpc: boolean;
  /** Minimum units sold in the sell region over the last ~30 days (ESI market history). */
  minSoldVolume30d: number;
  limit: number;
  /** Max ISK for materials+broker+install for the suggested batch; rows that do not fit are omitted. */
  maxSpendIsk: number | null;
};

export type IndustrySuggestionsProgress = {
  phase: "prepare" | "rank";
  done: number;
  total: number;
  label?: string;
};

async function mapPoolWithProgress<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
  onDone?: (item: T) => void,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) return;
      const item = items[idx]!;
      out[idx] = await fn(item);
      onDone?.(item);
    }
  });
  await Promise.all(workers);
  return out;
}

type Candidate = {
  blueprintTypeId: number;
  blueprintName: string;
  categoryLabel: string;
  kind: "BPO" | "BPC";
  me: number;
  te: number;
  copyCount: number;
  runsRemaining: number | null;
};

const MAX_SCAN = 100;

function pickCandidates(rows: IndustryBlueprintRow[], includeBpc: boolean): Candidate[] {
  const byType = new Map<number, IndustryBlueprintRow[]>();
  for (const row of rows) {
    if (row.kind === "BPC" && !includeBpc) continue;
    const list = byType.get(row.typeId) ?? [];
    list.push(row);
    byType.set(row.typeId, list);
  }
  const out: Candidate[] = [];
  for (const [, copies] of byType) {
    const sorted = [...copies].sort(
      (a, b) =>
        b.materialEfficiency - a.materialEfficiency ||
        b.timeEfficiency - a.timeEfficiency ||
        (a.kind === "BPO" ? 1 : 0) - (b.kind === "BPO" ? 1 : 0),
    );
    const best = sorted[0]!;
    const bpos = copies.filter((c) => c.kind === "BPO");
    const bpcs = copies.filter((c) => c.kind === "BPC");
    const kind: "BPO" | "BPC" = bpos.length ? "BPO" : "BPC";
    const me = Math.max(...copies.map((c) => c.materialEfficiency));
    const te = Math.max(...copies.map((c) => c.timeEfficiency));
    let runsRemaining: number | null = null;
    if (bpcs.length && !bpos.length) {
      runsRemaining = bpcs.reduce((s, c) => s + (c.runs > 0 ? c.runs : 0), 0);
    } else if (bpcs.length && kind === "BPC") {
      runsRemaining = bpcs.reduce((s, c) => s + (c.runs > 0 ? c.runs : 0), 0);
    }
    out.push({
      blueprintTypeId: best.typeId,
      blueprintName: best.typeName,
      categoryLabel: best.categoryLabel,
      kind,
      me,
      te,
      copyCount: copies.length,
      runsRemaining,
    });
  }
  out.sort((a, b) => a.categoryLabel.localeCompare(b.categoryLabel) || a.blueprintName.localeCompare(b.blueprintName));
  return out.slice(0, MAX_SCAN);
}

function pickCandidatesForCharacter(
  options: IndustrySuggestionsOptions,
): { candidates: Candidate[]; withProduct: Candidate[] } {
  const inv = loadIndustryBlueprints(options.characterId);
  const candidates = pickCandidates(inv.rows, options.includeBpc);
  const withProduct = candidates.filter((c) => {
    const pid = blueprintProductTypeId(c.blueprintTypeId);
    return pid != null && pid > 0;
  });
  return { candidates, withProduct };
}

async function scoreCandidatesWithMarketCache(
  options: IndustrySuggestionsOptions,
  withProduct: Candidate[],
  marketCache: IndustryRankMarketCache,
  onProgress?: (progress: IndustrySuggestionsProgress) => void,
): Promise<{ rows: IndustrySuggestionRow[]; scanned: number; skipped: number }> {
  const buyHub = options.buyHubStationId && options.buyHubStationId > 0 ? options.buyHubStationId : null;
  const sellHub = options.sellHubStationId && options.sellHubStationId > 0 ? options.sellHubStationId : null;
  const installHub = options.installStationId && options.installStationId > 0 ? options.installStationId : null;
  const minSold = Math.max(0, options.minSoldVolume30d);
  const maxSpend =
    options.maxSpendIsk != null && Number.isFinite(options.maxSpendIsk) && options.maxSpendIsk > 0
      ? options.maxSpendIsk
      : null;

  const rankTotal = withProduct.length;
  onProgress?.({
    phase: "rank",
    done: 0,
    total: rankTotal,
    label: `Applying ${options.characterId} skills to cached prices`,
  });
  let rankDone = 0;
  const analyzed = await mapPoolWithProgress(withProduct, 8, async (c) => {
    await scheduleYield();
    if (!marketCache.blueprints.has(c.blueprintTypeId)) {
      return { row: null as IndustrySuggestionRow | null, reason: "no_market" };
    }
    try {
      const result = await analyzeIndustrySpeculation({
        blueprintTypeId: c.blueprintTypeId,
        materialEfficiency: c.me,
        timeEfficiency: c.te,
        currentMe: c.me,
        currentTe: c.te,
        mode: c.kind === "BPC" ? "bpc" : "bpo",
        bpcRuns: c.kind === "BPC" ? Math.max(1, c.runsRemaining ?? 1) : undefined,
        characterId: options.characterId,
        buyHubStationId: buyHub,
        sellHubStationId: sellHub,
        installStationId: installHub,
        marketCache,
      });
      const liquidity = marketCache.liquidity.get(result.productTypeId) ?? {
        regionId: null,
        listedSellVolume: 0,
        soldVolume30d: 0,
        daysOfStock: null,
      };
      const profitPerRun =
        result.profitListAvg ?? result.profitList ?? result.profitInstant ?? null;
      if (!result.buildCostComplete || profitPerRun == null) {
        return { row: null as IndustrySuggestionRow | null, reason: "incomplete" };
      }
      if (liquidity.soldVolume30d < minSold) {
        return { row: null, reason: "volume" };
      }
      const installPart =
        result.installationCostComplete && Number.isFinite(result.installationCostPerRun)
          ? result.installationCostPerRun
          : 0;
      const costPerRun = (result.buildCost ?? 0) + installPart;
      if (maxSpend != null) {
        if (!result.buildCostComplete || (options.installStationId && !result.installationCostComplete)) {
          return { row: null, reason: "budget" };
        }
        if (costPerRun <= 0 || costPerRun > maxSpend) {
          return { row: null, reason: "budget" };
        }
      }

      const scored = scoreIndustrySuggestion({
        profitPerRun,
        outputQty: result.outputQty,
        soldVolume30d: liquidity.soldVolume30d,
        sellVolumeListed: liquidity.listedSellVolume,
        daysOfStock: liquidity.daysOfStock,
        runsRemaining: c.runsRemaining,
      });

      let suggestedRuns = scored.suggestedRuns;
      let suggestedOutputUnits = scored.suggestedOutputUnits;
      if (maxSpend != null && costPerRun > 0) {
        const capRuns = Math.floor(maxSpend / costPerRun);
        if (capRuns < 1) return { row: null, reason: "budget" };
        if (suggestedRuns > capRuns) {
          suggestedRuns = capRuns;
          suggestedOutputUnits = suggestedRuns * Math.max(1, result.outputQty);
        }
      }

      const row: IndustrySuggestionRow = {
        rank: 0,
        blueprintTypeId: c.blueprintTypeId,
        blueprintName: c.blueprintName,
        productTypeId: result.productTypeId,
        productName: result.productName,
        categoryLabel: c.categoryLabel,
        kind: c.kind,
        me: c.me,
        te: c.te,
        copyCount: c.copyCount,
        runsRemaining: c.runsRemaining,
        buildCost: result.buildCostComplete ? result.buildCost : null,
        installationCostPerRun: installPart,
        costPerRun,
        profitPerRun,
        profitInstant: result.profitInstant,
        profitListAvg: result.profitListAvg,
        profitBasis: result.profitBasis,
        marginSellUnitPrice: result.marginSellUnitPrice,
        outputQty: result.outputQty,
        sellVolumeListed: liquidity.listedSellVolume,
        soldVolume30d: liquidity.soldVolume30d,
        daysOfStock: liquidity.daysOfStock,
        sellHistoryRegionId: liquidity.regionId,
        jobSeconds: result.manufacturingSecondsPerRun,
        missingPrices: result.missingMaterialPrices,
        rankScore: scored.rankScore,
        suggestedRuns,
        suggestedOutputUnits,
        suggestedSpendIsk: costPerRun * suggestedRuns,
        dailySold: scored.dailySold,
      };
      return { row, reason: null };
    } catch {
      return { row: null, reason: "error" };
    }
  }, () => {
    rankDone += 1;
    onProgress?.({
      phase: "rank",
      done: rankDone,
      total: rankTotal,
      label: `Scoring ${rankDone}/${rankTotal} (local skills + fees)`,
    });
  });

  const rows = analyzed
    .map((a) => a.row)
    .filter((r): r is IndustrySuggestionRow => r != null)
    .sort((a, b) => (b.rankScore ?? -Infinity) - (a.rankScore ?? -Infinity))
    .slice(0, Math.min(200, Math.max(1, options.limit)))
    .map((row, i) => ({ ...row, rank: i + 1 }));

  const skipped = analyzed.filter((a) => !a.row).length;
  return { rows, scanned: withProduct.length, skipped };
}

/**
 * Re-score for a character using the app-wide market snapshot only (no EVE HTTP).
 * Returns null if no snapshot exists for the current hub pair + trade sync.
 */
export async function rescoreIndustrySuggestionsFromSnapshot(
  options: IndustrySuggestionsOptions,
  onProgress?: (progress: IndustrySuggestionsProgress) => void,
): Promise<{ rows: IndustrySuggestionRow[]; scanned: number; skipped: number } | null> {
  const buyHub = options.buyHubStationId && options.buyHubStationId > 0 ? options.buyHubStationId : null;
  const sellHub = options.sellHubStationId && options.sellHubStationId > 0 ? options.sellHubStationId : null;

  await ensureMarketAdjustedPrices();
  const marketCache = loadIndustryMarketSnapshot(buyHub, sellHub);
  if (!marketCache) return null;

  const { withProduct } = pickCandidatesForCharacter(options);
  onProgress?.({
    phase: "rank",
    done: 0,
    total: Math.max(1, withProduct.length),
    label: "Using app-wide market data — applying character skills",
  });
  return scoreCandidatesWithMarketCache(options, withProduct, marketCache, onProgress);
}

export async function buildIndustrySuggestions(
  options: IndustrySuggestionsOptions,
  onProgress?: (progress: IndustrySuggestionsProgress) => void,
): Promise<{ rows: IndustrySuggestionRow[]; scanned: number; skipped: number }> {
  onProgress?.({ phase: "prepare", done: 0, total: 1, label: "Loading owned blueprints" });
  const { withProduct } = pickCandidatesForCharacter(options);
  const typeIds = withProduct.map((c) => c.blueprintTypeId);

  onProgress?.({ phase: "prepare", done: 0, total: 1, label: "Resolving blueprint products" });
  await ensureBlueprintProducts(typeIds);
  onProgress?.({ phase: "prepare", done: 1, total: 2, label: "Blueprint products ready" });
  await ensureMarketAdjustedPrices();
  onProgress?.({ phase: "prepare", done: 2, total: 2, label: "Industry adjusted prices ready" });

  const buyHub = options.buyHubStationId && options.buyHubStationId > 0 ? options.buyHubStationId : null;
  const sellHub = options.sellHubStationId && options.sellHubStationId > 0 ? options.sellHubStationId : null;

  let marketCache = loadIndustryMarketSnapshot(buyHub, sellHub);
  if (marketCache) {
    onProgress?.({
      phase: "prepare",
      done: 1,
      total: 1,
      label: "App-wide market snapshot loaded (shared across characters)",
    });
    marketCache = await extendMarketCache(
      marketCache,
      withProduct.map((c) => ({ blueprintTypeId: c.blueprintTypeId })),
      buyHub,
      sellHub,
      onProgress,
    );
  } else {
    onProgress?.({
      phase: "prepare",
      done: 0,
      total: 1,
      label: "Building app-wide market snapshot (EVE + local cache)",
    });
    marketCache = await buildIndustryRankMarketCache(
      withProduct.map((c) => ({ blueprintTypeId: c.blueprintTypeId })),
      buyHub,
      sellHub,
      onProgress,
    );
  }
  saveIndustryMarketSnapshot(marketCache, buyHub, sellHub);

  return scoreCandidatesWithMarketCache(options, withProduct, marketCache, onProgress);
}

export { marketSnapshotFresh };