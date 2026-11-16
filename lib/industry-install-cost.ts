import { materialLines, type EverefActivity } from "./everef-blueprint";
import { esiFetch } from "./esi";
import { adjustedPriceForType, ensureMarketAdjustedPrices } from "./market-adjusted-prices";
import { manufacturingCostIndexForSystem } from "./industry-system-indices";
import { getDb } from "./store";
import { idFitsEsiInt32 } from "./esi";

/** NPC-owned station facility tax (fraction of EIV). */
export const NPC_STATION_FACILITY_TAX = 0.1;
/** SCC surcharge on all jobs (fraction of EIV). */
export const SCC_SURCHARGE = 0.04;

export function estimatedItemValueIsk(mfg: EverefActivity): number | null {
  let sum = 0;
  for (const line of materialLines(mfg)) {
    const adj = adjustedPriceForType(line.type_id);
    if (adj == null) return null;
    sum += line.quantity * adj;
  }
  return sum > 0 ? sum : 0;
}

/**
 * NPC station install fee per manufacturing run (EIV at ME 0, before material bonuses).
 * total = floor(EIV × mfg index) + floor(EIV × (facility tax + SCC)).
 */
export function npcInstallCostFromEiv(eiv: number, manufacturingIndex: number): number {
  if (!Number.isFinite(eiv) || eiv <= 0 || !Number.isFinite(manufacturingIndex) || manufacturingIndex < 0) return 0;
  const gross = Math.floor(eiv * manufacturingIndex);
  const tax = Math.floor(eiv * (NPC_STATION_FACILITY_TAX + SCC_SURCHARGE));
  return gross + tax;
}

export async function solarSystemForStation(stationId: number): Promise<number | null> {
  if (!Number.isFinite(stationId) || stationId <= 0 || !idFitsEsiInt32(stationId)) return null;
  const db = getDb();
  const cached = db.prepare("SELECT system_id AS sid FROM esi_station_systems WHERE station_id = ?").get(stationId) as
    | { sid: number }
    | undefined;
  if (cached?.sid) return cached.sid;
  const res = await esiFetch(`/universe/stations/${stationId}/`);
  if (!res.ok) return null;
  const st = (await res.json()) as { system_id?: number };
  const sid = st.system_id;
  if (sid == null || !Number.isFinite(sid) || sid <= 0) return null;
  db.prepare(
    `INSERT INTO esi_station_systems (station_id, system_id, updated_at)
     VALUES (?, ?, datetime('now'))
     ON CONFLICT(station_id) DO UPDATE SET system_id = excluded.system_id, updated_at = excluded.updated_at`,
  ).run(stationId, sid);
  return sid;
}

export type InstallCostResult = {
  installationCostPerRun: number | null;
  eiv: number | null;
  manufacturingIndex: number | null;
  systemId: number | null;
  stationId: number | null;
  complete: boolean;
};

export async function npcInstallCostPerRun(
  mfg: EverefActivity,
  stationId: number | null | undefined,
): Promise<InstallCostResult> {
  const empty: InstallCostResult = {
    installationCostPerRun: null,
    eiv: null,
    manufacturingIndex: null,
    systemId: null,
    stationId: stationId ?? null,
    complete: false,
  };
  if (!stationId || stationId <= 0) return empty;
  if (!idFitsEsiInt32(stationId)) {
    return { ...empty, complete: false };
  }
  await ensureMarketAdjustedPrices();
  const eiv = estimatedItemValueIsk(mfg);
  if (eiv == null) return empty;
  const systemId = await solarSystemForStation(stationId);
  if (!systemId) return { ...empty, eiv, complete: false };
  const manufacturingIndex = await manufacturingCostIndexForSystem(systemId);
  if (manufacturingIndex == null) return { ...empty, eiv, systemId, complete: false };
  const installationCostPerRun = npcInstallCostFromEiv(eiv, manufacturingIndex);
  return {
    installationCostPerRun,
    eiv,
    manufacturingIndex,
    systemId,
    stationId,
    complete: true,
  };
}