import { eveSsoCallbackUrl, eveSsoConfigured } from "./config";
import { getDb } from "./store";
import type { EsiAuthStatus, EveAccountSummary, EveCharacterSummary } from "./types";
import { currentUserId } from "./user-context";

export type StoredCharacter = {
  characterId: number;
  eveAccountId: number;
  name: string;
  corporationId: number | null;
  corporationName: string | null;
  corporationTicker: string | null;
  refreshToken: string;
  accessToken: string | null;
  accessExpiresAt: string | null;
  ownerHash: string | null;
  scopes: string;
  lastSyncAt: string | null;
  walletIsk: number | null;
  totalSp: number | null;
  unallocatedSp: number | null;
  corpRolesJson: string | null;
  corpTitle: string | null;
};

export type SsoLinkIntent = {
  eveAccountId: number | null;
  newAccount: boolean;
};

export function listRoster(): EveAccountSummary[] {
  const db = getDb();
  const userId = currentUserId();
  const accounts = db
    .prepare(
      `SELECT id, name FROM eve_accounts
       WHERE user_id = ?
       ORDER BY CASE WHEN sort_order IS NULL THEN 1 ELSE 0 END, sort_order, id`,
    )
    .all(userId) as { id: number; name: string }[];
  const chars = db
    .prepare(
      `SELECT c.character_id AS characterId, c.eve_account_id AS eveAccountId, c.name,
              c.corporation_id AS corporationId, corp.name AS corporationName, corp.ticker AS corporationTicker,
              c.last_sync_at AS lastSyncAt, c.wallet_isk AS walletIsk, c.total_sp AS totalSp,
              c.corp_roles_json AS corpRolesJson, c.corp_title AS corpTitle
       FROM eve_characters c
       LEFT JOIN eve_corporations corp ON corp.corporation_id = c.corporation_id
       WHERE c.user_id = ?
       ORDER BY c.name`,
    )
    .all(userId) as (EveCharacterSummary & { eveAccountId: number })[];
  return accounts.map((account) => ({
    id: account.id,
    name: account.name,
    characters: chars
      .filter((c) => c.eveAccountId === account.id)
      .map((c) => ({
        characterId: c.characterId,
        name: c.name,
        corporationId: c.corporationId,
        corporationName: c.corporationName,
        corporationTicker: c.corporationTicker,
        lastSyncAt: c.lastSyncAt,
        walletIsk: c.walletIsk,
        totalSp: c.totalSp,
        corpRolesJson: c.corpRolesJson,
        corpTitle: c.corpTitle,
      })),
  }));
}

export function esiRosterStatus(requestUrl?: string): EsiAuthStatus {
  const active = loadActiveCharacter();
  return {
    configured: eveSsoConfigured(),
    callbackUrl: eveSsoCallbackUrl(requestUrl),
    characterId: active?.characterId ?? null,
    characterName: active?.name ?? null,
    corporationId: active?.corporationId ?? null,
    corporationName: active?.corporationName ?? null,
    corporationTicker: active?.corporationTicker ?? null,
    lastSyncAt: active?.lastSyncAt ?? null,
    accounts: listRoster(),
  };
}

export function loadActiveCharacter(): StoredCharacter | null {
  const db = getDb();
  const userId = currentUserId();
  const state = db.prepare("SELECT active_character_id AS id FROM eve_state WHERE user_id = ?").get(userId) as
    | { id: number | null }
    | undefined;
  if (state?.id) {
    const row = loadCharacter(state.id);
    if (row) return row;
  }
  const first = db
    .prepare("SELECT character_id AS id FROM eve_characters WHERE user_id = ? ORDER BY name LIMIT 1")
    .get(userId) as { id: number } | undefined;
  if (!first) return null;
  setActiveCharacter(first.id);
  return loadCharacter(first.id);
}

export function loadCharacter(characterId: number): StoredCharacter | null {
  const row = getDb()
    .prepare(
      `SELECT c.character_id AS characterId, c.eve_account_id AS eveAccountId, c.name,
              c.corporation_id AS corporationId, corp.name AS corporationName, corp.ticker AS corporationTicker,
              c.refresh_token AS refreshToken, c.access_token AS accessToken,
              c.access_expires_at AS accessExpiresAt, c.owner_hash AS ownerHash, c.scopes,
              c.last_sync_at AS lastSyncAt, c.wallet_isk AS walletIsk, c.total_sp AS totalSp,
              c.unallocated_sp AS unallocatedSp, c.corp_roles_json AS corpRolesJson, c.corp_title AS corpTitle
       FROM eve_characters c
       LEFT JOIN eve_corporations corp ON corp.corporation_id = c.corporation_id
       WHERE c.user_id = ? AND c.character_id = ?`,
    )
    .get(currentUserId(), characterId) as StoredCharacter | undefined;
  return row ?? null;
}

