import {
  fetchEverefBlueprint,
  manufacturingActivity,
  materialLines,
  productForBlueprint,
  type EverefActivity,
} from "./everef-blueprint";
import { manufacturingSlotCapacity, scienceSlotCapacity } from "./character-slots";
import { brokerFeeRate, feeProfileForActiveCharacter, feeProfileForCharacter, salesTaxRate } from "./trade-fees";
import { tradeHubLabel, tradeQuoteAtStation, volumeWeightedAverageSell } from "./trade-hub-quotes";
import {
  ensureMarketHistory,
  MIN_HISTORY_VOLUME_FOR_PRICING,
  regionIdForSellHub,
  sumHistoryVolume,
  volumeWeightedHistoryAverage,
} from "./trade-market-history";
import { npcInstallCostPerRun } from "./industry-install-cost";
import type { IndustryRankMarketCache } from "./industry-rank-cache";
import { loadTradeSettings, type TradeSettings } from "./trade-settings";
import { mapPool } from "./esi";
import { ensureBlueprintProducts, blueprintProductTypeId } from "./blueprint-products";
import { ensureTypeMeta } from "./type-meta";
import { typeName } from "./store";
import type { IndustrySpeculationMode, IndustrySpeculationResult } from "./industry-shared";

export function materialQtyWithMe(baseQty: number, me: number): number {
  const m = Math.min(10, Math.max(0, Math.round(me)));
  return Math.max(1, Math.ceil(baseQty * (1 - m / 100)));
}

export function manufacturingSecondsWithTe(baseSeconds: number, te: number): number {
  const t = Math.min(20, Math.max(0, Math.round(te)));
  return Math.max(1, Math.round(baseSeconds * (1 - t / 100)));
}

function activityMaterialCost(
  activity: EverefActivity,
  unitPrice: (typeId: number) => number | null,
): number | null {
  let sum = 0;
  for (const line of materialLines(activity)) {
    const price = unitPrice(line.type_id);
    if (price == null) return null;
    sum += line.quantity * price;
  }
  return sum;
}

function parsePriceOverrides(raw: Record<string, number> | undefined): Map<number, number> {
  const map = new Map<number, number>();
  if (!raw) return map;
  for (const [k, v] of Object.entries(raw)) {
    const typeId = Number(k);
    if (Number.isFinite(typeId) && typeId > 0 && Number.isFinite(v) && v >= 0) map.set(typeId, v);
  }
  return map;
}

async function productQuotes(
  productTypeId: number,
  settings: TradeSettings,
  sellHubStationId: number | null,
): Promise<{ ask: number | null; bid: number | null }> {
  return tradeQuoteAtStation(productTypeId, settings, sellHubStationId).then((q) => ({
    ask: q.ask,
    bid: q.bid,
  }));
}

export type SpeculationInput = {
  mode?: IndustrySpeculationMode;
  blueprintTypeId: number;
  materialEfficiency: number;
  timeEfficiency: number;
  currentMe: number;
  currentTe: number;
  bpcRuns?: number | null;
  bpoCostOverride?: number | null;
  researchCostOverride?: number | null;
  characterId?: number | null;
  buyHubStationId?: number | null;
  sellHubStationId?: number | null;
  /** NPC station for job installation fee (system cost index + facility/SCC tax). */
  installStationId?: number | null;
  materialPriceOverrides?: Record<string, number>;
  /** Preloaded from rank scan — no per-blueprint market or Everef fetches when set. */
  marketCache?: IndustryRankMarketCache;
};

