import { mapPool } from "./esi";
import { getDb } from "./store";

const EVEREF_BLUEPRINT_BASE = "https://ref-data.everef.net/blueprints/";

type EverefProducts = Record<string, { type_id?: number; probability?: number }>;

type EverefBlueprint = {
  blueprint_type_id?: number;
  activities?: {
    manufacturing?: { products?: EverefProducts };
    reaction?: { products?: EverefProducts };
    invention?: { products?: EverefProducts };
    copying?: { products?: EverefProducts };
  };
};

function pickPrimaryProduct(products: EverefProducts | undefined): number | null {
  if (!products || typeof products !== "object") return null;
  const entries = Object.values(products).filter((p) => Number.isFinite(p?.type_id) && (p!.type_id as number) > 0);
  if (!entries.length) return null;
  entries.sort((a, b) => (b.probability ?? 1) - (a.probability ?? 1));
  return entries[0]!.type_id!;
}

export function productTypeFromEverefBlueprint(data: EverefBlueprint): number | null {
  const acts = data.activities;
  if (!acts) return null;
  for (const key of ["manufacturing", "reaction"] as const) {
    const id = pickPrimaryProduct(acts[key]?.products);
    if (id) return id;
  }
  return null;
}

export function blueprintProductTypeId(blueprintTypeId: number): number | null {
  if (!Number.isSafeInteger(blueprintTypeId) || blueprintTypeId <= 0) return null;
  const row = getDb()
    .prepare("SELECT product_type_id AS productTypeId FROM esi_blueprint_products WHERE blueprint_type_id = ?")
    .get(blueprintTypeId) as { productTypeId: number } | undefined;
  const id = row?.productTypeId;
  return id != null && id > 0 ? id : null;
}

/** Resolve BPO/BPC type → manufactured product type (Everef / SDE-style data). */
export async function ensureBlueprintProducts(blueprintTypeIds: number[]): Promise<void> {
  const unique = [...new Set(blueprintTypeIds.filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!unique.length) return;
  const db = getDb();
  const missing: number[] = [];
  const check = db.prepare("SELECT 1 FROM esi_blueprint_products WHERE blueprint_type_id = ?");
  for (const id of unique) {
    if (!check.get(id)) missing.push(id);
  }
  if (!missing.length) return;

  const ins = db.prepare(
    `INSERT INTO esi_blueprint_products (blueprint_type_id, product_type_id)
     VALUES (?, ?)
     ON CONFLICT(blueprint_type_id) DO UPDATE SET product_type_id = excluded.product_type_id`,
  );
  const markUnknown = db.prepare(
    "INSERT OR IGNORE INTO esi_blueprint_products (blueprint_type_id, product_type_id) VALUES (?, 0)",
  );

  await mapPool(missing, 6, async (blueprintTypeId) => {
    try {
      const res = await fetch(`${EVEREF_BLUEPRINT_BASE}${blueprintTypeId}`, { cache: "force-cache" });
      if (!res.ok) {
        markUnknown.run(blueprintTypeId);
        return;
      }
      const data = (await res.json()) as EverefBlueprint;
      const productTypeId = productTypeFromEverefBlueprint(data);
      if (productTypeId) ins.run(blueprintTypeId, productTypeId);
      else markUnknown.run(blueprintTypeId);
    } catch {
      markUnknown.run(blueprintTypeId);
    }
  });
}