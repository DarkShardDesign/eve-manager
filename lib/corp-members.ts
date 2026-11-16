import type { EsiCorpMember, EsiMemberTracking } from "./esi";

export type NormalizedCorpMember = {
  characterId: number;
  joinDate: string | null;
};

export function sqlBindInt(value: unknown): number | null {
  if (value == null || value === "") return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.trunc(n);
}

export function sqlBindText(value: unknown): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

/** ESI returns objects; tolerate numeric-only rows and stringified IDs from JSON rewrite. */
export function parseCorpMemberId(raw: EsiCorpMember | number): number | null {
  if (typeof raw === "number") {
    const id = Math.trunc(raw);
    return id > 0 ? id : null;
  }
  const id = sqlBindInt(raw?.character_id);
  return id != null && id > 0 ? id : null;
}

export function normalizeCorpMembers(rows: EsiCorpMember[]): NormalizedCorpMember[] {
  const out: NormalizedCorpMember[] = [];
  const seen = new Set<number>();
  for (const row of rows) {
    const characterId = parseCorpMemberId(row);
    if (characterId == null || seen.has(characterId)) continue;
    seen.add(characterId);
    out.push({
      characterId,
      joinDate: sqlBindText((row as EsiCorpMember).join_date),
    });
  }
  return out;
}

export function trackingByCharacterId(rows: EsiMemberTracking[]): Map<number, EsiMemberTracking> {
  const map = new Map<number, EsiMemberTracking>();
  for (const row of rows) {
    const id = sqlBindInt(row.character_id);
    if (id != null && id > 0) map.set(id, row);
  }
  return map;
}