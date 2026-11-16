import { getDb } from "./store";
import type { CorporationSummary } from "./types";
import { currentUserId } from "./user-context";
import {
  characterHasSensitiveCorpRole,
  characterIsDirector,
} from "./corp-roles";
import { characterHasScope, loadActiveCharacter, loadCharacter, type StoredCharacter } from "./eve-identity";

export const CORP_SYNC_SCOPES = [
  "esi-wallet.read_corporation_wallets.v1",
  "esi-corporations.read_blueprints.v1",
  "esi-industry.read_corporation_jobs.v1",
  "esi-assets.read_corporation_assets.v1",
  "esi-corporations.read_corporation_membership.v1",
  "esi-corporations.read_structures.v1",
  "esi-corporations.read_contacts.v1",
  "esi-corporations.read_divisions.v1",
  "esi-corporations.track_members.v1",
] as const;

function corpScopeScore(character: StoredCharacter): number {
  return CORP_SYNC_SCOPES.filter((scope) => characterHasScope(character, scope)).length;
}

function listCorporationCharacters(corporationId: number): StoredCharacter[] {
  const rows = getDb()
    .prepare("SELECT character_id AS id FROM eve_characters WHERE user_id = ? AND corporation_id = ? ORDER BY name")
    .all(currentUserId(), corporationId) as { id: number }[];
  const out: StoredCharacter[] = [];
  for (const row of rows) {
    const character = loadCharacter(row.id);
    if (character) out.push(character);
  }
  return out;
}

function rankCorpSyncCharacter(a: StoredCharacter, b: StoredCharacter): number {
  const dirA = characterIsDirector(a) ? 2 : characterHasSensitiveCorpRole(a) ? 1 : 0;
  const dirB = characterIsDirector(b) ? 2 : characterHasSensitiveCorpRole(b) ? 1 : 0;
  if (dirB !== dirA) return dirB - dirA;
  const scopeDiff = corpScopeScore(b) - corpScopeScore(a);
  if (scopeDiff !== 0) return scopeDiff;
  const active = loadActiveCharacter();
  if (active?.characterId === a.characterId) return -1;
  if (active?.characterId === b.characterId) return 1;
  return a.name.localeCompare(b.name);
}

export function listCorporationRoster(): CorporationSummary[] {
  return getDb()
    .prepare(
      `SELECT corp.corporation_id AS corporationId, corp.name, corp.ticker,
              corp.member_count AS memberCount, corp.alliance_id AS allianceId,
              corp.alliance_name AS allianceName, corp.last_sync_at AS lastSyncAt,
              COUNT(c.character_id) AS linkedCharacters
       FROM eve_characters c
       INNER JOIN eve_corporations corp ON corp.corporation_id = c.corporation_id
       WHERE c.user_id = ?
       GROUP BY corp.corporation_id
       ORDER BY corp.name`,
    )
    .all(currentUserId()) as CorporationSummary[];
}

export function loadActiveCorporationId(): number | null {
  const row = getDb()
    .prepare("SELECT active_corporation_id AS id FROM eve_corp_state WHERE user_id = ?")
    .get(currentUserId()) as { id: number | null } | undefined;
  if (row?.id) return row.id;
  const first = listCorporationRoster()[0];
  if (!first) return null;
  setActiveCorporation(first.corporationId);
  return first.corporationId;
}

export function setActiveCorporation(corporationId: number): void {
  getDb()
    .prepare(
      `INSERT INTO eve_corp_state (user_id, active_corporation_id) VALUES (?, ?)
       ON CONFLICT(user_id) DO UPDATE SET active_corporation_id = excluded.active_corporation_id`,
    )
    .run(currentUserId(), corporationId);
}

/**
 * Pick a linked character in corp for ESI sync: prefers Director (or other management roles) and SSO scope coverage,
 * not merely the header active character.
 */
export function pickCharacterForCorporation(
  corporationId: number,
  preferredCharacterId?: number,
): StoredCharacter | null {
  const candidates = listCorporationCharacters(corporationId);
  if (!candidates.length) return null;

  if (preferredCharacterId) {
    const preferred = candidates.find((c) => c.characterId === preferredCharacterId);
    if (preferred) {
      const betterDirector = candidates.some(
        (c) =>
          c.characterId !== preferred.characterId &&
          characterIsDirector(c) &&
          corpScopeScore(c) >= corpScopeScore(preferred),
      );
      if (characterIsDirector(preferred) || !betterDirector) return preferred;
    }
  }

  return [...candidates].sort(rankCorpSyncCharacter)[0] ?? null;
}

export function formatCorpSyncCharacterHint(character: StoredCharacter | null): string | null {
  if (!character) return null;
  if (characterIsDirector(character)) return null;
  if (characterHasSensitiveCorpRole(character)) {
    return `${character.name} has management roles but not Director — some corp endpoints may still fail.`;
  }
  return `${character.name} is not a Director — corp assets/BPOs need a linked Director character (re-login with corp scopes, then Character sync).`;
}

export function updateCorporationMeta(
  corporationId: number,
  fields: {
    name?: string;
    ticker?: string;
    memberCount?: number | null;
    allianceId?: number | null;
    allianceName?: string | null;
    lastSyncAt?: string;
  },
): void {
  const db = getDb();
  const current = db
    .prepare("SELECT name, ticker FROM eve_corporations WHERE corporation_id = ?")
    .get(corporationId) as { name: string; ticker: string } | undefined;
  db.prepare(
    `INSERT INTO eve_corporations (corporation_id, name, ticker, member_count, alliance_id, alliance_name, last_sync_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(corporation_id) DO UPDATE SET
       name = excluded.name,
       ticker = excluded.ticker,
       member_count = excluded.member_count,
       alliance_id = excluded.alliance_id,
       alliance_name = excluded.alliance_name,
       last_sync_at = excluded.last_sync_at,
       updated_at = excluded.updated_at`,
  ).run(
    corporationId,
    fields.name ?? current?.name ?? `Corporation ${corporationId}`,
    fields.ticker ?? current?.ticker ?? "",
    fields.memberCount ?? null,
    fields.allianceId ?? null,
    fields.allianceName ?? "",
    fields.lastSyncAt ?? null,
  );
}