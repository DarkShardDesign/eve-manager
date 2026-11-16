import { fetchAffiliation, getValidAccessToken } from "./esi-auth";
import { cachePlaceIds } from "./esi-locations";
import {
  fetchCharacterAssets,
  fetchCharacterBlueprints,
  fetchCharacterIndustryJobs,
  fetchCorporationIndustryJobs,
  fetchCharacterPlanetColony,
  fetchCharacterPlanets,
  fetchCharacterRoles,
  fetchCharacterSkills,
  fetchCharacterTitles,
  fetchCharacterWallet,
  fetchSkillQueue,
  fetchUniverseNames,
  fetchUniverseStructure,
  mapPool,
  type EsiAsset,
  type EsiBlueprint,
  type EsiIndustryJob,
  type EsiPlanetPin,
} from "./esi";
import {
  characterHasScope,
  loadCharacter,
  markCharacterSync,
  updateCharacterAffiliation,
  type StoredCharacter,
} from "./eve-identity";
import { mergeCorporationRoles } from "./corp-roles";
import { colonyLayoutFromPins, ensurePiFacilityCapacityDefaults } from "./pi-planet";
import { blueprintProductTypeId, ensureBlueprintProducts } from "./blueprint-products";
import { ensureTypeMeta } from "./type-meta";
import { getDb, upsertTypeNames } from "./store";
import { currentUserId } from "./user-context";

export async function syncCharacterSheet(characterId: number): Promise<{ skipped: string[] }> {
  const character = loadCharacter(characterId);
  if (!character) throw new Error("That character is not linked.");
  const token = await getValidAccessToken(characterId);
  const skipped: string[] = [];

  const affiliation = await fetchAffiliation(characterId);
  updateCharacterAffiliation(
    characterId,
    affiliation.corporationId,
    affiliation.corporationName,
    affiliation.corporationTicker,
  );

  let totalSp: number | null = null;
  let unallocatedSp: number | null = null;
  let corpRolesJson: string | null | undefined;
  let corpTitle: string | null | undefined;
  const typeIds = new Set<number>();

  await pull(skipped, "skills", "esi-skills.read_skills.v1", character, async () => {
    const sheet = await fetchCharacterSkills(characterId, token);
    replaceSkills(characterId, sheet.skills);
    totalSp = sheet.total_sp;
    unallocatedSp = sheet.unallocated_sp ?? 0;
    for (const s of sheet.skills) typeIds.add(s.skill_id);
    return sheet.skills.length;
  });

  await pull(skipped, "skill queue", "esi-skills.read_skillqueue.v1", character, async () => {
    const rows = await fetchSkillQueue(characterId, token);
    replaceSkillQueue(characterId, rows);
    for (const r of rows) typeIds.add(r.skill_id);
    return rows.length;
  });

  const wallet = await pull(skipped, "wallet", "esi-wallet.read_character_wallet.v1", character, () =>
    fetchCharacterWallet(characterId, token),
  );

  await pull(skipped, "character assets", "esi-assets.read_assets.v1", character, async () => {
    const rows = await fetchCharacterAssets(characterId, token);
    replaceAssets("character", characterId, rows);
    for (const r of rows) typeIds.add(r.type_id);
    await cacheAssetPlaces(rows, token, character);
    return rows.length;
  });

  await pull(skipped, "PI colonies", "esi-planets.manage_planets.v1", character, async () => {
    return pullPlanets(characterId, token, typeIds);
  });

  await pull(skipped, "character blueprints", "esi-characters.read_blueprints.v1", character, async () => {
    const rows = await fetchCharacterBlueprints(characterId, token);
    replaceCharBlueprints(characterId, rows);
    for (const r of rows) typeIds.add(r.type_id);
    await ensureBlueprintProducts(rows.map((r) => r.type_id));
    await cachePlaceIds(rows.map((r) => String(r.location_id)), { token });
    return rows.length;
  });

  await pull(skipped, "character industry", "esi-industry.read_character_jobs.v1", character, async () => {
    const rows = await fetchCharacterIndustryJobs(characterId, token);
    replaceJobs("character", characterId, rows);
    return ingestIndustryJobs(rows, typeIds);
  });

  await pull(skipped, "corporation roles", "esi-characters.read_corporation_roles.v1", character, async () => {
    const data = await fetchCharacterRoles(characterId, token);
    const merged = mergeCorporationRoles(data);
    corpRolesJson = merged.length ? JSON.stringify(merged) : null;
    return merged.length;
  });

  await pull(skipped, "corporation title", "esi-characters.read_titles.v1", character, async () => {
    const titles = await fetchCharacterTitles(characterId, token);
    const corpId = loadCharacter(characterId)?.corporationId;
    const match = corpId ? titles.find((t) => t.corporation_id === corpId) : titles[0];
    corpTitle = match?.title?.trim() ? match.title.trim() : null;
    return corpTitle ? 1 : 0;
  });

  const corpId = loadCharacter(characterId)?.corporationId;
  if (corpId) {
    await pull(skipped, "corporation industry", "esi-industry.read_corporation_jobs.v1", character, async () => {
      const rows = await fetchCorporationIndustryJobs(corpId, token);
      replaceJobs("corporation", corpId, rows);
      return ingestIndustryJobs(rows, typeIds);
    });
  }

  for (const id of [...typeIds]) {
    const product = blueprintProductTypeId(id);
    if (product) typeIds.add(product);
  }

  try {
    const names = await fetchUniverseNames([...typeIds]);
    upsertTypeNames(names.map((n) => ({ typeId: n.id, name: n.name })));
    await ensureTypeMeta([...typeIds]);
  } catch (err) {
    skipped.push(`type names: ${err instanceof Error ? err.message : String(err)}`);
  }

  markCharacterSync(characterId, {
    lastSyncAt: new Date().toISOString(),
    walletIsk: wallet ?? undefined,
    totalSp: totalSp ?? undefined,
    unallocatedSp: unallocatedSp ?? undefined,
    corpRolesJson,
    corpTitle,
  });

  return { skipped };
}

