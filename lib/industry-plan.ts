import { analyzeIndustrySpeculation } from "./industry-speculation";
import { typeName } from "./store";

export type PlannedJobInput = {
  planId?: string;
  blueprintTypeId: number;
  runs: number;
  me: number;
  te: number;
};

export type PlannedJobEconomics = {
  planId: string | null;
  blueprintTypeId: number;
  productName: string;
  runs: number;
  /** Manufactured units per job run (blueprint output qty). */
  outputPerRun: number;
  /** outputPerRun × runs. */
  expectedOutput: number;
  buildCostPerRun: number | null;
  profitPerRun: number | null;
  expectedProfitIsk: number | null;
  priced: boolean;
};

export type PlannedMaterialLine = {
  typeId: number;
  name: string;
  quantity: number;
  unitPrice: number | null;
  lineCost: number | null;
};

export type PlannedProductionSummary = {
  materials: PlannedMaterialLine[];
  jobLines: PlannedJobEconomics[];
  totalMaterialIsk: number;
  totalWithBrokerIsk: number;
  /** NPC job installation fees (EIV × system index + tax), all planned runs. */
  totalInstallationIsk: number;
  /** Sum of (margin per run × runs) at sell hub; null if any job lacks sell pricing. */
  totalExpectedProfitIsk: number | null;
  profitIncomplete: boolean;
  totalRuns: number;
  jobsPriced: number;
  jobsIncomplete: number;
  multibuyText: string;
};

export function formatEveMultibuy(lines: { name: string; quantity: number }[]): string {
  return lines
    .filter((l) => l.quantity > 0 && l.name.trim())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((l) => `${l.name}\t${Math.ceil(l.quantity)}`)
    .join("\n");
}

export async function summarizePlannedProductionJobs(
  jobs: PlannedJobInput[],
  buyHubStationId: number | null,
  sellHubStationId: number | null,
  characterId: number | null,
  installStationId: number | null = null,
): Promise<PlannedProductionSummary> {
  const agg = new Map<
    number,
    { name: string; quantity: number; unitPrice: number | null; lineCost: number | null }
  >();
  let totalWithBroker = 0;
  let totalRuns = 0;
  let jobsPriced = 0;
  let jobsIncomplete = 0;
  let totalExpectedProfit = 0;
  let totalInstallationIsk = 0;
  let profitJobs = 0;
  let profitIncomplete = false;
  const jobLines: PlannedJobEconomics[] = [];

  for (const job of jobs) {
    const runs = Math.max(1, Math.round(job.runs));
    totalRuns += runs;
    const planId = job.planId ?? null;
    try {
      const result = await analyzeIndustrySpeculation({
        blueprintTypeId: job.blueprintTypeId,
        materialEfficiency: job.me,
        timeEfficiency: job.te,
        currentMe: job.me,
        currentTe: job.te,
        mode: "bpo",
        characterId,
        buyHubStationId,
        sellHubStationId,
        installStationId,
      });
      const outputPerRun = Math.max(1, Math.round(result.outputQty ?? 1));
      const expectedOutput = outputPerRun * runs;
      const profitPerRun =
        result.profitListAvg ?? result.profitList ?? result.profitInstant ?? null;
      const expectedProfitIsk = profitPerRun != null ? profitPerRun * runs : null;

      if (!result.buildCostComplete) {
        jobsIncomplete += 1;
        profitIncomplete = true;
        jobLines.push({
          planId,
          blueprintTypeId: job.blueprintTypeId,
          productName: result.productName,
          runs,
          outputPerRun,
          expectedOutput,
          buildCostPerRun: null,
          profitPerRun,
          expectedProfitIsk,
          priced: false,
        });
        continue;
      }
      jobsPriced += 1;
      totalWithBroker += (result.buildCost ?? 0) * runs;
      totalInstallationIsk += (result.installationCostPerRun ?? 0) * runs;
      if (profitPerRun != null) {
        totalExpectedProfit += profitPerRun * runs;
        profitJobs += 1;
      } else {
        profitIncomplete = true;
      }
      jobLines.push({
        planId,
        blueprintTypeId: job.blueprintTypeId,
        productName: result.productName,
        runs,
        outputPerRun,
        expectedOutput,
        buildCostPerRun: result.buildCost ?? null,
        profitPerRun,
        expectedProfitIsk,
        priced: true,
      });
      for (const m of result.materials) {
        const qty = m.qty * runs;
        const unit = m.unitPrice;
        const line = unit != null ? qty * unit : null;
        const prev = agg.get(m.typeId);
        if (prev) {
          prev.quantity += qty;
          if (line != null) prev.lineCost = (prev.lineCost ?? 0) + line;
          if (prev.unitPrice == null) prev.unitPrice = unit;
        } else {
          agg.set(m.typeId, {
            name: m.name || typeName(m.typeId),
            quantity: qty,
            unitPrice: unit,
            lineCost: line,
          });
        }
      }
    } catch {
      jobsIncomplete += 1;
      profitIncomplete = true;
      jobLines.push({
        planId,
        blueprintTypeId: job.blueprintTypeId,
        productName: typeName(job.blueprintTypeId),
        runs,
        outputPerRun: 1,
        expectedOutput: runs,
        buildCostPerRun: null,
        profitPerRun: null,
        expectedProfitIsk: null,
        priced: false,
      });
    }
  }

  const materials: PlannedMaterialLine[] = [...agg.entries()]
    .map(([typeId, row]) => ({
      typeId,
      name: row.name,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
      lineCost: row.lineCost,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const totalMaterialIsk = materials.reduce((s, m) => s + (m.lineCost ?? 0), 0);

  return {
    materials,
    jobLines,
    totalMaterialIsk,
    totalWithBrokerIsk: totalWithBroker,
    totalInstallationIsk,
    totalExpectedProfitIsk: profitJobs > 0 ? totalExpectedProfit : null,
    profitIncomplete,
    totalRuns,
    jobsPriced,
    jobsIncomplete,
    multibuyText: formatEveMultibuy(materials),
  };
}