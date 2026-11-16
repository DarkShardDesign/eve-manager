import { esiFetch, fetchUniverseNames, fetchUniverseStructure, idFitsEsiInt32, mapPool } from "./esi";
import { getDb } from "./store";

export function locationName(locationId: number | string): string {
  const placeId = String(locationId);
  if (!placeId || placeId === "0") return "Unknown";
  const cached = getDb().prepare("SELECT name FROM esi_place_names WHERE place_id = ?").get(placeId) as
    | { name: string }
    | undefined;
  return cached?.name ?? placeId;
}

export type CachePlaceIdsOptions = {
  token?: string;
};

export async function cachePlaceIds(ids: string[], options?: CachePlaceIdsOptions): Promise<void> {
  const db = getDb();
  const missing: string[] = [];
  for (const id of [...new Set(ids)]) {
    if (!id || db.prepare("SELECT 1 AS ok FROM esi_place_names WHERE place_id = ?").get(id)) continue;
    missing.push(id);
  }
  if (!missing.length) return;

  const forNames: number[] = [];
  for (const id of missing) {
    const n = Number(id);
    if (idFitsEsiInt32(n)) forNames.push(n);
  }
  if (forNames.length) {
    const names = await fetchUniverseNames(forNames);
    const ins = db.prepare(
      `INSERT INTO esi_place_names (place_id, name, kind, updated_at)
       VALUES (?, ?, ?, datetime('now'))
       ON CONFLICT(place_id) DO UPDATE SET name = excluded.name, kind = excluded.kind, updated_at = excluded.updated_at`,
    );
    for (const row of names) {
      ins.run(String(row.id), row.name, row.category);
    }
  }

  for (const id of missing) {
    if (db.prepare("SELECT 1 AS ok FROM esi_place_names WHERE place_id = ?").get(id)) continue;
    const n = Number(id);
    if (!idFitsEsiInt32(n)) continue;
    try {
      const res = await esiFetch(`/universe/stations/${n}/`);
      if (res.ok) {
        const st = (await res.json()) as { name?: string };
        if (st.name) {
          db.prepare(
            `INSERT INTO esi_place_names (place_id, name, kind, updated_at) VALUES (?, ?, 'station', datetime('now'))
             ON CONFLICT(place_id) DO NOTHING`,
          ).run(id, st.name);
        }
      }
    } catch {
      /* ignore */
    }
  }

  if (options?.token) {
    const structureIds = [
      ...new Set(
        missing.filter((id) => {
          if (db.prepare("SELECT 1 AS ok FROM esi_place_names WHERE place_id = ?").get(id)) return false;
          const n = Number(id);
          return Number.isSafeInteger(n) && n > 0 && !idFitsEsiInt32(n);
        }),
      ),
    ];
    if (structureIds.length) {
      await mapPool(structureIds, 3, async (id) => {
        if (db.prepare("SELECT 1 AS ok FROM esi_place_names WHERE place_id = ?").get(id)) return;
        try {
          const info = await fetchUniverseStructure(id, options.token!);
          db.prepare(
            `INSERT INTO esi_place_names (place_id, name, kind, updated_at) VALUES (?, ?, 'structure', datetime('now'))
             ON CONFLICT(place_id) DO UPDATE SET name = excluded.name, kind = excluded.kind, updated_at = excluded.updated_at`,
          ).run(id, info.name);
        } catch {
          /* not a structure or no access */
        }
      });
    }
  }
}