import { locationName } from "./esi-locations";
import { getDb } from "./store";
import type { AssetTreeNode } from "./types";
import { currentUserId } from "./user-context";

const FLAG_LABELS: Record<string, string> = {
  Hangar: "Hangar",
  Cargo: "Cargo",
  DroneBay: "Drones",
  FleetHangar: "Fleet hangar",
  ShipHangar: "Ship maintenance",
  SpecializedPlanetaryCommoditiesHold: "PI hold",
  Deliveries: "Deliveries",
  CorpDeliveries: "Deliveries",
  OfficeFolder: "Office",
  Unlocked: "Contents",
  Locked: "Locked",
  AutoFit: "Fitting",
};

type RawAsset = {
  itemId: string;
  typeId: number;
  name: string;
  categoryId: number;
  groupName: string;
  quantity: number;
  locationId: string;
  locationType: string;
  locationFlag: string;
  singleton: boolean;
};

export function loadCharacterAssetTree(characterId: number): AssetTreeNode[] {
  const { hangars, deliveries } = loadAssetBuckets("character", characterId);
  return [...hangars, ...deliveries];
}

export function loadCorporationAssetTree(corporationId: number): AssetTreeNode[] {
  const { hangars, deliveries } = loadAssetBuckets("corporation", corporationId);
  return [...hangars, ...deliveries];
}

function loadAssetBuckets(
  ownerKind: "character" | "corporation",
  ownerId: number,
): { hangars: AssetTreeNode[]; deliveries: AssetTreeNode[] } {
  const rows = getDb()
    .prepare(
      `SELECT CAST(a.item_id AS TEXT) AS itemId, a.type_id AS typeId,
              COALESCE(m.name, t.name, 'Type ' || a.type_id) AS name,
              COALESCE(m.category_id, 0) AS categoryId,
              COALESCE(m.group_name, '') AS groupName,
              a.quantity, CAST(a.location_id AS TEXT) AS locationId,
              a.location_type AS locationType, a.location_flag AS locationFlag,
              a.is_singleton AS singleton
       FROM esi_assets a
       LEFT JOIN type_meta m ON m.type_id = a.type_id
       LEFT JOIN type_names t ON t.type_id = a.type_id
       WHERE a.user_id = ? AND a.owner_kind = ? AND a.owner_id = ?`,
    )
    .all(currentUserId(), ownerKind, ownerId) as unknown as RawAsset[];

  const byId = new Map<string, RawAsset>();
  const children = new Map<string, RawAsset[]>();
  for (const row of rows) {
    row.itemId = String(row.itemId);
    row.locationId = String(row.locationId);
    row.singleton = Boolean(row.singleton);
    byId.set(row.itemId, row);
  }
  const roots: RawAsset[] = [];
  for (const row of rows) {
    if (row.locationType === "item" && byId.has(row.locationId)) {
      const list = children.get(row.locationId);
      if (list) list.push(row);
      else children.set(row.locationId, [row]);
    } else {
      roots.push(row);
    }
  }

  const byPlace = new Map<string, RawAsset[]>();
  for (const row of roots) {
    const list = byPlace.get(row.locationId);
    if (list) list.push(row);
    else byPlace.set(row.locationId, [row]);
  }

  const hangars: AssetTreeNode[] = [];
  const deliveries: AssetTreeNode[] = [];
  for (const [placeId, contents] of byPlace) {
    const divisions = groupByFlag(contents);
    const hangarDivisions = divisions.filter(([flag]) => !isDeliveryFlag(flag));
    const deliveryDivisions = divisions.filter(([flag]) => isDeliveryFlag(flag));
    const hangarKids = collectPlaceKids(placeId, hangarDivisions, children, {
      flatten: hangarDivisions.length === 1 && ["Hangar", "OfficeFolder", ""].includes(hangarDivisions[0][0]),
    });
    const deliveryKids = collectPlaceKids(placeId, deliveryDivisions, children, {
      flatten: deliveryDivisions.length === 1,
    });
    const place = locationName(placeId);
    if (hangarKids.length) {
      hangars.push({ id: placeId, name: place, kind: "location", quantity: null, children: hangarKids });
    }
    if (deliveryKids.length) {
      deliveries.push({
        id: `del:${placeId}`,
        name: `${place} (deliveries)`,
        kind: "location",
        quantity: null,
        children: deliveryKids,
      });
    }
  }
  hangars.sort((a, b) => a.name.localeCompare(b.name));
  deliveries.sort((a, b) => a.name.localeCompare(b.name));
  return { hangars, deliveries };
}

