import { getValidAccessToken } from "./esi-auth";
import { cachePlaceIds, locationName } from "./esi-locations";
import { esiFetch, fetchUniverseNames, idFitsEsiInt32, searchCharacterStations } from "./esi";
import { getDb } from "./store";
import { currentUserId } from "./user-context";

export type InstallStationHit = {
  stationId: number;
  name: string;
  source: "cached" | "market" | "esi";
};

function dedupeHits(hits: InstallStationHit[]): InstallStationHit[] {
  const seen = new Set<number>();
  const out: InstallStationHit[] = [];
  for (const h of hits) {
    if (seen.has(h.stationId)) continue;
    seen.add(h.stationId);
    out.push(h);
  }
  return out;
}

function searchCachedStations(q: string, limit: number): InstallStationHit[] {
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const rows = getDb()
    .prepare(
      `SELECT place_id AS id, name FROM esi_place_names
       WHERE (kind = 'station' OR kind = '') AND name LIKE ? COLLATE NOCASE
       ORDER BY CASE WHEN name LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, name
       LIMIT ?`,
    )
    .all(like, `${q.replace(/[%_]/g, "")}%`, limit) as { id: string; name: string }[];
  const out: InstallStationHit[] = [];
  for (const r of rows) {
    const stationId = Number(r.id);
    if (!idFitsEsiInt32(stationId)) continue;
    out.push({ stationId, name: r.name, source: "cached" });
  }
  return out;
}

function searchMarketLocations(q: string, limit: number): InstallStationHit[] {
  const like = `%${q.replace(/[%_]/g, "")}%`;
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT o.location_id AS id, COALESCE(p.name, '') AS name
       FROM trade_market_orders o
       LEFT JOIN esi_place_names p ON p.place_id = CAST(o.location_id AS TEXT)
       WHERE o.user_id = ? AND p.name LIKE ? COLLATE NOCASE
       LIMIT ?`,
    )
    .all(currentUserId(), like, limit) as { id: number; name: string }[];
  const out: InstallStationHit[] = [];
  for (const r of rows) {
    const stationId = Number(r.id);
    if (!idFitsEsiInt32(stationId)) continue;
    const name = r.name?.trim() || locationName(stationId);
    out.push({ stationId, name, source: "market" });
  }
  return out;
}

async function searchEsiStations(characterId: number, q: string, limit: number): Promise<InstallStationHit[]> {
  if (q.trim().length < 2) return [];
  const token = await getValidAccessToken(characterId);
  let ids: number[] = [];
  try {
    ids = (await searchCharacterStations(characterId, token, q)).slice(0, limit);
  } catch {
    ids = [];
  }
  if (!ids.length) return [];
  await cachePlaceIds(ids.map(String));
  const names = await fetchUniverseNames(ids);
  const nameById = new Map(names.map((n) => [n.id, n.name]));
  return ids.map((stationId) => ({
    stationId,
    name: nameById.get(stationId) ?? locationName(stationId),
    source: "esi" as const,
  }));
}

export async function searchInstallStations(
  q: string,
  characterId: number | null,
  limit = 20,
): Promise<InstallStationHit[]> {
  const raw = q.trim();
  if (raw.length < 2) return [];

  if (/^\d+$/.test(raw)) {
    const stationId = Number(raw);
    if (idFitsEsiInt32(stationId)) {
      const res = await esiFetch(`/universe/stations/${stationId}/`);
      if (res.ok) {
        const st = (await res.json()) as { name?: string };
        const name = st.name?.trim() || locationName(stationId);
        await cachePlaceIds([String(stationId)]);
        return [{ stationId, name, source: "esi" }];
      }
    }
  }

  const local = [...searchCachedStations(raw, limit), ...searchMarketLocations(raw, limit)];
  const need = Math.max(0, limit - local.length);
  const esi = characterId && need > 0 ? await searchEsiStations(characterId, raw, need) : [];
  return dedupeHits([...local, ...esi]).slice(0, limit);
}