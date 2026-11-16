import { loadActiveCharacter, loadCharacter } from "./eve-identity";
import { buildIndustrySuggestions, type IndustrySuggestionsOptions } from "./industry-suggestions";
import {
  failSuggestionsJob,
  finishSuggestionsJob,
  updateSuggestionsJobProgress,
} from "./industry-suggestions-job";
import { saveIndustrySuggestionsMeta } from "./industry-suggestions-store";
import { loadCharacterIndustryTab } from "./industry-jobs";
import type { IndustrySuggestionsPayload } from "./industry-shared";

export type SuggestionsStartBody = {
  characterId?: number;
  buyHubStationId?: number;
  sellHubStationId?: number;
  installStationId?: number;
  includeBpc?: boolean | number | string;
  minSoldVolume30d?: number;
  minSellVolume?: number;
  limit?: number;
  maxSpendIsk?: number;
};

function resolveCharacterId(characterId: number | null | undefined): number | null {
  const fromArg = characterId != null && Number.isFinite(characterId) && characterId > 0 ? characterId : null;
  if (fromArg && loadCharacter(fromArg)) return fromArg;
  const active = loadActiveCharacter()?.characterId ?? null;
  if (active && loadCharacter(active)) return active;
  return null;
}

export function buildSuggestionsOptions(characterId: number, body: SuggestionsStartBody): IndustrySuggestionsOptions {
  const buyHub = Number(body.buyHubStationId);
  const sellHub = Number(body.sellHubStationId);
  const install = Number(body.installStationId);
  const minSoldVolume30d = Number(body.minSoldVolume30d ?? body.minSellVolume ?? 1);
  const limit = Number(body.limit ?? 50);
  const maxSpend = Number(body.maxSpendIsk);
  return {
    characterId,
    buyHubStationId: Number.isFinite(buyHub) && buyHub > 0 ? buyHub : null,
    sellHubStationId: Number.isFinite(sellHub) && sellHub > 0 ? sellHub : null,
    installStationId: Number.isFinite(install) && install > 0 ? install : null,
    includeBpc: body.includeBpc !== false && body.includeBpc !== 0 && body.includeBpc !== "0",
    minSoldVolume30d: Number.isFinite(minSoldVolume30d) ? minSoldVolume30d : 1,
    limit: Number.isFinite(limit) ? limit : 50,
    maxSpendIsk: Number.isFinite(maxSpend) && maxSpend > 0 ? maxSpend : null,
  };
}

export async function runSuggestionsRankJob(jobId: string, body: SuggestionsStartBody): Promise<void> {
  updateSuggestionsJobProgress(jobId, {
    phase: "prepare",
    done: 0,
    total: 1,
    label: "Loading character and blueprint list",
  });

  const characterId = resolveCharacterId(Number(body.characterId));
  if (!characterId) {
    failSuggestionsJob(jobId, "Link a character and select it in the header switcher.");
    return;
  }

  const options = buildSuggestionsOptions(characterId, body);

  try {
    const { rows, scanned, skipped } = await buildIndustrySuggestions(options, (progress) => {
      updateSuggestionsJobProgress(jobId, progress);
    });
    const character = loadCharacter(characterId)!;
    const jobsTab = loadCharacterIndustryTab(characterId);
    saveIndustrySuggestionsMeta(options, scanned, skipped);
    const payload: IndustrySuggestionsPayload = {
      characterId,
      characterName: character.name,
      scanned,
      skipped,
      suggestions: rows,
      jobs: jobsTab,
    };
    finishSuggestionsJob(jobId, payload);
  } catch (e) {
    failSuggestionsJob(jobId, e instanceof Error ? e.message : String(e));
  }
}