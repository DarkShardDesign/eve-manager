import { esiFetch } from "./esi";
import { DEFAULT_TRADE_REGION_IDS, TRADE_HUBS } from "./trade-shared";
import { getDb } from "./store";

export type TradeRegionRow = { regionId: number; name: string };

const REGION_NAME_FALLBACK: Record<number, string> = {
  10000002: "The Forge",
  10000043: "Domain",
  10000032: "Sinq Laison",
  10000030: "Heimatar",
  10000042: "Metropolis",
};

export function listTradeRegions(): TradeRegionRow[] {
  const db = getDb();
  const rows = db
    .prepare("SELECT region_id AS regionId, name FROM esi_regions ORDER BY name")
    .all() as TradeRegionRow[];
  if (rows.length) return rows;
  return DEFAULT_TRADE_REGION_IDS.map((regionId) => ({
    regionId,
    name: REGION_NAME_FALLBACK[regionId] ?? `Region ${regionId}`,
  }));
}

export function regionName(regionId: number): string {
  const row = getDb()
    .prepare("SELECT name FROM esi_regions WHERE region_id = ?")
    .get(regionId) as { name: string } | undefined;
  if (row?.name) return row.name;
  return REGION_NAME_FALLBACK[regionId] ?? `Region ${regionId}`;
}

/** Fetch all region ids from ESI and cache names (public, paginated once). */
export async function ensureRegionCatalog(): Promise<void> {
  const db = getDb();
  const count = db.prepare("SELECT COUNT(*) AS n FROM esi_regions").get() as { n: number };
  if (count.n > 0) return;

  const res = await esiFetch("/universe/regions/");
  if (!res.ok) {
    for (const hub of TRADE_HUBS) {
      db.prepare("INSERT OR IGNORE INTO esi_regions (region_id, name) VALUES (?, ?)").run(
        hub.regionId,
        hub.regionName,
      );
    }
    return;
  }
  const ids = (await res.json()) as number[];
  const ins = db.prepare("INSERT OR IGNORE INTO esi_regions (region_id, name) VALUES (?, ?)");
  for (const id of ids) {
    if (!Number.isFinite(id)) continue;
    let name = REGION_NAME_FALLBACK[id];
    if (!name) {
      try {
        const detail = await esiFetch(`/universe/regions/${id}/`);
        if (detail.ok) {
          const body = (await detail.json()) as { name?: string };
          name = body.name ?? `Region ${id}`;
        }
      } catch {
        name = `Region ${id}`;
      }
    }
    ins.run(id, name ?? `Region ${id}`);
  }
}