function collectPlaceKids(
  placeId: string,
  divisions: [string, RawAsset[]][],
  children: Map<string, RawAsset[]>,
  opts: { flatten: boolean },
): AssetTreeNode[] {
  const kids: AssetTreeNode[] = [];
  for (const [flag, items] of divisions) {
    const built = buildDivision(items, children);
    if (opts.flatten) kids.push(...built);
    else if (built.length) {
      kids.push({
        id: `${placeId}:${flag}`,
        name: flagLabel(flag),
        kind: "division",
        quantity: null,
        children: built,
      });
    }
  }
  return kids;
}

function isDeliveryFlag(flag: string) {
  return flag === "Deliveries" || flag === "CorpDeliveries";
}

function buildDivision(items: RawAsset[], children: Map<string, RawAsset[]>): AssetTreeNode[] {
  return buildItemsAndShips(items, children);
}

function buildItemsAndShips(items: RawAsset[], children: Map<string, RawAsset[]>): AssetTreeNode[] {
  const ships: AssetTreeNode[] = [];
  const loose: AssetTreeNode[] = [];
  for (const item of items) {
    if (isShip(item)) ships.push(buildVessel(item, children, "ship"));
    else if (isContainer(item, children)) loose.push(buildVessel(item, children, "container"));
  }
  const stacks = mergeStacks(items.filter((item) => !isShip(item) && !isContainer(item, children)));
  ships.sort((a, b) => a.name.localeCompare(b.name));
  loose.sort((a, b) => a.name.localeCompare(b.name));
  const out: AssetTreeNode[] = [];
  const itemKids = [...stacks, ...loose];
  if (itemKids.length) {
    out.push({
      id: `items:${items[0]?.locationId}:${items[0]?.locationFlag}`,
      name: "Items",
      kind: "group",
      quantity: null,
      children: itemKids,
    });
  }
  if (ships.length) {
    out.push({
      id: `ships:${items[0]?.locationId}:${items[0]?.locationFlag}`,
      name: "Ships & fittings",
      kind: "group",
      quantity: null,
      children: ships,
    });
  }
  return out;
}

function buildVessel(item: RawAsset, children: Map<string, RawAsset[]>, kind: "ship" | "container"): AssetTreeNode {
  const nested = children.get(item.itemId) ?? [];
  const holds = groupByHold(nested);
  const kids: AssetTreeNode[] = [];
  for (const [flag, contents] of holds) {
    const built = splitContents(contents, children);
    if (built.length) {
      kids.push({ id: `${item.itemId}:${flag}`, name: flag, kind: "hold", quantity: null, children: built });
    }
  }
  return { id: item.itemId, name: item.name, kind, quantity: null, children: kids };
}

function splitContents(items: RawAsset[], children: Map<string, RawAsset[]>): AssetTreeNode[] {
  const vessels: AssetTreeNode[] = [];
  const stacks: RawAsset[] = [];
  for (const item of items) {
    if (isShip(item)) vessels.push(buildVessel(item, children, "ship"));
    else if (isContainer(item, children)) vessels.push(buildVessel(item, children, "container"));
    else stacks.push(item);
  }
  vessels.sort((a, b) => a.name.localeCompare(b.name));
  return [...mergeStacks(stacks), ...vessels];
}

function mergeStacks(items: RawAsset[]): AssetTreeNode[] {
  const map = new Map<number, AssetTreeNode>();
  for (const item of items) {
    const cur = map.get(item.typeId);
    if (cur) cur.quantity = (cur.quantity ?? 0) + item.quantity;
    else {
      map.set(item.typeId, {
        id: `stack:${item.typeId}`,
        name: item.name,
        kind: "stack",
        quantity: item.quantity,
        children: [],
      });
    }
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function isShip(item: RawAsset) {
  return item.categoryId === 6;
}

function isContainer(item: RawAsset, children: Map<string, RawAsset[]>) {
  if (isShip(item)) return false;
  if ((children.get(item.itemId) ?? []).length > 0) return true;
  return item.singleton && /container|depot|warehouse|freight/i.test(`${item.groupName} ${item.name}`);
}

function groupByHold(items: RawAsset[]): [string, RawAsset[]][] {
  const map = new Map<string, RawAsset[]>();
  for (const item of items) {
    const key = flagLabel(item.locationFlag);
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function groupByFlag(items: RawAsset[]): [string, RawAsset[]][] {
  const map = new Map<string, RawAsset[]>();
  for (const item of items) {
    const key = item.locationFlag || "Hangar";
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }
  return [...map.entries()].sort((a, b) => flagLabel(a[0]).localeCompare(flagLabel(b[0])));
}

function flagLabel(flag: string) {
  if (FLAG_LABELS[flag]) return FLAG_LABELS[flag];
  return flag.replace(/([a-z])([A-Z])/g, "$1 $2") || "Hangar";
}