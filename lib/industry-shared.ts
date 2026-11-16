/** Client-safe industry tab ids and row shapes. */

import type { CharacterIndustryTab } from "./types";

export const INDUSTRY_TAB_IDS = ["blueprints", "speculation", "suggestions"] as const;
export type IndustryTabId = (typeof INDUSTRY_TAB_IDS)[number];

export const BLUEPRINT_CATEGORY_ORDER = [
  "Ships",
  "Modules",
  "Charges",
  "Drones",
  "Materials",
  "Commodities",
  "Structures",
  "Structure Blueprints",
  "Structure Components",
  "Deployables",
  "Subsystems",
  "Reactions",
  "Planetary Commodities",
  "Other",
] as const;

export function compareBlueprintCategories(a: string, b: string): number {
  const ia = BLUEPRINT_CATEGORY_ORDER.indexOf(a as (typeof BLUEPRINT_CATEGORY_ORDER)[number]);
  const ib = BLUEPRINT_CATEGORY_ORDER.indexOf(b as (typeof BLUEPRINT_CATEGORY_ORDER)[number]);
  const ra = ia === -1 ? BLUEPRINT_CATEGORY_ORDER.length : ia;
  const rb = ib === -1 ? BLUEPRINT_CATEGORY_ORDER.length : ib;
  if (ra !== rb) return ra - rb;
  return a.localeCompare(b);
}

export const INDUSTRY_TAB_LABELS: Record<IndustryTabId, string> = {
  blueprints: "BPO inventory",
  speculation: "Speculation",
  suggestions: "Production ideas",
};

export type IndustryBlueprintRow = {
  owner: "character" | "corporation";
  ownerLabel: string;
  itemId: string;
  typeId: number;
  typeName: string;
  kind: "BPO" | "BPC";
  locationId: string;
  locationName: string;
  locationFlag: string;
  quantity: number;
  runs: number;
  materialEfficiency: number;
  timeEfficiency: number;
  /** Ships, Modules, Charges, … */
  categoryLabel: string;
  groupName: string;
};

export type IndustryBlueprintsPayload = {
  characterId: number | null;
  characterName: string | null;
  corporationId: number | null;
  corporationName: string | null;
  characterLastSync: string | null;
  corporationLastSync: string | null;
  rows: IndustryBlueprintRow[];
};

export function blueprintStackKey(row: IndustryBlueprintRow): string {
  return `${row.owner}:${row.typeId}:${row.kind}:${row.materialEfficiency}:${row.timeEfficiency}`;
}

export type IndustryBlueprintStack = {
  key: string;
  copies: IndustryBlueprintRow[];
  /** First row in the group (stable ME/TE/name). */
  representative: IndustryBlueprintRow;
  copyCount: number;
  /** Sum of BPC runs; `null` means unlimited (BPO). */
  totalRuns: number | null;
};

export function stackRunsTotal(copies: IndustryBlueprintRow[]): number | null {
  if (!copies.length) return 0;
  if (copies[0]!.kind === "BPO" || copies.some((c) => c.runs < 0)) return null;
  return copies.reduce((sum, c) => sum + (c.runs > 0 ? c.runs : 0), 0);
}

export function groupIndustryBlueprintStacks(rows: IndustryBlueprintRow[]): IndustryBlueprintStack[] {
  const map = new Map<string, IndustryBlueprintRow[]>();
  for (const row of rows) {
    const key = blueprintStackKey(row);
    const list = map.get(key) ?? [];
    list.push(row);
    map.set(key, list);
  }
  const stacks: IndustryBlueprintStack[] = [];
  for (const [key, copies] of map) {
    copies.sort((a, b) => a.locationName.localeCompare(b.locationName) || a.itemId.localeCompare(b.itemId));
    stacks.push({
      key,
      copies,
      representative: copies[0]!,
      copyCount: copies.length,
      totalRuns: stackRunsTotal(copies),
    });
  }
  return stacks;
}