export async function analyzeIndustrySpeculation(input: SpeculationInput): Promise<IndustrySpeculationResult> {
  const mode: IndustrySpeculationMode = input.mode === "bpc" ? "bpc" : "bpo";
  const settings = loadTradeSettings();
  const characterId = input.characterId ?? feeProfileForActiveCharacter().characterId;
  const profile =
    characterId != null && characterId > 0
      ? feeProfileForCharacter(characterId)
      : feeProfileForActiveCharacter();
  const buyHub = input.buyHubStationId && input.buyHubStationId > 0 ? input.buyHubStationId : null;
  const sellHub = input.sellHubStationId && input.sellHubStationId > 0 ? input.sellHubStationId : null;
  const installStation =
    input.installStationId != null && input.installStationId > 0 ? input.installStationId : null;
  const priceOverrides = parsePriceOverrides(input.materialPriceOverrides);

  const cache = input.marketCache;
  const blueprint =
    cache?.blueprints.get(input.blueprintTypeId) ?? (await fetchEverefBlueprint(input.blueprintTypeId));
  if (!blueprint) {
    throw new Error("Blueprint not found in industry data.");
  }

  const mfg = manufacturingActivity(blueprint);
  if (!mfg) throw new Error("No manufacturing or reaction activity on this blueprint.");

  if (!cache) await ensureBlueprintProducts([input.blueprintTypeId]);
  const cachedProductId = blueprintProductTypeId(input.blueprintTypeId);
  const product = productForBlueprint(blueprint, input.blueprintTypeId, cachedProductId);
  if (!product) throw new Error("Could not determine manufactured product.");
  const materialIds = materialLines(mfg).map((m) => m.type_id);
  const researchTypeIds = [
    ...materialLines(blueprint.activities?.research_material),
    ...materialLines(blueprint.activities?.research_time),
  ].map((m) => m.type_id);
  const allTypeIds = [...new Set([...materialIds, ...researchTypeIds, product.typeId, input.blueprintTypeId])];
  if (!cache) await ensureTypeMeta(allTypeIds);

  type QuoteRow = { typeId: number; ask: number | null; bid: number | null };
  let buyMap: Map<number, QuoteRow>;
  if (cache) {
    buyMap = new Map(
      allTypeIds.map((typeId) => {
        const q = cache.buyAtHub.get(typeId);
        return [typeId, { typeId, ask: q?.ask ?? null, bid: q?.bid ?? null }];
      }),
    );
  } else {
    const buyQuotes = await mapPool(allTypeIds, 4, async (typeId) => {
      const q = await tradeQuoteAtStation(typeId, settings, buyHub);
      return { typeId, ask: q.ask, bid: q.bid };
    });
    buyMap = new Map(buyQuotes.map((q) => [q.typeId, q]));
  }

  const productTypeId = product.typeId;
  const sellQ = cache?.sellAtHub.get(productTypeId);
  const productMarket =
    cache && sellQ
      ? { ask: sellQ.ask, bid: sellQ.bid }
      : await productQuotes(productTypeId, settings, sellHub);
  const productAskAvg =
    cache && sellQ ? sellQ.avgSell : await volumeWeightedAverageSell(productTypeId, settings, sellHub);
  const sellRegionId = regionIdForSellHub(sellHub);
  let productRegionHistoryAvg: number | null = null;
  let historyVolume30d = 0;
  if (sellRegionId) {
    await ensureMarketHistory(sellRegionId, productTypeId);
    historyVolume30d = sumHistoryVolume(sellRegionId, productTypeId);
    if (historyVolume30d >= MIN_HISTORY_VOLUME_FOR_PRICING) {
      productRegionHistoryAvg = volumeWeightedHistoryAverage(sellRegionId, productTypeId);
    }
  }
  const marginListUnit = productRegionHistoryAvg ?? productAskAvg;
  const bpoQuote =
    mode === "bpc"
      ? { ask: null as number | null, bid: null as number | null, locationName: "" }
      : cache
        ? {
            ask: cache.buyAtHub.get(input.blueprintTypeId)?.ask ?? null,
            bid: cache.buyAtHub.get(input.blueprintTypeId)?.bid ?? null,
            locationName: buyHub ? tradeHubLabel(buyHub) : "",
          }
        : await tradeQuoteAtStation(input.blueprintTypeId, settings, buyHub);

  const effectiveAsk = (typeId: number): number | null => {
    const ov = priceOverrides.get(typeId);
    if (ov != null) return ov;
    return buyMap.get(typeId)?.ask ?? null;
  };

  const me = Math.min(10, Math.max(0, Math.round(input.materialEfficiency)));
  const te = Math.min(20, Math.max(0, Math.round(input.timeEfficiency)));
  const currentMe =
    mode === "bpc" ? me : Math.min(10, Math.max(0, Math.round(input.currentMe)));
  const currentTe =
    mode === "bpc" ? te : Math.min(20, Math.max(0, Math.round(input.currentTe)));
  const bpcRuns =
    mode === "bpc"
      ? Math.max(1, Math.min(1_000_000, Math.round(input.bpcRuns ?? 1)))
      : null;

  const materials = materialLines(mfg).map((line) => {
    const qty = materialQtyWithMe(line.quantity, me);
    const marketUnitPrice = buyMap.get(line.type_id)?.ask ?? null;
    const overridden = priceOverrides.has(line.type_id);
    const unitPrice = effectiveAsk(line.type_id);
    return {
      typeId: line.type_id,
      name: typeName(line.type_id),
      baseQty: line.quantity,
      qty,
      marketUnitPrice,
      unitPrice,
      priceOverridden: overridden,
      lineCost: unitPrice != null ? qty * unitPrice : null,
    };
  });

  const broker = brokerFeeRate(profile.brokerRelationsLevel);
  const missingMaterialPrices = materials.some((m) => m.unitPrice == null);
  const buildCostComplete = !missingMaterialPrices && materials.length > 0;
  const rawBuildCost = materials.reduce((s, m) => s + (m.lineCost ?? 0), 0);
  const buildCost = buildCostComplete ? rawBuildCost * (1 + broker) : null;

  const installQuote = installStation ? await npcInstallCostPerRun(mfg, installStation) : null;
  const installationCostPerRun =
    installQuote?.complete && installQuote.installationCostPerRun != null ? installQuote.installationCostPerRun : 0;
  const installationCostComplete = installStation != null ? installQuote?.complete === true : false;

  const productBid = productMarket.bid;
  const productAsk = productMarket.ask;
  const productPriceKnown = productBid != null || productAsk != null;

  const tax = salesTaxRate(profile.accountingLevel);
  const instantRevenue = productBid != null ? productBid * product.quantity * (1 - tax) : null;
  const listRevenue = productAsk != null ? productAsk * product.quantity * (1 - tax - broker) : null;
  const listRevenueAvg =
    marginListUnit != null ? marginListUnit * product.quantity * (1 - tax - broker) : null;

  const totalRunCost =
    buildCost != null && installationCostComplete ? buildCost + installationCostPerRun : buildCost;
  const profitInstant =
    totalRunCost != null && instantRevenue != null ? instantRevenue - totalRunCost : null;
  const profitList = totalRunCost != null && listRevenue != null ? listRevenue - totalRunCost : null;
  const profitListAvg = totalRunCost != null && listRevenueAvg != null ? listRevenueAvg - totalRunCost : null;

  const bpoMarket = mode === "bpc" ? null : bpoQuote.ask;
  const bpoOverride =
    input.bpoCostOverride != null && Number.isFinite(input.bpoCostOverride) && input.bpoCostOverride >= 0
      ? input.bpoCostOverride
      : null;
  const bpoCostKnown = mode === "bpc" ? bpoOverride != null : bpoOverride != null || bpoMarket != null;
  const bpoCost = bpoOverride ?? bpoMarket ?? null;

  const meJobs = Math.max(0, me - currentMe);
  const teJobs = Math.max(0, te - currentTe);

  let researchCost: number | null = null;
  let researchCostKnown = false;
  let researchSeconds = 0;
  if (mode === "bpc") {
    researchCost = 0;
    researchCostKnown = true;
  } else if (input.researchCostOverride != null && Number.isFinite(input.researchCostOverride) && input.researchCostOverride >= 0) {
    researchCost = input.researchCostOverride;
    researchCostKnown = true;
  } else if (meJobs === 0 && teJobs === 0) {
    researchCost = 0;
    researchCostKnown = true;
  } else {
    const rm = blueprint.activities?.research_material;
    const rt = blueprint.activities?.research_time;
    let partial = 0;
    let known = true;
    if (meJobs > 0 && rm) {
      const perJob = activityMaterialCost(rm, (id) => effectiveAsk(id));
      if (perJob == null) known = false;
      else partial += meJobs * perJob;
      researchSeconds += meJobs * (rm.time ?? 0);
    }
    if (teJobs > 0 && rt) {
      const perJob = activityMaterialCost(rt, (id) => effectiveAsk(id));
      if (perJob == null) known = false;
      else partial += teJobs * perJob;
      researchSeconds += teJobs * (rt.time ?? 0);
    }
    if (meJobs > 0 && !rm) known = false;
    if (teJobs > 0 && !rt) known = false;
    researchCostKnown = known;
    researchCost = known ? partial * (1 + broker) : null;
  }

  const upfront =
    mode === "bpc"
      ? bpoCostKnown && bpoCost != null
        ? bpoCost
        : null
      : bpoCostKnown && researchCostKnown && bpoCost != null && researchCost != null
        ? bpoCost + researchCost
        : null;

  let profitForBreakEven: number | null = null;
  let profitBasis: IndustrySpeculationResult["profitBasis"] = "none";
  if (profitListAvg != null && productRegionHistoryAvg != null) {
    profitForBreakEven = profitListAvg;
    profitBasis = "history";
  } else if (profitListAvg != null) {
    profitForBreakEven = profitListAvg;
    profitBasis = "avgList";
  } else if (profitList != null) {
    profitForBreakEven = profitList;
    profitBasis = "list";
  } else if (profitInstant != null) {
    profitForBreakEven = profitInstant;
    profitBasis = "instant";
  }

  const breakEvenWarnings: string[] = [];
  if (!buildCostComplete) breakEvenWarnings.push("Set or load prices for all manufacturing materials.");
  if (!installStation) {
    breakEvenWarnings.push("Pick an NPC install station for job installation fees in margin.");
  } else if (!installationCostComplete) {
    breakEvenWarnings.push("Could not compute NPC job install cost — check install station or retry after ESI sync.");
  }
  if (!bpoCostKnown) {
    breakEvenWarnings.push(
      mode === "bpc"
        ? "Enter the BPC acquisition price."
        : "No BPO sell price in market cache — sync market, pick a hub, or enter acquisition ISK.",
    );
  }
  if (mode === "bpo" && !researchCostKnown) {
    breakEvenWarnings.push("Research cost incomplete — enter manual research ISK or fix datacore prices.");
  }
  if (!productPriceKnown) breakEvenWarnings.push("No product buy/sell price for selected sell hub / filters.");
  if (profitForBreakEven == null || profitForBreakEven <= 0) {
    breakEvenWarnings.push(
      mode === "bpc"
        ? "Profit per run is missing or not positive — cannot recover BPC cost."
        : "Profit per run is missing or not positive — cannot amortize BPO + research.",
    );
  }

  const breakEvenReady =
    breakEvenWarnings.length === 0 && upfront != null && profitForBreakEven != null && profitForBreakEven > 0;

  const runsNeeded =
    breakEvenReady && upfront != null && profitForBreakEven != null
      ? Math.ceil(upfront / profitForBreakEven)
      : null;
  const salesNeeded = runsNeeded != null ? runsNeeded * product.quantity : null;

  const mfgSecondsPerRun = manufacturingSecondsWithTe(mfg.time ?? 1, te);
  const mfgSlots = characterId ? Math.max(1, manufacturingSlotCapacity(characterId)) : 1;
  const sciSlots = characterId ? Math.max(1, scienceSlotCapacity(characterId)) : 1;

  const researchWallSeconds = researchSeconds > 0 ? Math.ceil(researchSeconds / sciSlots) : 0;
  const mfgWallSeconds =
    runsNeeded != null && runsNeeded > 0 ? Math.ceil((runsNeeded * mfgSecondsPerRun) / mfgSlots) : 0;
  const totalBreakEvenSeconds = researchWallSeconds + mfgWallSeconds;
  const manufacturingWallSecondsAllBpcRuns =
    mode === "bpc" && bpcRuns != null
      ? Math.ceil((bpcRuns * mfgSecondsPerRun) / mfgSlots)
      : 0;

  const bpcAmortizedPerRun =
    mode === "bpc" && bpoCost != null && bpcRuns != null ? bpoCost / bpcRuns : null;
  const profitPerRunAfterBpc =
    mode === "bpc" && profitForBreakEven != null && bpcAmortizedPerRun != null
      ? profitForBreakEven - bpcAmortizedPerRun
      : null;
  const totalProfitOverBpcRuns =
    mode === "bpc" && profitForBreakEven != null && bpcRuns != null && bpoCost != null
      ? profitForBreakEven * bpcRuns - bpoCost
      : null;
  const coversBpcCost = totalProfitOverBpcRuns != null && totalProfitOverBpcRuns >= 0;
  const runsLeftAfterRecoveringBpc =
    mode === "bpc" && runsNeeded != null && bpcRuns != null ? bpcRuns - runsNeeded : null;

  const buyHubName = tradeHubLabel(buyHub);
  const sellHubName = tradeHubLabel(sellHub);

  let marginSellUnitPrice: number | null = null;
  if (profitListAvg != null) marginSellUnitPrice = marginListUnit;
  else if (profitList != null) marginSellUnitPrice = productAsk;
  else if (profitInstant != null) marginSellUnitPrice = productBid;

  return {
    mode,
    blueprintTypeId: input.blueprintTypeId,
    blueprintName: typeName(input.blueprintTypeId),
    productTypeId,
    productName: typeName(product.typeId),
    outputQty: product.quantity,
    materialEfficiency: me,
    timeEfficiency: te,
    currentMe,
    currentTe,
    materials,
    buildCost: buildCost ?? 0,
    installationCostPerRun,
    installationCostComplete,
    installStationId: installStation,
    installEiv: installQuote?.eiv ?? null,
    manufacturingCostIndex: installQuote?.manufacturingIndex ?? null,
    missingMaterialPrices,
    productBid,
    productAsk,
    productAskAvg,
    productRegionHistoryAvg,
    instantRevenue,
    listRevenue,
    listRevenueAvg,
    profitInstant,
    profitList,
    profitListAvg,
    feeProfile: {
      accountingLevel: profile.accountingLevel,
      brokerRelationsLevel: profile.brokerRelationsLevel,
      characterName: profile.characterName,
    },
    bpoCost: bpoCost ?? 0,
    bpoMarketPrice: bpoMarket,
    researchCost: researchCost ?? 0,
    meJobs,
    teJobs,
    researchSeconds,
    upfrontCost: upfront ?? 0,
    runsToBreakEven: runsNeeded,
    salesToBreakEven: salesNeeded,
    manufacturingSecondsPerRun: mfgSecondsPerRun,
    researchWallSeconds,
    manufacturingWallSeconds: mfgWallSeconds,
    totalBreakEvenSeconds,
    manufacturingSlots: mfgSlots,
    scienceSlots: sciSlots,
    tradeRegionsNote: `Materials/BPO buys: ${buyHubName}. Product sells: ${sellHubName}.`,
    profitBasis,
    marginSellUnitPrice,
    buyHubStationId: buyHub,
    sellHubStationId: sellHub,
    buyHubName,
    sellHubName,
    breakEvenReady,
    breakEvenWarnings,
    buildCostComplete,
    bpoCostKnown,
    researchCostKnown,
    productPriceKnown,
    bpcRuns,
    bpcAmortizedPerRun,
    profitPerRunAfterBpc,
    totalProfitOverBpcRuns,
    coversBpcCost,
    runsLeftAfterRecoveringBpc,
    manufacturingWallSecondsAllBpcRuns,
  };
}

export function parseSpeculationBody(body: unknown): Partial<SpeculationInput> {
  if (!body || typeof body !== "object") return {};
  const o = body as Record<string, unknown>;
  const materialPriceOverrides =
    o.materialPriceOverrides && typeof o.materialPriceOverrides === "object"
      ? (o.materialPriceOverrides as Record<string, number>)
      : undefined;
  const buyHub = Number(o.buyHubStationId);
  const sellHub = Number(o.sellHubStationId);
  const mode = o.mode === "bpc" ? "bpc" : o.mode === "bpo" ? "bpo" : undefined;
  const bpcRunsRaw = Number(o.bpcRuns);
  return {
    mode,
    buyHubStationId: Number.isFinite(buyHub) && buyHub > 0 ? buyHub : null,
    sellHubStationId: Number.isFinite(sellHub) && sellHub > 0 ? sellHub : null,
    materialPriceOverrides,
    bpcRuns: Number.isFinite(bpcRunsRaw) && bpcRunsRaw > 0 ? bpcRunsRaw : undefined,
  };
}