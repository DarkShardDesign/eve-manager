import { characterHasScope, type StoredCharacter } from "./eve-identity";
import { corpDivisionNameByNumber, fetchCorporationDivisions } from "./esi";
import { getDb } from "./store";
import { currentUserId } from "./user-context";
import { getValidAccessToken } from "./esi-auth";
import { pickCharacterForCorporation } from "./corp-identity";

export function corpHangarDivisionName(corporationId: number, division: number): string | null {
  const row = getDb()
    .prepare(
      `SELECT name FROM esi_corp_hangar_divisions
       WHERE user_id = ? AND corporation_id = ? AND division = ?`,
    )
    .get(currentUserId(), corporationId, division) as { name: string } | undefined;
  const name = row?.name?.trim();
  return name ? name : null;
}

export function replaceCorpHangarDivisions(corporationId: number, labels: Map<number, string>): void {
  const db = getDb();
  const userId = currentUserId();
  db.exec("BEGIN");
  try {
    db.prepare("DELETE FROM esi_corp_hangar_divisions WHERE user_id = ? AND corporation_id = ?").run(
      userId,
      corporationId,
    );
    const ins = db.prepare(
      `INSERT INTO esi_corp_hangar_divisions (user_id, corporation_id, division, name)
       VALUES (?, ?, ?, ?)`,
    );
    for (const [division, name] of labels) {
      if (!Number.isFinite(division) || division < 1) continue;
      const label = name.trim();
      if (!label) continue;
      ins.run(userId, corporationId, division, label);
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

/** Load corp hangar division labels from ESI (e.g. “Restricted” for CorpSAG5). */
export async function ensureCorpHangarDivisions(corporationId: number, token: string, character: StoredCharacter): Promise<void> {
  if (!characterHasScope(character, "esi-corporations.read_divisions.v1")) return;
  const div = await fetchCorporationDivisions(corporationId, token);
  replaceCorpHangarDivisions(corporationId, corpDivisionNameByNumber(div.hangar));
}

export async function ensureCorpHangarDivisionsForCorp(
  corporationId: number,
  activeCharacterId?: number,
): Promise<void> {
  const character = pickCharacterForCorporation(corporationId, activeCharacterId);
  if (!character) return;
  try {
    const token = await getValidAccessToken(character.characterId);
    await ensureCorpHangarDivisions(corporationId, token, character);
  } catch {
    /* ignore */
  }
}