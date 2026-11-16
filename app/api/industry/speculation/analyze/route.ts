import { NextRequest } from "next/server";
import { loadActiveCharacter } from "@/lib/eve-identity";
import { analyzeIndustrySpeculation, parseSpeculationBody, type SpeculationInput } from "@/lib/industry-speculation";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function baseInput(p: URLSearchParams, bodyExtras: Partial<SpeculationInput>): SpeculationInput | { error: string } {
  const blueprintTypeId = Number(p.get("blueprintTypeId") ?? bodyExtras.blueprintTypeId);
  if (!Number.isFinite(blueprintTypeId) || blueprintTypeId <= 0) {
    return { error: "blueprintTypeId required." };
  }
  const materialEfficiency = Number(
    p.get("me") ?? p.get("materialEfficiency") ?? (bodyExtras as SpeculationInput).materialEfficiency ?? 10,
  );
  const timeEfficiency = Number(
    p.get("te") ?? p.get("timeEfficiency") ?? (bodyExtras as SpeculationInput).timeEfficiency ?? 0,
  );
  const currentMe = Number(p.get("currentMe") ?? bodyExtras.currentMe ?? 0);
  const currentTe = Number(p.get("currentTe") ?? bodyExtras.currentTe ?? 0);
  const bpoRaw = p.has("bpoCost") ? Number(p.get("bpoCost")) : bodyExtras.bpoCostOverride;
  const researchRaw = p.has("researchCost") ? Number(p.get("researchCost")) : bodyExtras.researchCostOverride;
  const fromQuery = Number(p.get("characterId"));
  const characterId =
    Number.isFinite(fromQuery) && fromQuery > 0 ? fromQuery : loadActiveCharacter()?.characterId ?? null;

  const buyHub = Number(p.get("buyHubStationId") ?? bodyExtras.buyHubStationId);
  const sellHub = Number(p.get("sellHubStationId") ?? bodyExtras.sellHubStationId);
  const installHub = Number(p.get("installStationId") ?? bodyExtras.installStationId);

  const modeRaw = p.get("mode") ?? bodyExtras.mode;
  const mode = modeRaw === "bpc" ? "bpc" : modeRaw === "bpo" ? "bpo" : undefined;
  const bpcRunsRaw = Number(p.get("bpcRuns") ?? bodyExtras.bpcRuns);

  return {
    mode,
    blueprintTypeId,
    materialEfficiency,
    timeEfficiency,
    currentMe,
    currentTe,
    bpcRuns: Number.isFinite(bpcRunsRaw) && bpcRunsRaw > 0 ? bpcRunsRaw : bodyExtras.bpcRuns,
    bpoCostOverride: Number.isFinite(bpoRaw!) ? bpoRaw : undefined,
    researchCostOverride: Number.isFinite(researchRaw!) ? researchRaw : undefined,
    characterId,
    buyHubStationId: Number.isFinite(buyHub) && buyHub > 0 ? buyHub : bodyExtras.buyHubStationId ?? null,
    sellHubStationId: Number.isFinite(sellHub) && sellHub > 0 ? sellHub : bodyExtras.sellHubStationId ?? null,
    installStationId:
      Number.isFinite(installHub) && installHub > 0
        ? installHub
        : bodyExtras.installStationId && bodyExtras.installStationId > 0
          ? bodyExtras.installStationId
          : null,
    materialPriceOverrides: bodyExtras.materialPriceOverrides,
  };
}

async function runAnalyze(request: NextRequest, bodyExtras: Partial<SpeculationInput> = {}) {
  const input = baseInput(request.nextUrl.searchParams, bodyExtras);
  if ("error" in input) {
    return Response.json({ error: input.error }, { status: 400 });
  }
  try {
    const result = await analyzeIndustrySpeculation(input);
    return Response.json({ result });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : String(err) }, { status: 400 });
  }
}

export const GET = withLocalUser(async (request: NextRequest) => runAnalyze(request));

export const POST = withLocalUser(async (request: NextRequest) => {
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const extras = parseSpeculationBody(body);
  const merged: Partial<SpeculationInput> = {
    ...extras,
    mode: body.mode === "bpc" ? "bpc" : body.mode === "bpo" ? "bpo" : extras.mode,
    bpcRuns: body.bpcRuns != null ? Number(body.bpcRuns) : extras.bpcRuns,
    blueprintTypeId: Number(body.blueprintTypeId),
    materialEfficiency: Number(body.me ?? body.materialEfficiency),
    timeEfficiency: Number(body.te ?? body.timeEfficiency),
    currentMe: Number(body.currentMe),
    currentTe: Number(body.currentTe),
    bpoCostOverride: body.bpoCost != null ? Number(body.bpoCost) : undefined,
    researchCostOverride: body.researchCost != null ? Number(body.researchCost) : undefined,
    materialPriceOverrides:
      body.materialPriceOverrides && typeof body.materialPriceOverrides === "object"
        ? (body.materialPriceOverrides as Record<string, number>)
        : extras.materialPriceOverrides,
  };
  return runAnalyze(request, merged);
});