async function ingestIndustryJobs(rows: EsiIndustryJob[], typeIds: Set<number>): Promise<number> {
  for (const r of rows) {
    if (r.blueprint_type_id) typeIds.add(r.blueprint_type_id);
    if (r.product_type_id) typeIds.add(r.product_type_id);
  }
  const facIds = rows.map((r) => r.station_id || r.facility_id).filter(Boolean) as number[];
  if (facIds.length) await cachePlaceIds(facIds.map(String));
  return rows.length;
}

async function pullPlanets(characterId: number, token: string, typeIds: Set<number>): Promise<number> {
  const rows = await fetchCharacterPlanets(characterId, token);
  const planetIds = rows.map((r) => r.planet_id);
  const names = planetIds.length ? await fetchUniverseNames(planetIds) : [];
  const nameMap = new Map(names.map((n) => [n.id, n.name]));
  const systemIds = [...new Set(rows.map((r) => r.solar_system_id).filter(Boolean) as number[])];
  const systemNames = systemIds.length ? await fetchUniverseNames(systemIds) : [];
  const systemMap = new Map(systemNames.map((n) => [n.id, n.name]));

  const now = new Date().toISOString();
  const detailed = await mapPool(rows, 2, async (row) => {
    try {
      const colony = await fetchCharacterPlanetColony(characterId, row.planet_id, token);
      const pins = colony.pins ?? [];
      const layout = colonyLayoutFromPins(pins);
      return { ...row, ...layout, layoutSyncedAt: now, pins };
    } catch {
      return {
        ...row,
        extractorCount: 0,
        extractorExpiresAt: null as string | null,
        factoryCount: 0,
        layoutSyncedAt: null as string | null,
        pins: [] as EsiPlanetPin[],
      };
    }
  });

  replacePlanets(
    characterId,
    detailed.map((row) => ({
      ...row,
      planetName: nameMap.get(row.planet_id) ?? `Planet ${row.planet_id}`,
      systemName: row.solar_system_id ? (systemMap.get(row.solar_system_id) ?? "") : "",
    })),
  );

  for (const row of detailed) {
    for (const pin of row.pins ?? []) {
      if (pin.type_id) typeIds.add(pin.type_id);
      for (const item of pin.contents ?? []) {
        if (item.type_id) typeIds.add(item.type_id);
      }
    }
  }
  if (typeIds.size) {
    try {
      await ensureTypeMeta([...typeIds]);
      ensurePiFacilityCapacityDefaults();
    } catch {
      /* volume/capacity enrichment is best-effort */
    }
  }
  return detailed.length;
}

