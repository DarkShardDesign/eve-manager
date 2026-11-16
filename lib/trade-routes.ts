import { esiFetch, mapPool } from "./esi";
import { getDb } from "./store";
import { securityAllowed, type TradeSettings } from "./trade-settings";
import { warmSystemSecurities } from "./trade-security";

export type RouteFlag = "shortest" | "secure" | "insecure";

export function securityRouteKey(settings: TradeSettings): string {
  return `h${settings.includeHighSec ? 1 : 0}l${settings.includeLowSec ? 1 : 0}n${settings.includeNullSec ? 1 : 0}`;
}

function candidateFlags(settings: TradeSettings): RouteFlag[] {
  if (!settings.includeLowSec && !settings.includeNullSec) return ["secure"];
  if (!settings.includeHighSec && !settings.includeNullSec && settings.includeLowSec) {
    return ["shortest", "insecure"];
  }
  if (settings.includeNullSec) return ["insecure", "shortest"];
  if (settings.includeLowSec) return ["shortest", "secure"];
  return ["shortest", "secure", "insecure"];
}

async function fetchRouteSystems(
  origin: number,
  destination: number,
  flag: RouteFlag,
): Promise<number[] | null> {
  const res = await esiFetch(`/route/${origin}/${destination}/`, { flag });
  if (res.status === 404) return null;
  if (!res.ok) return null;
  const systems = (await res.json()) as number[];
  return Array.isArray(systems) && systems.length ? systems : null;
}

function routeMatchesSecurity(systemIds: number[], settings: TradeSettings): boolean {
  const db = getDb();
  const stmt = db.prepare("SELECT security FROM esi_systems WHERE system_id = ?");
  for (const systemId of systemIds) {
    const row = stmt.get(systemId) as { security: number } | undefined;
    const sec = row?.security;
    if (sec == null || !Number.isFinite(sec)) {
      if (!settings.includeHighSec) return false;
      continue;
    }
    if (!securityAllowed(sec, settings)) return false;
  }
  return true;
}

function readCachedJumps(
  origin: number,
  destination: number,
  routeKey: string,
): number | null | undefined {
  const row = getDb()
    .prepare(
      `SELECT jumps FROM trade_route_jumps
       WHERE from_system_id = ? AND to_system_id = ? AND route_key = ?`,
    )
    .get(origin, destination, routeKey) as { jumps: number } | undefined;
  if (row == null) return undefined;
  if (row.jumps < 0) return null;
  return row.jumps;
}

function writeCachedJumps(origin: number, destination: number, routeKey: string, jumps: number | null) {
  getDb()
    .prepare(
      `INSERT INTO trade_route_jumps (from_system_id, to_system_id, route_key, jumps)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(from_system_id, to_system_id, route_key)
       DO UPDATE SET jumps = excluded.jumps`,
    )
    .run(origin, destination, routeKey, jumps == null ? -1 : jumps);
}

/** Jump count respecting trade security filters (ESI route flags + per-system check). */
export async function routeJumps(
  originSystemId: number,
  destinationSystemId: number,
  settings: TradeSettings,
): Promise<number | null> {
  if (!Number.isFinite(originSystemId) || !Number.isFinite(destinationSystemId)) return null;
  if (originSystemId === destinationSystemId) return 0;

  const routeKey = securityRouteKey(settings);
  const cached = readCachedJumps(originSystemId, destinationSystemId, routeKey);
  if (cached !== undefined) return cached;

  for (const flag of candidateFlags(settings)) {
    const systems = await fetchRouteSystems(originSystemId, destinationSystemId, flag);
    if (!systems) continue;
    await warmSystemSecurities(systems);
    if (!routeMatchesSecurity(systems, settings)) continue;
    const jumps = Math.max(0, systems.length - 1);
    writeCachedJumps(originSystemId, destinationSystemId, routeKey, jumps);
    return jumps;
  }

  writeCachedJumps(originSystemId, destinationSystemId, routeKey, null);
  return null;
}

type JumpPair = { key: string; from: number; to: number };

export async function attachRouteJumps<
  T extends { buySystemId: number; sellSystemId: number; jumps: number | null },
>(rows: T[], settings: TradeSettings): Promise<void> {
  const pairs = new Map<string, JumpPair>();
  for (const row of rows) {
    const key = `${row.buySystemId}:${row.sellSystemId}`;
    if (!pairs.has(key)) pairs.set(key, { key, from: row.buySystemId, to: row.sellSystemId });
  }
  const jumpByKey = new Map<string, number | null>();
  await mapPool([...pairs.values()], 6, async (pair) => {
    const jumps = await routeJumps(pair.from, pair.to, settings);
    jumpByKey.set(pair.key, jumps);
  });
  for (const row of rows) {
    const key = `${row.buySystemId}:${row.sellSystemId}`;
    row.jumps = jumpByKey.get(key) ?? null;
  }
}