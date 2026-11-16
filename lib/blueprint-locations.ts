import { corpHangarDivisionName } from "./corp-hangar-divisions";
import { cachePlaceIds, locationName } from "./esi-locations";
import { getDb } from "./store";
import { currentUserId } from "./user-context";

export function corpSagDivisionNumber(flag: string): number | null {
  const m = /^CorpSAG(\d+)$/i.exec(flag.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

/** Inventory flag → label; corp hangar divisions use custom names when synced. */
export function humanizeLocationFlag(flag: string, corporationId?: number | null): string {
  const raw = flag.trim();
  if (!raw) return "";
  const sag = corpSagDivisionNumber(raw);
  if (sag != null) {
    if (corporationId) {
      const custom = corpHangarDivisionName(corporationId, sag);
      if (custom) return custom;
    }
    return `Division ${sag}`;
  }
  if (/^Hangar$/i.test(raw)) return "Hangar";
  if (/^AssetSafety$/i.test(raw)) return "Asset safety";
  if (/^OfficeFolder$/i.test(raw)) return "Office";
  return raw.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
}

function placeNameOrNull(placeId: string): string | null {
  const name = locationName(placeId);
  if (!name || name === placeId) return null;
  return name;
}

type AssetLocRow = { locationId: string; locationType: string };

function assetRow(
  itemId: string,
  ownerKind: "character" | "corporation",
  ownerId: number,
): AssetLocRow | null {
  const row = getDb()
    .prepare(
      `SELECT CAST(location_id AS TEXT) AS locationId, location_type AS locationType
       FROM esi_assets
       WHERE user_id = ? AND owner_kind = ? AND owner_id = ? AND item_id = ?`,
    )
    .get(currentUserId(), ownerKind, ownerId, itemId) as AssetLocRow | undefined;
  if (!row?.locationId) return null;
  return { locationId: String(row.locationId), locationType: row.locationType ?? "" };
}

/** Walk esi_assets parent chain to station / structure id. */
export function rootPlaceIdForAssetItem(
  itemId: string,
  ownerKind: "character" | "corporation",
  ownerId: number,
): string | null {
  let current = itemId;
  const seen = new Set<string>();
  for (let depth = 0; depth < 32; depth++) {
    if (seen.has(current)) break;
    seen.add(current);
    const row = assetRow(current, ownerKind, ownerId);
    if (!row) break;
    if (row.locationType !== "item") return row.locationId;
    current = row.locationId;
  }
  return null;
}

function collectPlaceIdCandidates(
  locationId: string,
  locationFlag: string,
  itemId: string,
  ownerKind: "character" | "corporation",
  ownerId: number,
): string[] {
  const out: string[] = [];
  const add = (id: string | null | undefined) => {
    if (!id) return;
    const s = String(id);
    if (s && s !== "0" && !out.includes(s)) out.push(s);
  };

  add(rootPlaceIdForAssetItem(itemId, ownerKind, ownerId));
  /** Blueprint API often uses structure/container ids; corp assets list them as items. */
  add(rootPlaceIdForAssetItem(String(locationId), ownerKind, ownerId));
  add(String(locationId));
  const direct = assetRow(itemId, ownerKind, ownerId);
  if (direct && direct.locationType !== "item") add(direct.locationId);

  if (ownerKind === "corporation" && locationFlag) {
    const peers = getDb()
      .prepare(
        `SELECT item_id AS itemId FROM esi_corp_blueprints
         WHERE user_id = ? AND corporation_id = ? AND location_id = ? AND location_flag = ?`,
      )
      .all(currentUserId(), ownerId, String(locationId), locationFlag) as { itemId: string }[];
    for (const peer of peers) {
      if (peer.itemId === itemId) continue;
      add(rootPlaceIdForAssetItem(peer.itemId, ownerKind, ownerId));
    }
  }

  return out;
}

export function blueprintLocationLabel(
  locationId: string,
  locationFlag: string,
  itemId: string,
  ownerKind: "character" | "corporation",
  ownerId: number,
): string {
  const corporationId = ownerKind === "corporation" ? ownerId : null;
  const flagLabel = humanizeLocationFlag(locationFlag, corporationId);
  const candidates = collectPlaceIdCandidates(locationId, locationFlag, itemId, ownerKind, ownerId);

  for (const id of candidates) {
    const place = placeNameOrNull(id);
    if (place) {
      return flagLabel ? `${place} - ${flagLabel}` : place;
    }
  }

  if (flagLabel) return flagLabel;
  return locationId;
}

export async function ensureIndustryBlueprintLocations(
  characterId: number,
  corporationId: number | null,
  options?: { token?: string },
): Promise<void> {
  const db = getDb();
  const userId = currentUserId();
  const ids = new Set<string>();

  const charRows = db
    .prepare("SELECT item_id AS itemId, location_id AS locationId FROM esi_char_blueprints WHERE user_id = ? AND character_id = ?")
    .all(userId, characterId) as { itemId: string; locationId: string }[];

  for (const row of charRows) {
    ids.add(String(row.locationId));
    const root = rootPlaceIdForAssetItem(row.itemId, "character", characterId);
    if (root) ids.add(root);
  }

  if (corporationId) {
    const corpRows = db
      .prepare(
        "SELECT item_id AS itemId, location_id AS locationId FROM esi_corp_blueprints WHERE user_id = ? AND corporation_id = ?",
      )
      .all(userId, corporationId) as { itemId: string; locationId: string }[];
    for (const row of corpRows) {
      ids.add(String(row.locationId));
      const root = rootPlaceIdForAssetItem(row.itemId, "corporation", corporationId);
      if (root) ids.add(root);
    }
  }

  await cachePlaceIds([...ids], options?.token ? { token: options.token } : undefined);
}