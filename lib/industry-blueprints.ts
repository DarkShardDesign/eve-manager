import { blueprintCategoryLabel, typeMetaForBlueprint } from "./industry-categories";
import { blueprintLocationLabel } from "./blueprint-locations";
import { loadCharacter } from "./eve-identity";
import { getDb, typeName } from "./store";
import type { IndustryBlueprintRow, IndustryBlueprintsPayload } from "./industry-shared";
import { currentUserId } from "./user-context";

type DbBpRow = {
  itemId: string;
  typeId: number;
  locationId: string;
  locationFlag: string;
  quantity: number;
  runs: number;
  materialEfficiency: number;
  timeEfficiency: number;
  isCopy: number;
};

function mapRow(
  row: DbBpRow,
  owner: "character" | "corporation",
  ownerLabel: string,
  ownerId: number,
): IndustryBlueprintRow {
  const ownerKind = owner;
  const meta = typeMetaForBlueprint(row.typeId);
  return {
    owner,
    ownerLabel,
    itemId: row.itemId,
    typeId: row.typeId,
    typeName: typeName(row.typeId),
    kind: row.isCopy ? "BPC" : "BPO",
    locationId: row.locationId,
    locationName: blueprintLocationLabel(row.locationId, row.locationFlag, row.itemId, ownerKind, ownerId),
    locationFlag: row.locationFlag,
    quantity: row.quantity,
    runs: row.runs,
    materialEfficiency: row.materialEfficiency,
    timeEfficiency: row.timeEfficiency,
    categoryLabel: blueprintCategoryLabel(row.typeId),
    groupName: meta.groupName,
  };
}

function loadCharacterBlueprints(characterId: number, ownerLabel: string): IndustryBlueprintRow[] {
  const rows = getDb()
    .prepare(
      `SELECT item_id AS itemId, type_id AS typeId, location_id AS locationId, location_flag AS locationFlag,
              quantity, runs, material_efficiency AS materialEfficiency, time_efficiency AS timeEfficiency,
              is_copy AS isCopy
       FROM esi_char_blueprints WHERE user_id = ? AND character_id = ? ORDER BY type_id`,
    )
    .all(currentUserId(), characterId) as DbBpRow[];
  return rows.map((r) => mapRow(r, "character", ownerLabel, characterId));
}

function loadCorpBlueprints(corporationId: number, ownerLabel: string): IndustryBlueprintRow[] {
  const rows = getDb()
    .prepare(
      `SELECT item_id AS itemId, type_id AS typeId, location_id AS locationId, location_flag AS locationFlag,
              quantity, runs, material_efficiency AS materialEfficiency, time_efficiency AS timeEfficiency,
              is_copy AS isCopy
       FROM esi_corp_blueprints WHERE user_id = ? AND corporation_id = ? ORDER BY type_id`,
    )
    .all(currentUserId(), corporationId) as DbBpRow[];
  return rows.map((r) => mapRow(r, "corporation", ownerLabel, corporationId));
}

function corpLastSync(corporationId: number): string | null {
  const row = getDb()
    .prepare("SELECT last_sync_at AS t FROM eve_corporations WHERE corporation_id = ?")
    .get(corporationId) as { t: string | null } | undefined;
  return row?.t ?? null;
}

export function loadIndustryBlueprints(characterId: number | null): IndustryBlueprintsPayload {
  if (!characterId) {
    return {
      characterId: null,
      characterName: null,
      corporationId: null,
      corporationName: null,
      characterLastSync: null,
      corporationLastSync: null,
      rows: [],
    };
  }
  const character = loadCharacter(characterId);
  if (!character) {
    return {
      characterId,
      characterName: null,
      corporationId: null,
      corporationName: null,
      characterLastSync: null,
      corporationLastSync: null,
      rows: [],
    };
  }

  const personal = loadCharacterBlueprints(characterId, character.name);
  const corpRows: IndustryBlueprintRow[] = [];
  let corporationLastSync: string | null = null;
  if (character.corporationId) {
    corpRows.push(
      ...loadCorpBlueprints(
        character.corporationId,
        character.corporationName?.trim() || `Corp ${character.corporationId}`,
      ),
    );
    corporationLastSync = corpLastSync(character.corporationId);
  }

  return {
    characterId,
    characterName: character.name,
    corporationId: character.corporationId,
    corporationName: character.corporationName,
    characterLastSync: character.lastSyncAt,
    corporationLastSync,
    rows: [...personal, ...corpRows],
  };
}