export function stackLocationLabel(copies: IndustryBlueprintRow[]): string {
  const unique = [...new Set(copies.map((c) => c.locationName))];
  if (unique.length === 1) return unique[0]!;
  return `${unique.length} locations`;
}

/** Rows passed to the industry blueprint table (single copy, stack header, or expanded copy). */
export type IndustryBlueprintViewRow =
  | { variant: "single"; row: IndustryBlueprintRow }
  | { variant: "stack"; stack: IndustryBlueprintStack }
  | { variant: "detail"; row: IndustryBlueprintRow; stackKey: string };

export type IndustrySpeculationMode = "bpo" | "bpc";

export type IndustrySpeculationMaterial = {
  typeId: number;
  name: string;
  baseQty: number;
  qty: number;
  /** Hub / filter price before override. */
  marketUnitPrice: number | null;
  unitPrice: number | null;
  priceOverridden: boolean;
  lineCost: number | null;
};

export type IndustrySpeculationResult = {
  mode: IndustrySpeculationMode;
  blueprintTypeId: number;
  blueprintName: string;
  productTypeId: number;
  productName: string;
  outputQty: number;
  materialEfficiency: number;
  timeEfficiency: number;
  currentMe: number;
  currentTe: number;
  materials: IndustrySpeculationMaterial[];
  buildCost: number;
  /** NPC station job installation (EIV × system index + facility/SCC); per manufacturing run. */
  installationCostPerRun: number;
  installationCostComplete: boolean;
  installStationId: number | null;
  installEiv: number | null;
  manufacturingCostIndex: number | null;
  missingMaterialPrices: boolean;
  productBid: number | null;
  productAsk: number | null;
  /** Volume-weighted mean sell order price / unit at sell hub (or trade regions). */
  productAskAvg: number | null;
  /** Sell hub region: volume-weighted mean from ESI market history (~30d), outlier days excluded. */
  productRegionHistoryAvg: number | null;
  /** After sales tax, selling output quantity to the hub buy order. */
  instantRevenue: number | null;
  /** After sales tax and listing broker, selling at the hub sell order. */
  listRevenue: number | null;
  /** After fees, revenue if sold at volume-weighted average list price. */
  listRevenueAvg: number | null;
  profitListAvg: number | null;
  profitInstant: number | null;
  profitList: number | null;
  feeProfile: { accountingLevel: number; brokerRelationsLevel: number; characterName: string | null };
  bpoCost: number;
  bpoMarketPrice: number | null;
  researchCost: number;
  meJobs: number;
  teJobs: number;
  researchSeconds: number;
  upfrontCost: number;
  runsToBreakEven: number | null;
  salesToBreakEven: number | null;
  manufacturingSecondsPerRun: number;
  researchWallSeconds: number;
  manufacturingWallSeconds: number;
  totalBreakEvenSeconds: number;
  manufacturingSlots: number;
  scienceSlots: number;
  tradeRegionsNote: string;
  profitBasis: "history" | "avgList" | "list" | "instant" | "none";
  /** Per-unit sell price used for margin / run (matches profitBasis). */
  marginSellUnitPrice: number | null;
  buyHubStationId: number | null;
  sellHubStationId: number | null;
  buyHubName: string;
  sellHubName: string;
  breakEvenReady: boolean;
  breakEvenWarnings: string[];
  buildCostComplete: boolean;
  bpoCostKnown: boolean;
  researchCostKnown: boolean;
  productPriceKnown: boolean;
  /** BPC-only: runs remaining on the copy. */
  bpcRuns: number | null;
  /** BPC acquisition spread over each manufacturing run. */
  bpcAmortizedPerRun: number | null;
  /** Manufacturing margin minus amortized BPC cost. */
  profitPerRunAfterBpc: number | null;
  /** Profit after using every run on the copy (margin × runs − BPC price). */
  totalProfitOverBpcRuns: number | null;
  coversBpcCost: boolean;
  /** Runs still available on the copy after recovering BPC price (can be negative). */
  runsLeftAfterRecoveringBpc: number | null;
  manufacturingWallSecondsAllBpcRuns: number;
};

