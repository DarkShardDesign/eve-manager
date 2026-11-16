import { getValidAccessToken } from "./esi-auth";
import { cachePlaceIds } from "./esi-locations";
import {
  characterHasScope,
  type StoredCharacter,
} from "./eve-identity";
import {
  normalizeCorpMembers,
  sqlBindInt,
  sqlBindText,
  trackingByCharacterId,
  type NormalizedCorpMember,
} from "./corp-members";
import {
  formatCorpSyncCharacterHint,
  pickCharacterForCorporation,
  updateCorporationMeta,
} from "./corp-identity";
import { characterIsDirector } from "./corp-roles";
import {
  esiFetch,
  fetchCorporationAssets,
  fetchCorporationBlueprints,
  fetchCorporationContacts,
  corpDivisionNameByNumber,
  fetchCorporationDivisions,
  fetchCorporationIndustryJobs,
  fetchCorporationMemberTracking,
  fetchCorporationMembers,
  fetchCorporationPublic,
  fetchCorporationStructures,
  fetchCorporationWallets,
  fetchCorporationWarsPublic,
  fetchUniverseNames,
  fetchUniverseStructure,
  mapPool,
  type EsiAsset,
  type EsiBlueprint,
  type EsiIndustryJob,
} from "./esi";
import { blueprintProductTypeId, ensureBlueprintProducts } from "./blueprint-products";
import { replaceCorpHangarDivisions } from "./corp-hangar-divisions";
import { ensureTypeMeta } from "./type-meta";
import { getDb, upsertTypeNames } from "./store";
import { currentUserId } from "./user-context";

