import { NextRequest } from "next/server";
import { loadActiveCharacter, loadCharacter } from "@/lib/eve-identity";
import { buildIndustrySuggestions, type IndustrySuggestionsOptions } from "@/lib/industry-suggestions";
import { getSuggestionsJob } from "@/lib/industry-suggestions-job";
import { loadCharacterIndustryTab } from "@/lib/industry-jobs";
import { withLocalUser } from "@/lib/local-user";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

function resolveCharacterId(characterId: number | null | undefined): number | null {
  const fromArg = characterId != null && Number.isFinite(characterId) && characterId > 0 ? characterId : null;
  if (fromArg && loadCharacter(fromArg)) return fromArg;
  const active = loadActiveCharacter()?.characterId ?? null;
  if (active && loadCharacter(active)) return active;
  return null;
}

function buildOptions(
  characterId: number,
  input: {
    buyHubStationId?: number | null;
    sellHubStationId?: number | null;
    includeBpc?: boolean;
    minSoldVolume30d?: number;
    minSellVolume?: number;
    limit?: number;
  },
): IndustrySuggestionsOptions {
  const buyHub = Number(input.buyHubStationId);
  const sellHub = Number(input.sellHubStationId);
  const install = Number((input as { installStationId?: number }).installStationId);
  const minSoldVolume30d = Number(
    input.minSoldVolume30d ?? input.minSellVolume ?? 1,
  );
  const limit = Number(input.limit ?? 50);
  const maxSpend = Number((input as { maxSpendIsk?: number }).maxSpendIsk);
  return {
    characterId,
    buyHubStationId: Number.isFinite(buyHub) && buyHub > 0 ? buyHub : null,
    sellHubStationId: Number.isFinite(sellHub) && sellHub > 0 ? sellHub : null,
    installStationId: Number.isFinite(install) && install > 0 ? install : null,
    includeBpc: input.includeBpc !== false,
    minSoldVolume30d: Number.isFinite(minSoldVolume30d) ? minSoldVolume30d : 1,
    limit: Number.isFinite(limit) ? limit : 50,
    maxSpendIsk: Number.isFinite(maxSpend) && maxSpend > 0 ? maxSpend : null,
  };
}

export const GET = withLocalUser(async (request: NextRequest) => {
  const jobId = request.nextUrl.searchParams.get("jobId");
  if (jobId) {
    const job = getSuggestionsJob(jobId);
    if (!job) {
      return Response.json({ error: "Unknown or expired rank job." }, { status: 404 });
    }
    return Response.json(job);
  }

  const characterId = resolveCharacterId(Number(request.nextUrl.searchParams.get("characterId")));
  if (!characterId) {
    return Response.json({ error: "Link a character and select it in the header switcher." }, { status: 400 });
  }

  const buyHub = Number(request.nextUrl.searchParams.get("buyHubStationId"));
  const sellHub = Number(request.nextUrl.searchParams.get("sellHubStationId"));
  const includeBpc = request.nextUrl.searchParams.get("includeBpc") !== "0";
  const minSoldVolume30d = Number(
    request.nextUrl.searchParams.get("minSoldVolume30d") ??
      request.nextUrl.searchParams.get("minSellVolume") ??
      "1",
  );
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? "50");

  const options = buildOptions(characterId, {
    buyHubStationId: buyHub,
    sellHubStationId: sellHub,
    includeBpc,
    minSoldVolume30d,
    limit,
  });

  const { rows, scanned, skipped } = await buildIndustrySuggestions(options);
  const character = loadCharacter(characterId)!;
  const jobs = loadCharacterIndustryTab(characterId);
  return Response.json({
    characterId,
    characterName: character.name,
    scanned,
    skipped,
    suggestions: rows,
    jobs,
  });
});