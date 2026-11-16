import { blueprintProductTypeId } from "./blueprint-products";
import { getDb } from "./store";

/** Inventory category labels (EVE SDE category IDs, Tranquility). */
const CATEGORY_LABELS: Record<number, string> = {
  6: "Ships",
  7: "Modules",
  8: "Charges",
  9: "Materials",
  17: "Commodities",
  18: "Drones",
  22: "Deployables",
  23: "Starbase",
  25: "Structures",
  32: "Subsystems",
  34: "Ancient Relics",
  35: "Decryptors",
  40: "Mining",
  41: "Organic",
  42: "Salvage",
  43: "Planetary Commodities",
  46: "Wrecks",
  53: "Infrastructure",
  59: "Reactions",
  65: "Structure Components",
  66: "Structure Blueprints",
  91: "Fighters",
};

export type TypeMetaRow = { categoryId: number; groupName: string };

export function typeMetaForBlueprint(typeId: number): TypeMetaRow {
  const row = getDb()
    .prepare("SELECT category_id AS categoryId, group_name AS groupName FROM type_meta WHERE type_id = ?")
    .get(typeId) as TypeMetaRow | undefined;
  return row ?? { categoryId: 0, groupName: "Other" };
}

/** Group BPO/BPC rows by the *product* item category (ships, ammo, …), not blueprint type (always Materials in SDE). */
export function blueprintCategoryLabel(blueprintTypeId: number): string {
  const productTypeId = blueprintProductTypeId(blueprintTypeId);
  const categorizeTypeId = productTypeId && productTypeId > 0 ? productTypeId : blueprintTypeId;
  const { categoryId, groupName } = typeMetaForBlueprint(categorizeTypeId);
  if (categoryId && CATEGORY_LABELS[categoryId]) return CATEGORY_LABELS[categoryId];
  if (productTypeId && productTypeId > 0 && groupName && groupName !== "Other") return groupName;
  const bpMeta = typeMetaForBlueprint(blueprintTypeId);
  const fromGroup = bpMeta.groupName.replace(/\s+Blueprint$/i, "").trim();
  if (fromGroup && fromGroup !== bpMeta.groupName && fromGroup !== "Other") return fromGroup;
  if (groupName && groupName !== "Other") return groupName;
  return "Other";
}