export async function syncCorporation(
  corporationId: number,
  options?: { characterId?: number },
): Promise<{ skipped: string[]; syncCharacterName: string | null; syncHint: string | null }> {
  const character = pickCharacterForCorporation(corporationId, options?.characterId);
  if (!character) throw new Error("Link a character in that corporation first.");
  const token = await getValidAccessToken(character.characterId);
  const skipped: string[] = [];
  const roleHint = formatCorpSyncCharacterHint(character);
  if (roleHint) skipped.push(roleHint);
  const typeIds = new Set<number>();

  try {
    const pub = await fetchCorporationPublic(corporationId);
    let allianceName = "";
    if (pub.alliance_id) {
      const res = await esiFetch(`/alliances/${pub.alliance_id}/`);
      if (res.ok) {
        const a = (await res.json()) as { name?: string };
        allianceName = a.name ?? "";
      }
    }
    updateCorporationMeta(corporationId, {
      name: pub.name,
      ticker: pub.ticker,
      memberCount: pub.member_count,
      allianceId: pub.alliance_id ?? null,
      allianceName,
      lastSyncAt: new Date().toISOString(),
    });
  } catch (err) {
    skipped.push(`corporation info: ${err instanceof Error ? err.message : String(err)}`);
  }

  let walletNames = new Map<number, string>();

  if (characterHasScope(character, "esi-corporations.read_divisions.v1")) {
    try {
      const div = await fetchCorporationDivisions(corporationId, token);
      walletNames = corpDivisionNameByNumber(div.wallet);
      replaceCorpHangarDivisions(corporationId, corpDivisionNameByNumber(div.hangar));
    } catch (err) {
      skipped.push(`corp division names: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  await pull(skipped, "corp wallets", "esi-wallet.read_corporation_wallets.v1", character, async () => {
    const balances = await fetchCorporationWallets(corporationId, token);
    replaceCorpWallets(corporationId, balances, walletNames);
    return balances.length;
  });

  await pull(skipped, "corp blueprints", "esi-corporations.read_blueprints.v1", character, async () => {
    const rows = await fetchCorporationBlueprints(corporationId, token);
    replaceCorpBlueprints(corporationId, rows);
    for (const r of rows) typeIds.add(r.type_id);
    await ensureBlueprintProducts(rows.map((r) => r.type_id));
    await cachePlaceIds(
      rows.map((r) => String(r.location_id)),
      { token },
    );
    return rows.length;
  });

  await pull(skipped, "corp industry", "esi-industry.read_corporation_jobs.v1", character, async () => {
    const rows = await fetchCorporationIndustryJobs(corporationId, token);
    replaceCorpJobs(corporationId, rows);
    for (const r of rows) {
      if (r.blueprint_type_id) typeIds.add(r.blueprint_type_id);
      if (r.product_type_id) typeIds.add(r.product_type_id);
    }
    const facIds = rows.map((r) => r.station_id || r.facility_id).filter(Boolean) as number[];
    if (facIds.length) await cachePlaceIds(facIds.map(String));
    return rows.length;
  });

  await pull(skipped, "corp assets", "esi-assets.read_corporation_assets.v1", character, async () => {
    const rows = await fetchCorporationAssets(corporationId, token);
    replaceCorpAssets(corporationId, rows);
    for (const r of rows) typeIds.add(r.type_id);
    await cacheCorpAssetPlaces(rows, token, character);
    return rows.length;
  });

  await pull(skipped, "corp members", "esi-corporations.read_corporation_membership.v1", character, async () => {
    const members = await fetchCorporationMembers(corporationId, token);
    let tracking: Awaited<ReturnType<typeof fetchCorporationMemberTracking>> = [];
    if (characterHasScope(character, "esi-corporations.track_members.v1")) {
      try {
        tracking = await fetchCorporationMemberTracking(corporationId, token);
      } catch (err) {
        skipped.push(formatCorpPullError(err, "member tracking", character));
      }
    }
    const normalized = normalizeCorpMembers(members);
    const names = await fetchUniverseNames(normalized.map((m) => m.characterId));
    const nameMap = new Map(names.map((n) => [n.id, n.name]));
    replaceCorpMembers(corporationId, normalized, tracking, nameMap, typeIds);
    return normalized.length;
  });

  await pull(skipped, "corp structures", "esi-corporations.read_structures.v1", character, async () => {
    const rows = await fetchCorporationStructures(corporationId, token);
    await replaceCorpStructures(corporationId, rows, token, character);
    for (const r of rows) if (r.type_id) typeIds.add(r.type_id);
    return rows.length;
  });

  await pull(skipped, "corp contacts", "esi-corporations.read_contacts.v1", character, async () => {
    const rows = await fetchCorporationContacts(corporationId, token);
    const names = await fetchUniverseNames(rows.map((r) => r.contact_id));
    replaceCorpContacts(corporationId, rows, names);
    return rows.length;
  });

  try {
    const wars = await fetchCorporationWarsPublic(corporationId);
    replaceCorpWars(corporationId, wars);
  } catch (err) {
    skipped.push(`wars: ${err instanceof Error ? err.message : String(err)}`);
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

  return { skipped, syncCharacterName: character.name, syncHint: roleHint };
}

function formatCorpPullError(err: unknown, label: string, character: StoredCharacter): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (msg.includes("403") && /required role/i.test(msg)) {
    const role = characterIsDirector(character) ? "additional corp role" : "Director";
    return `${label}: ESI denied — needs in-game ${role}. Token: ${character.name}. Link a Director alt (corp scopes + Character sync for roles).`;
  }
  if (msg.includes("403")) {
    return `${label}: forbidden for ${character.name} — check corp role and SSO scopes.`;
  }
  return `${label}: ${msg}`;
}

async function pull<T>(
  skipped: string[],
  label: string,
  scope: string,
  character: StoredCharacter,
  fn: () => Promise<T>,
): Promise<T | null> {
  if (!characterHasScope(character, scope)) {
    skipped.push(`${label}: missing scope ${scope} — re-login as ${character.name} with EVE.`);
    return null;
  }
  try {
    return await fn();
  } catch (err) {
    skipped.push(formatCorpPullError(err, label, character));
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

function replaceCorpWallets(
  corporationId: number,
  rows: { division: number; balance: number }[],
  labels: Map<number, string>,
) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_corp_wallets WHERE user_id = ? AND corporation_id = ?").run(
      currentUserId(),
      corporationId,
    );
    const ins = db.prepare(
      `INSERT INTO esi_corp_wallets (user_id, corporation_id, division, balance, division_label)
       VALUES (?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      const division = Number(row.division);
      const balance = Number(row.balance);
      if (!Number.isFinite(division) || division < 1 || !Number.isFinite(balance)) continue;
      const label = labels.get(division) ?? `Division ${division}`;
      ins.run(currentUserId(), corporationId, division, balance, label);
    }
  });
}

function replaceCorpBlueprints(corporationId: number, rows: EsiBlueprint[]) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_corp_blueprints WHERE user_id = ? AND corporation_id = ?").run(
      currentUserId(),
      corporationId,
    );
    const ins = db.prepare(
      `INSERT INTO esi_corp_blueprints (
         user_id, corporation_id, item_id, type_id, location_id, location_flag, quantity, runs,
         material_efficiency, time_efficiency, is_copy
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(
        currentUserId(),
        corporationId,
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

function replaceCorpJobs(corporationId: number, rows: EsiIndustryJob[]) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_industry_jobs WHERE user_id = ? AND owner_kind = ? AND owner_id = ?").run(
      currentUserId(),
      "corporation",
      corporationId,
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
        "corporation",
        corporationId,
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

function replaceCorpAssets(corporationId: number, rows: EsiAsset[]) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_assets WHERE user_id = ? AND owner_kind = ? AND owner_id = ?").run(
      currentUserId(),
      "corporation",
      corporationId,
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
        "corporation",
        corporationId,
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

async function cacheCorpAssetPlaces(rows: EsiAsset[], token: string, character: StoredCharacter) {
  const placeIds: string[] = [];
  const structureIds: string[] = [];
  for (const row of rows) {
    if (row.location_type === "item") continue;
    placeIds.push(String(row.location_id));
    if (row.location_type === "structure") structureIds.push(String(row.location_id));
  }
  await cachePlaceIds(placeIds);
  if (characterHasScope(character, "esi-universe.read_structures.v1")) {
    await mapPool([...new Set(structureIds)], 3, async (id) => {
      try {
        const info = await fetchUniverseStructure(id, token);
        getDb()
          .prepare(
            `INSERT INTO esi_place_names (place_id, name, kind, updated_at) VALUES (?, ?, 'structure', datetime('now'))
             ON CONFLICT(place_id) DO UPDATE SET name = excluded.name`,
          )
          .run(id, info.name);
      } catch {
        /* no access */
      }
    });
  }
}

function replaceCorpMembers(
  corporationId: number,
  members: NormalizedCorpMember[],
  tracking: { character_id: number; logon_date?: string; logoff_date?: string; location_id?: number; ship_type_id?: number }[],
  nameMap: Map<number, string>,
  typeIds: Set<number>,
) {
  const trackMap = trackingByCharacterId(tracking);
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_corp_members WHERE user_id = ? AND corporation_id = ?").run(
      currentUserId(),
      corporationId,
    );
    const ins = db.prepare(
      `INSERT INTO esi_corp_members (
         user_id, corporation_id, character_id, character_name, join_date,
         logon_date, logoff_date, location_id, ship_type_id
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const m of members) {
      const t = trackMap.get(m.characterId);
      const shipTypeId = sqlBindInt(t?.ship_type_id);
      if (shipTypeId != null) typeIds.add(shipTypeId);
      const characterName = sqlBindText(nameMap.get(m.characterId)) ?? `Character ${m.characterId}`;
      ins.run(
        currentUserId(),
        corporationId,
        m.characterId,
        characterName,
        m.joinDate,
        sqlBindText(t?.logon_date),
        sqlBindText(t?.logoff_date),
        t?.location_id != null ? String(t.location_id) : null,
        shipTypeId,
      );
    }
  });
}