async function cacheAssetPlaces(rows: EsiAsset[], token: string, character: StoredCharacter) {
  const placeIds: string[] = [];
  const structureIds: string[] = [];
  for (const row of rows) {
    if (row.location_type === "item") continue;
    const id = String(row.location_id);
    if (id) placeIds.push(id);
    if (row.location_type === "structure") structureIds.push(id);
  }
  await cachePlaceIds(placeIds);
  if (characterHasScope(character, "esi-universe.read_structures.v1")) {
    await mapPool([...new Set(structureIds)], 3, async (id) => {
      try {
        const info = await fetchUniverseStructure(id, token);
        getDb()
          .prepare(
            `INSERT INTO esi_place_names (place_id, name, kind, updated_at)
             VALUES (?, ?, 'structure', datetime('now'))
             ON CONFLICT(place_id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
          )
          .run(id, info.name);
      } catch {
        /* no access */
      }
    });
  }
}

async function pull<T>(
  skipped: string[],
  label: string,
  scope: string,
  character: StoredCharacter,
  fn: () => Promise<T>,
): Promise<T | null> {
  if (!characterHasScope(character, scope)) {
    skipped.push(`${label}: missing scope ${scope} — re-login with EVE.`);
    return null;
  }
  try {
    return await fn();
  } catch (err) {
    const status = (err as Error & { status?: number }).status;
    skipped.push(
      status === 403
        ? `${label}: missing ESI role or scope.`
        : `${label}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

function withTx(fn: () => void) {
  const db = getDb();
  db.exec("BEGIN");
  try {
    fn();
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

function replaceSkills(
  characterId: number,
  rows: { skill_id: number; skillpoints_in_skill: number; trained_skill_level: number; active_skill_level: number }[],
) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_skills WHERE user_id = ? AND character_id = ?").run(currentUserId(), characterId);
    const ins = db.prepare(
      `INSERT INTO esi_skills (user_id, character_id, skill_type_id, trained_skill_level, skillpoints_in_skill, active_skill_level)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(
        currentUserId(),
        characterId,
        row.skill_id,
        row.trained_skill_level,
        row.skillpoints_in_skill,
        row.active_skill_level,
      );
    }
  });
}

function replaceSkillQueue(
  characterId: number,
  rows: { queue_position: number; skill_id: number; finished_level: number; start_date?: string; finish_date?: string }[],
) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_skill_queue WHERE user_id = ? AND character_id = ?").run(currentUserId(), characterId);
    const ins = db.prepare(
      `INSERT INTO esi_skill_queue (user_id, character_id, queue_position, skill_type_id, finished_level, start_date, finish_date)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(
        currentUserId(),
        characterId,
        row.queue_position,
        row.skill_id,
        row.finished_level,
        row.start_date ?? null,
        row.finish_date ?? null,
      );
    }
  });
}

function replaceCharBlueprints(characterId: number, rows: EsiBlueprint[]) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_char_blueprints WHERE user_id = ? AND character_id = ?").run(
      currentUserId(),
      characterId,
    );
    const ins = db.prepare(
      `INSERT INTO esi_char_blueprints (
         user_id, character_id, item_id, type_id, location_id, location_flag, quantity, runs,
         material_efficiency, time_efficiency, is_copy
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(
        currentUserId(),
        characterId,
        String(row.item_id),
        row.type_id,
        String(row.location_id),
        row.location_flag ?? "",
        row.quantity,
        row.runs,
        row.material_efficiency,
        row.time_efficiency,
        row.runs >= 0 ? 1 : 0,
      );
    }
  });
}

function replaceAssets(ownerKind: "character", ownerId: number, rows: EsiAsset[]) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_assets WHERE user_id = ? AND owner_kind = ? AND owner_id = ?").run(
      currentUserId(),
      ownerKind,
      ownerId,
    );
    const ins = db.prepare(
      `INSERT OR REPLACE INTO esi_assets (
         user_id, item_id, owner_kind, owner_id, type_id, quantity, location_id, location_type, location_flag, is_singleton, is_blueprint_copy
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(
        currentUserId(),
        String(row.item_id),
        ownerKind,
        ownerId,
        row.type_id,
        row.quantity,
        String(row.location_id),
        row.location_type ?? "",
        row.location_flag ?? "",
        row.is_singleton ? 1 : 0,
        row.is_blueprint_copy ? 1 : 0,
      );
    }
  });
}

function replacePlanets(
  characterId: number,
  rows: {
    planet_id: number;
    planet_type: string;
    solar_system_id?: number;
    upgrade_level?: number;
    last_update?: string;
    num_pins?: number;
    planetName: string;
    systemName: string;
    extractorCount?: number;
    extractorExpiresAt?: string | null;
    factoryCount?: number;
    layoutSyncedAt?: string | null;
    pins?: EsiPlanetPin[];
  }[],
) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_pi_pin_items WHERE user_id = ? AND character_id = ?").run(currentUserId(), characterId);
    db.prepare("DELETE FROM esi_pi_pins WHERE user_id = ? AND character_id = ?").run(currentUserId(), characterId);
    db.prepare("DELETE FROM esi_pi_colonies WHERE user_id = ? AND character_id = ?").run(currentUserId(), characterId);
    const insColony = db.prepare(
      `INSERT INTO esi_pi_colonies (
         user_id, character_id, planet_id, planet_name, planet_type, solar_system_id, system_name,
         upgrade_level, last_update, num_pins, extractor_count, extractor_expires_at, factory_count, layout_synced_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insPin = db.prepare(
      `INSERT INTO esi_pi_pins (user_id, character_id, planet_id, pin_id, type_id) VALUES (?, ?, ?, ?, ?)`,
    );
    const insItem = db.prepare(
      `INSERT INTO esi_pi_pin_items (user_id, character_id, planet_id, pin_id, type_id, quantity) VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      const extractors = row.extractorCount ?? (row.pins ?? []).filter((p) => p.extractor_details).length;
      const factories =
        row.factoryCount ??
        (row.pins ?? []).filter((p) => !p.extractor_details && (p.schematic_id || p.factory_details?.schematic_id))
          .length;
      insColony.run(
        currentUserId(),
        characterId,
        row.planet_id,
        row.planetName,
        row.planet_type ?? "",
        row.solar_system_id ?? null,
        row.systemName,
        row.upgrade_level ?? 0,
        row.last_update ?? null,
        row.num_pins ?? row.pins?.length ?? 0,
        extractors,
        row.extractorExpiresAt ?? null,
        factories,
        row.layoutSyncedAt ?? new Date().toISOString(),
      );
      for (const pin of row.pins ?? []) {
        if (!pin.pin_id || !pin.type_id) continue;
        const pinId = String(pin.pin_id);
        insPin.run(currentUserId(), characterId, row.planet_id, pinId, pin.type_id);
        for (const item of pin.contents ?? []) {
          const qty = Number(item.amount);
          if (!item.type_id || !Number.isFinite(qty) || qty <= 0) continue;
          insItem.run(currentUserId(), characterId, row.planet_id, pinId, item.type_id, qty);
        }
      }
    }
  });
}

function replaceJobs(ownerKind: "character" | "corporation", ownerId: number, rows: EsiIndustryJob[]) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_industry_jobs WHERE user_id = ? AND owner_kind = ? AND owner_id = ?").run(
      currentUserId(),
      ownerKind,
      ownerId,
    );
    const ins = db.prepare(
      `INSERT OR REPLACE INTO esi_industry_jobs (
         user_id, job_id, owner_kind, owner_id, installer_id, blueprint_type_id, product_type_id, activity_id,
         facility_id, station_id, runs, status, start_date, end_date, cost
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(
        currentUserId(),
        row.job_id,
        ownerKind,
        ownerId,
        row.installer_id ?? null,
        row.blueprint_type_id ?? null,
        row.product_type_id ?? null,
        row.activity_id,
        row.facility_id ?? null,
        row.station_id ?? null,
        row.runs,
        row.status,
        row.start_date ?? null,
        row.end_date ?? null,
        row.cost ?? null,
      );
    }
  });
}