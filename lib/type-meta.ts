import { esiFetch, mapPool } from "./esi";
import { getDb } from "./store";

type EsiType = { name?: string; group_id?: number; volume?: number; capacity?: number };
type EsiGroup = { name?: string; category_id?: number };

const groupCache = new Map<number, { name: string; category_id: number }>();

export async function ensureTypeMeta(typeIds: number[]): Promise<void> {
  const unique = [...new Set(typeIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!unique.length) return;
  const db = getDb();
  const missing: number[] = [];
  const check = db.prepare("SELECT type_id AS id FROM type_meta WHERE type_id = ?");
  for (const id of unique) {
    if (!check.get(id)) missing.push(id);
  }
  if (!missing.length) return;

  await mapPool(missing, 8, async (typeId) => {
    const res = await esiFetch(`/universe/types/${typeId}/`);
    if (!res.ok) return;
    const info = (await res.json()) as EsiType;
    const groupId = Number(info.group_id);
    let groupName = "Other";
    let categoryId = 0;
    if (Number.isFinite(groupId) && groupId > 0) {
      const group = await groupMeta(groupId);
      groupName = group.name;
      categoryId = group.category_id;
    }
    const name = String(info.name ?? `Type ${typeId}`);
    const volume = Number(info.volume);
    const capacity = Number(info.capacity);
    const volumeM3 = Number.isFinite(volume) && volume > 0 ? volume : 0;
    const capacityM3 = Number.isFinite(capacity) && capacity > 0 ? capacity : 0;
    db.prepare(
      `INSERT INTO type_meta (type_id, name, group_id, group_name, category_id, volume_m3, capacity_m3)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(type_id) DO UPDATE SET
         name = excluded.name,
         group_id = excluded.group_id,
         group_name = excluded.group_name,
         category_id = excluded.category_id,
         volume_m3 = CASE WHEN excluded.volume_m3 > 0 THEN excluded.volume_m3 ELSE type_meta.volume_m3 END,
         capacity_m3 = CASE WHEN excluded.capacity_m3 > 0 THEN excluded.capacity_m3 ELSE type_meta.capacity_m3 END`,
    ).run(typeId, name, groupId || 0, groupName, categoryId, volumeM3, capacityM3);
    db.prepare(
      "INSERT INTO type_names (type_id, name) VALUES (?, ?) ON CONFLICT(type_id) DO UPDATE SET name = excluded.name",
    ).run(typeId, name);
  });
}

async function groupMeta(groupId: number): Promise<{ name: string; category_id: number }> {
  const hit = groupCache.get(groupId);
  if (hit) return hit;
  const res = await esiFetch(`/universe/groups/${groupId}/`);
  if (!res.ok) {
    const fallback = { name: `Group ${groupId}`, category_id: 0 };
    groupCache.set(groupId, fallback);
    return fallback;
  }
  const g = (await res.json()) as EsiGroup;
  const row = { name: String(g.name ?? `Group ${groupId}`), category_id: Number(g.category_id) || 0 };
  groupCache.set(groupId, row);
  return row;
}

export function metaName(typeId: number): string {
  const row = getDb().prepare("SELECT name FROM type_meta WHERE type_id = ?").get(typeId) as
    | { name: string }
    | undefined;
  if (row?.name) return row.name;
  return `Type ${typeId}`;
}