async function replaceCorpStructures(
  corporationId: number,
  rows: { structure_id: number | string; type_id: number; system_id: number; fuel_expires?: string; state?: string }[],
  token: string,
  character: StoredCharacter,
) {
  const systemIds = [...new Set(rows.map((r) => r.system_id))];
  const sysNames = await fetchUniverseNames(systemIds);
  const sysMap = new Map(sysNames.map((n) => [n.id, n.name]));
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_corp_structures WHERE user_id = ? AND corporation_id = ?").run(
      currentUserId(),
      corporationId,
    );
    const ins = db.prepare(
      `INSERT INTO esi_corp_structures (user_id, corporation_id, structure_id, type_id, system_id, name, fuel_expires, state)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      let name = `Structure ${row.structure_id}`;
      ins.run(
        currentUserId(),
        corporationId,
        String(row.structure_id),
        row.type_id,
        row.system_id,
        name,
        row.fuel_expires ?? null,
        row.state ?? "",
      );
    }
  });
  if (characterHasScope(character, "esi-universe.read_structures.v1")) {
    const db = getDb();
    await mapPool(rows, 3, async (row) => {
      try {
        const info = await fetchUniverseStructure(String(row.structure_id), token);
        db.prepare("UPDATE esi_corp_structures SET name = ? WHERE user_id = ? AND corporation_id = ? AND structure_id = ?").run(
          info.name,
          currentUserId(),
          corporationId,
          String(row.structure_id),
        );
      } catch {
        /* */
      }
    });
    for (const row of rows) {
      const sys = sysMap.get(row.system_id);
      if (sys) {
        db.prepare(
          "UPDATE esi_corp_structures SET name = name || ' · ' || ? WHERE user_id = ? AND corporation_id = ? AND structure_id = ?",
        ).run(sys, currentUserId(), corporationId, String(row.structure_id));
      }
    }
  }
}

function replaceCorpContacts(
  corporationId: number,
  rows: { contact_id: number; standing: number; contact_type: string }[],
  names: { id: number; name: string }[],
) {
  const nameMap = new Map(names.map((n) => [n.id, n.name]));
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_corp_contacts WHERE user_id = ? AND corporation_id = ?").run(
      currentUserId(),
      corporationId,
    );
    const ins = db.prepare(
      `INSERT INTO esi_corp_contacts (user_id, corporation_id, contact_id, contact_name, contact_type, standing)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    for (const row of rows) {
      ins.run(
        currentUserId(),
        corporationId,
        row.contact_id,
        nameMap.get(row.contact_id) ?? String(row.contact_id),
        row.contact_type,
        row.standing,
      );
    }
  });
}

function replaceCorpWars(
  corporationId: number,
  wars: {
    war_id: number;
    started?: string;
    finished?: string;
    declared_by_id?: number;
    aggressors?: { corporation_id?: number; alliance_id?: number }[];
    defenders?: { corporation_id?: number; alliance_id?: number }[];
  }[],
) {
  withTx(() => {
    const db = getDb();
    db.prepare("DELETE FROM esi_corp_wars WHERE user_id = ? AND corporation_id = ?").run(currentUserId(), corporationId);
    const ins = db.prepare(
      `INSERT INTO esi_corp_wars (user_id, corporation_id, war_id, declared_by, started, ended, aggressors_json, defenders_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const w of wars) {
      ins.run(
        currentUserId(),
        corporationId,
        w.war_id,
        w.declared_by_id ?? null,
        w.started ?? null,
        w.finished ?? null,
        JSON.stringify(w.aggressors ?? []),
        JSON.stringify(w.defenders ?? []),
      );
    }
  });
}