export function setActiveCharacter(characterId: number): StoredCharacter {
  const row = loadCharacter(characterId);
  if (!row) throw new Error("That character is not linked.");
  getDb()
    .prepare(
      "INSERT INTO eve_state (user_id, active_character_id) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET active_character_id = excluded.active_character_id",
    )
    .run(currentUserId(), characterId);
  return row;
}

export function createEveAccount(name: string): number {
  const userId = currentUserId();
  const db = getDb();
  const next = db
    .prepare("SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM eve_accounts WHERE user_id = ?")
    .get(userId) as { n: number };
  const info = db
    .prepare(
      "INSERT INTO eve_accounts (user_id, name, created_at, sort_order) VALUES (?, ?, datetime('now'), ?)",
    )
    .run(userId, name.trim() || "EVE account", next.n);
  return Number(info.lastInsertRowid);
}

export function reorderEveAccounts(orderedAccountIds: number[]): void {
  const userId = currentUserId();
  const db = getDb();
  const valid = new Set(
    (
      db.prepare("SELECT id FROM eve_accounts WHERE user_id = ?").all(userId) as { id: number }[]
    ).map((r) => r.id),
  );
  const ids = orderedAccountIds.filter((id) => valid.has(id));
  if (!ids.length) return;
  db.exec("BEGIN");
  try {
    const upd = db.prepare("UPDATE eve_accounts SET sort_order = ? WHERE user_id = ? AND id = ?");
    ids.forEach((id, index) => upd.run(index, userId, id));
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function upsertCorporation(corporationId: number, name: string, ticker = ""): void {
  getDb()
    .prepare(
      `INSERT INTO eve_corporations (corporation_id, name, ticker, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(corporation_id) DO UPDATE SET
         name = excluded.name,
         ticker = CASE WHEN excluded.ticker = '' THEN eve_corporations.ticker ELSE excluded.ticker END,
         updated_at = excluded.updated_at`,
    )
    .run(corporationId, name, ticker);
}

export function persistLinkedCharacter(input: {
  characterId: number;
  name: string;
  corporationId: number | null;
  corporationName: string | null;
  corporationTicker: string | null;
  refreshToken: string;
  accessToken: string;
  accessExpiresAt: string;
  ownerHash: string | null;
  scopes: string;
  link: SsoLinkIntent;
  activate?: boolean;
}): StoredCharacter {
  const db = getDb();
  const userId = currentUserId();
  const existing = loadCharacter(input.characterId);
  let eveAccountId = existing?.eveAccountId ?? null;
  if (input.link.newAccount || eveAccountId == null) {
    if (input.link.eveAccountId && !input.link.newAccount) {
      eveAccountId = input.link.eveAccountId;
      const ok = db
        .prepare("SELECT id FROM eve_accounts WHERE id = ? AND user_id = ?")
        .get(eveAccountId, userId) as { id: number } | undefined;
      if (!ok) eveAccountId = createEveAccount(`${input.name}'s account`);
    } else if (input.link.newAccount || eveAccountId == null) {
      const active = existing ? null : loadActiveCharacter();
      if (!input.link.newAccount && active) eveAccountId = active.eveAccountId;
      else eveAccountId = createEveAccount(`${input.name}'s account`);
    }
  } else if (input.link.eveAccountId && input.link.eveAccountId !== eveAccountId) {
    const ok = db
      .prepare("SELECT id FROM eve_accounts WHERE id = ? AND user_id = ?")
      .get(input.link.eveAccountId, userId) as { id: number } | undefined;
    if (ok) eveAccountId = input.link.eveAccountId;
  }
  if (eveAccountId == null) eveAccountId = createEveAccount(`${input.name}'s account`);

  if (input.corporationId) {
    upsertCorporation(
      input.corporationId,
      input.corporationName ?? `Corporation ${input.corporationId}`,
      input.corporationTicker ?? "",
    );
  }

  db.prepare(
    `INSERT INTO eve_characters (
       user_id, character_id, eve_account_id, name, corporation_id, refresh_token, access_token,
       access_expires_at, owner_hash, scopes, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(user_id, character_id) DO UPDATE SET
       eve_account_id = excluded.eve_account_id,
       name = excluded.name,
       corporation_id = excluded.corporation_id,
       refresh_token = excluded.refresh_token,
       access_token = excluded.access_token,
       access_expires_at = excluded.access_expires_at,
       owner_hash = excluded.owner_hash,
       scopes = excluded.scopes,
       updated_at = excluded.updated_at`,
  ).run(
    userId,
    input.characterId,
    eveAccountId,
    input.name,
    input.corporationId,
    input.refreshToken,
    input.accessToken,
    input.accessExpiresAt,
    input.ownerHash,
    input.scopes,
  );

  if (input.activate !== false) setActiveCharacter(input.characterId);
  pruneEmptyAccounts();
  return loadCharacter(input.characterId)!;
}

export function updateCharacterAffiliation(
  characterId: number,
  corporationId: number | null,
  corporationName: string | null,
  corporationTicker: string | null,
): void {
  if (corporationId) {
    upsertCorporation(corporationId, corporationName ?? `Corporation ${corporationId}`, corporationTicker ?? "");
  }
  getDb()
    .prepare("UPDATE eve_characters SET corporation_id = ?, updated_at = datetime('now') WHERE user_id = ? AND character_id = ?")
    .run(corporationId, currentUserId(), characterId);
}

export function markCharacterSync(
  characterId: number,
  fields: {
    lastSyncAt?: string;
    walletIsk?: number | null;
    totalSp?: number | null;
    unallocatedSp?: number | null;
    corpRolesJson?: string | null;
    corpTitle?: string | null;
  },
): void {
  const current = loadCharacter(characterId);
  if (!current) return;
  getDb()
    .prepare(
      `UPDATE eve_characters
       SET last_sync_at = ?, wallet_isk = ?, total_sp = ?, unallocated_sp = ?,
           corp_roles_json = ?, corp_title = ?, updated_at = datetime('now')
       WHERE user_id = ? AND character_id = ?`,
    )
    .run(
      fields.lastSyncAt ?? current.lastSyncAt,
      fields.walletIsk === undefined ? current.walletIsk : fields.walletIsk,
      fields.totalSp === undefined ? current.totalSp : fields.totalSp,
      fields.unallocatedSp === undefined ? current.unallocatedSp : fields.unallocatedSp,
      fields.corpRolesJson === undefined ? current.corpRolesJson : fields.corpRolesJson,
      fields.corpTitle === undefined ? current.corpTitle : fields.corpTitle,
      currentUserId(),
      characterId,
    );
}

export function unlinkCharacter(characterId: number): { refreshToken: string | null } {
  const row = loadCharacter(characterId);
  if (!row) return { refreshToken: null };
  const db = getDb();
  const userId = currentUserId();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM esi_skills WHERE user_id = ? AND character_id = ?").run(userId, characterId);
    db.prepare("DELETE FROM esi_skill_queue WHERE user_id = ? AND character_id = ?").run(userId, characterId);
    db.prepare("DELETE FROM esi_assets WHERE user_id = ? AND owner_kind = 'character' AND owner_id = ?").run(
      userId,
      characterId,
    );
    db.prepare("DELETE FROM esi_pi_pin_items WHERE user_id = ? AND character_id = ?").run(userId, characterId);
    db.prepare("DELETE FROM esi_pi_pins WHERE user_id = ? AND character_id = ?").run(userId, characterId);
    db.prepare("DELETE FROM esi_pi_colonies WHERE user_id = ? AND character_id = ?").run(userId, characterId);
    db.prepare("DELETE FROM esi_char_blueprints WHERE user_id = ? AND character_id = ?").run(userId, characterId);
    db.prepare("DELETE FROM esi_industry_jobs WHERE user_id = ? AND owner_kind = 'character' AND owner_id = ?").run(
      userId,
      characterId,
    );
    db.prepare("DELETE FROM eve_characters WHERE user_id = ? AND character_id = ?").run(userId, characterId);
    const state = db.prepare("SELECT active_character_id AS id FROM eve_state WHERE user_id = ?").get(userId) as {
      id: number | null;
    };
    if (state?.id === characterId) {
      const next = db
        .prepare("SELECT character_id AS id FROM eve_characters WHERE user_id = ? ORDER BY name LIMIT 1")
        .get(userId) as { id: number } | undefined;
      db.prepare("UPDATE eve_state SET active_character_id = ? WHERE user_id = ?").run(next?.id ?? null, userId);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  pruneEmptyAccounts();
  return { refreshToken: row.refreshToken };
}

export function characterHasScope(character: StoredCharacter, scope: string): boolean {
  return character.scopes.split(/[ ,]+/).includes(scope);
}

function pruneEmptyAccounts(): void {
  const userId = currentUserId();
  getDb()
    .prepare(
      `DELETE FROM eve_accounts
       WHERE user_id = ?
         AND id NOT IN (SELECT DISTINCT eve_account_id FROM eve_characters WHERE user_id = ?)`,
    )
    .run(userId, userId);
}