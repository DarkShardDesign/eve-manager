import { fetchUniverseNames } from "./esi";
import { ensureTypeMeta } from "./type-meta";
import { getDb, upsertTypeNames } from "./store";

export function missingTypeNameIds(typeIds: number[]): number[] {
  const unique = [...new Set(typeIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!unique.length) return [];
  const db = getDb();
  const hasName = db.prepare("SELECT 1 FROM type_names WHERE type_id = ?");
  const hasMeta = db.prepare("SELECT 1 FROM type_meta WHERE type_id = ?");
  const missing: number[] = [];
  for (const id of unique) {
    if (hasName.get(id) || hasMeta.get(id)) continue;
    missing.push(id);
  }
  return missing;
}

/** Resolve item type names via ESI /universe/names/ (fast) with /universe/types/ fallback. */
export async function ensureTypeNames(typeIds: number[]): Promise<void> {
  let missing = missingTypeNameIds(typeIds);
  if (!missing.length) return;

  try {
    const resolved = await fetchUniverseNames(missing);
    const want = new Set(missing);
    const rows = resolved
      .filter((n) => want.has(n.id) && n.name)
      .map((n) => ({ typeId: n.id, name: n.name }));
    if (rows.length) upsertTypeNames(rows);
  } catch {
    /* fall through to per-type */
  }

  missing = missingTypeNameIds(missing);
  while (missing.length) {
    const batch = missing.slice(0, 120);
    await ensureTypeMeta(batch);
    const after = missingTypeNameIds(missing);
    if (after.length === missing.length) break;
    missing = after;
  }
}

export async function ensureTradeOrderTypeNames(userId: number): Promise<void> {
  const rows = getDb()
    .prepare(
      `SELECT DISTINCT o.type_id AS typeId
       FROM trade_market_orders o
       LEFT JOIN type_names t ON t.type_id = o.type_id
       LEFT JOIN type_meta m ON m.type_id = o.type_id
       WHERE o.user_id = ? AND t.type_id IS NULL AND m.type_id IS NULL
       LIMIT 8000`,
    )
    .all(userId) as { typeId: number }[];
  if (!rows.length) return;
  await ensureTypeNames(rows.map((r) => r.typeId));
}