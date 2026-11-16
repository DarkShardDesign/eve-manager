import { getDb, typeName } from "./store";

export type BlueprintSearchHit = {
  typeId: number;
  name: string;
  productName?: string;
};

export function searchBlueprintTypes(q: string, limit = 24): BlueprintSearchHit[] {
  const raw = q.trim();
  if (raw.length < 2 && !/^\d+$/.test(raw)) return [];
  const db = getDb();
  const cap = Math.min(50, Math.max(1, limit));

  if (/^\d+$/.test(raw)) {
    const id = Number(raw);
    const row = db.prepare("SELECT type_id AS typeId, name FROM type_meta WHERE type_id = ?").get(id) as
      | { typeId: number; name: string }
      | undefined;
    if (row?.name?.toLowerCase().includes("blueprint")) return [{ typeId: row.typeId, name: row.name }];
    const prod = db
      .prepare(
        `SELECT bp.blueprint_type_id AS typeId, COALESCE(m.name, t.name) AS name, COALESCE(pm.name, pt.name) AS productName
         FROM esi_blueprint_products bp
         LEFT JOIN type_meta m ON m.type_id = bp.blueprint_type_id
         LEFT JOIN type_names t ON t.type_id = bp.blueprint_type_id
         LEFT JOIN type_meta pm ON pm.type_id = bp.product_type_id
         LEFT JOIN type_names pt ON pt.type_id = bp.product_type_id
         WHERE bp.product_type_id = ? AND bp.product_type_id > 0`,
      )
      .get(id) as { typeId: number; name: string; productName: string | null } | undefined;
    if (prod) {
      return [{ typeId: prod.typeId, name: prod.name || typeName(prod.typeId), productName: prod.productName ?? undefined }];
    }
    return [];
  }

  const like = `%${raw.replace(/[%_]/g, "")}%`;
  const prefix = `${raw.replace(/[%_]/g, "")}%`;
  const blueprintLike = `%Blueprint%`;

  const fromMeta = db
    .prepare(
      `SELECT type_id AS typeId, name FROM type_meta
       WHERE name LIKE ? COLLATE NOCASE AND name LIKE ? COLLATE NOCASE
       ORDER BY CASE WHEN name LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, name
       LIMIT ?`,
    )
    .all(like, blueprintLike, prefix, cap) as BlueprintSearchHit[];

  if (fromMeta.length >= cap) return fromMeta;

  const ids = new Set(fromMeta.map((r) => r.typeId));
  const fromNames = db
    .prepare(
      `SELECT type_id AS typeId, name FROM type_names
       WHERE name LIKE ? COLLATE NOCASE AND name LIKE ? COLLATE NOCASE
       ORDER BY CASE WHEN name LIKE ? COLLATE NOCASE THEN 0 ELSE 1 END, name
       LIMIT ?`,
    )
    .all(like, blueprintLike, prefix, cap) as BlueprintSearchHit[];

  const out = [...fromMeta];
  for (const row of fromNames) {
    if (ids.has(row.typeId)) continue;
    out.push(row);
    ids.add(row.typeId);
    if (out.length >= cap) break;
  }

  if (out.length < cap) {
    const productHits = db
      .prepare(
        `SELECT bp.blueprint_type_id AS typeId,
                COALESCE(bm.name, bt.name, 'Type ' || bp.blueprint_type_id) AS name,
                COALESCE(pm.name, pt.name) AS productName
         FROM esi_blueprint_products bp
         LEFT JOIN type_meta bm ON bm.type_id = bp.blueprint_type_id
         LEFT JOIN type_names bt ON bt.type_id = bp.blueprint_type_id
         LEFT JOIN type_meta pm ON pm.type_id = bp.product_type_id
         LEFT JOIN type_names pt ON pt.type_id = bp.product_type_id
         WHERE bp.product_type_id > 0
           AND (pm.name LIKE ? COLLATE NOCASE OR pt.name LIKE ? COLLATE NOCASE)
         LIMIT ?`,
      )
      .all(like, like, cap) as BlueprintSearchHit[];
    for (const row of productHits) {
      if (ids.has(row.typeId)) continue;
      out.push(row);
      ids.add(row.typeId);
      if (out.length >= cap) break;
    }
  }

  return out;
}