export { TRADE_HUBS } from "./trade-shared";

export type IndustrySuggestionRow = {
  rank: number;
  blueprintTypeId: number;
  blueprintName: string;
  productTypeId: number;
  productName: string;
  categoryLabel: string;
  kind: "BPO" | "BPC";
  me: number;
  te: number;
  copyCount: number;
  runsRemaining: number | null;
  buildCost: number | null;
  /** NPC job install per run (0 if install station unset). */
  installationCostPerRun: number;
  /** Materials+broker+install per manufacturing run. */
  costPerRun: number;
  /** costPerRun × suggestedRuns (within max spend cap when set). */
  suggestedSpendIsk: number;
  profitPerRun: number | null;
  profitInstant: number | null;
  profitListAvg: number | null;
  profitBasis: "history" | "avgList" | "list" | "instant" | "none";
  /** Per-unit sell price used for margin / run (matches profitBasis). */
  marginSellUnitPrice: number | null;
  /** Manufacturing output quantity per job. */
  outputQty: number;
  /** Sell order volume_remain at hub (sync snapshot). */
  sellVolumeListed: number;
  /** Units sold in sell region, last ~30 days (ESI history). */
  soldVolume30d: number;
  /** Listed ÷ avg daily sold from history; high = slow market. */
  daysOfStock: number | null;
  sellHistoryRegionId: number | null;
  jobSeconds: number;
  missingPrices: boolean;
  /** profit × liquidity (volume + days of stock) — sort key for Production ideas. */
  rankScore: number;
  /** Suggested manufacturing runs before oversupplying regional demand (~14d sell-through target). */
  suggestedRuns: number;
  suggestedOutputUnits: number;
  dailySold: number;
};

export type PlannedProductionJob = {
  id: string;
  blueprintTypeId: number;
  blueprintName: string;
  productName: string;
  me: number;
  te: number;
  runs: number;
};

export type PlannedJobEconomics = {
  planId: string | null;
  blueprintTypeId: number;
  productName: string;
  runs: number;
  outputPerRun: number;
  expectedOutput: number;
  buildCostPerRun: number | null;
  profitPerRun: number | null;
  expectedProfitIsk: number | null;
  priced: boolean;
};

export type PlannedProductionSummary = {
  materials: {
    typeId: number;
    name: string;
    quantity: number;
    unitPrice: number | null;
    lineCost: number | null;
  }[];
  jobLines: PlannedJobEconomics[];
  totalMaterialIsk: number;
  totalWithBrokerIsk: number;
  totalInstallationIsk: number;
  totalExpectedProfitIsk: number | null;
  profitIncomplete?: boolean;
  totalRuns: number;
  jobsPriced: number;
  jobsIncomplete: number;
  multibuyText: string;
};

export type IndustrySuggestionsPayload = {
  characterId: number;
  characterName: string | null;
  scanned: number;
  skipped: number;
  suggestions: IndustrySuggestionRow[];
  jobs: CharacterIndustryTab;
};

export type IndustrySuggestionsSavedMeta = {
  rankedAt: string;
  tradeSyncAt: string | null;
  marketBuiltAt: string | null;
  buyHubStationId: number | null;
  sellHubStationId: number | null;
  installStationId?: number | null;
  includeBpc: boolean;
  minSoldVolume30d: number;
  limit: number;
  maxSpendIsk?: number | null;
  scanned: number;
  skipped: number;
  scoredLocally: boolean;
};

export function flattenBlueprintStacks(
  stacks: IndustryBlueprintStack[],
  expandedKeys: ReadonlySet<string>,
): IndustryBlueprintViewRow[] {
  const out: IndustryBlueprintViewRow[] = [];
  for (const stack of stacks) {
    if (stack.copyCount === 1) {
      out.push({ variant: "single", row: stack.copies[0]! });
      continue;
    }
    out.push({ variant: "stack", stack });
    if (expandedKeys.has(stack.key)) {
      for (const row of stack.copies) {
        out.push({ variant: "detail", row, stackKey: stack.key });
      }
    }
  }
  return out;
}