const EVEREF_BLUEPRINT_BASE = "https://ref-data.everef.net/blueprints/";

export type EverefMaterialLine = { type_id: number; quantity: number };

export type EverefActivity = {
  time?: number;
  materials?: Record<string, EverefMaterialLine>;
  products?: Record<string, { type_id: number; quantity: number; probability?: number }>;
};

export type EverefBlueprint = {
  blueprint_type_id?: number;
  activities?: {
    manufacturing?: EverefActivity;
    reaction?: EverefActivity;
    research_material?: EverefActivity;
    research_time?: EverefActivity;
    copying?: { time?: number };
  };
};

export function materialLines(activity: EverefActivity | undefined): EverefMaterialLine[] {
  if (!activity?.materials) return [];
  return Object.values(activity.materials).filter((m) => m.type_id > 0 && m.quantity > 0);
}

/** Manufacturing product: prefer a single-unit output; invention may use probability. */
export function primaryProduct(activity: EverefActivity | undefined): { typeId: number; quantity: number } | null {
  if (!activity?.products) return null;
  const entries = Object.values(activity.products).filter((p) => p.type_id > 0);
  if (!entries.length) return null;
  const withProb = entries.filter((p) => p.probability != null && p.probability > 0 && p.probability < 1);
  if (withProb.length) {
    withProb.sort((a, b) => (b.probability ?? 0) - (a.probability ?? 0));
    const pick = withProb[0]!;
    return { typeId: pick.type_id, quantity: pick.quantity || 1 };
  }
  const singles = entries.filter((p) => (p.quantity || 1) === 1);
  const pool = singles.length ? singles : entries;
  pool.sort((a, b) => (a.quantity || 1) - (b.quantity || 1));
  const pick = pool[0]!;
  return { typeId: pick.type_id, quantity: pick.quantity || 1 };
}

export function productForBlueprint(
  data: EverefBlueprint,
  blueprintTypeId: number,
  productTypeId: number | null,
): { typeId: number; quantity: number } | null {
  const mfg = manufacturingActivity(data);
  if (!mfg) return null;
  if (productTypeId && mfg.products) {
    const hit = Object.values(mfg.products).find((p) => p.type_id === productTypeId);
    if (hit) return { typeId: productTypeId, quantity: hit.quantity || 1 };
  }
  return primaryProduct(mfg);
}

export async function fetchEverefBlueprint(blueprintTypeId: number): Promise<EverefBlueprint | null> {
  if (!Number.isSafeInteger(blueprintTypeId) || blueprintTypeId <= 0) return null;
  const res = await fetch(`${EVEREF_BLUEPRINT_BASE}${blueprintTypeId}`, { cache: "force-cache" });
  if (!res.ok) return null;
  return (await res.json()) as EverefBlueprint;
}

export function manufacturingActivity(data: EverefBlueprint): EverefActivity | null {
  return data.activities?.manufacturing ?? data.activities?.reaction ?? null;
}