import type { EverefBlueprint } from "./everef-blueprint";
import { fetchEverefBlueprint } from "./everef-blueprint";
import { getDb } from "./store";

export function loadEverefBlueprintCached(blueprintTypeId: number): EverefBlueprint | null {
  if (!Number.isSafeInteger(blueprintTypeId) || blueprintTypeId <= 0) return null;
  const row = getDb()
    .prepare("SELECT json, fetched_at AS fetchedAt FROM industry_blueprint_everef WHERE blueprint_type_id = ?")
    .get(blueprintTypeId) as { json: string; fetchedAt: string } | undefined;
  if (!row?.json) return null;
  try {
    return JSON.parse(row.json) as EverefBlueprint;
  } catch {
    return null;
  }
}

export function saveEverefBlueprintCached(blueprintTypeId: number, data: EverefBlueprint): void {
  getDb()
    .prepare(
      `INSERT INTO industry_blueprint_everef (blueprint_type_id, json, fetched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(blueprint_type_id) DO UPDATE SET json = excluded.json, fetched_at = excluded.fetched_at`,
    )
    .run(blueprintTypeId, JSON.stringify(data), new Date().toISOString());
}

export async function ensureEverefBlueprint(blueprintTypeId: number): Promise<EverefBlueprint | null> {
  const cached = loadEverefBlueprintCached(blueprintTypeId);
  if (cached) return cached;
  const data = await fetchEverefBlueprint(blueprintTypeId);
  if (data) saveEverefBlueprintCached(blueprintTypeId, data);
  return data;
}