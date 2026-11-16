import { esiFetch } from "./esi";
import { getDb } from "./store";

const STALE_MS = 6 * 60 * 60 * 1000;

type IndustrySystemRow = {
  solar_system_id: number;
  cost_indices: { activity: string; cost_index: number }[];
};

async function refreshAllSystemIndices(): Promise<void> {
  const res = await esiFetch("/industry/systems/");
  if (!res.ok) return;
  const rows = (await res.json()) as IndustrySystemRow[];
  if (!Array.isArray(rows)) return;
  const db = getDb();
  db.exec("BEGIN");
  try {
    const ins = db.prepare(
      `INSERT INTO esi_industry_system_indices (system_id, manufacturing_index, fetched_at)
       VALUES (?, ?, ?)
       ON CONFLICT(system_id) DO UPDATE SET
         manufacturing_index = excluded.manufacturing_index,
         fetched_at = excluded.fetched_at`,
    );
    const at = new Date().toISOString();
    for (const sys of rows) {
      const sid = sys.solar_system_id;
      if (!Number.isFinite(sid) || sid <= 0) continue;
      const mfg = sys.cost_indices?.find((c) => c.activity === "manufacturing");
      const idx = mfg?.cost_index;
      if (!Number.isFinite(idx) || idx == null || idx < 0) continue;
      ins.run(sid, idx, at);
    }
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
  }
}

/** Manufacturing activity cost index for a solar system (includes station modifiers in that system). */
export async function manufacturingCostIndexForSystem(systemId: number): Promise<number | null> {
  if (!Number.isFinite(systemId) || systemId <= 0) return null;
  const db = getDb();
  const row = db
    .prepare("SELECT manufacturing_index AS idx, fetched_at AS at FROM esi_industry_system_indices WHERE system_id = ?")
    .get(systemId) as { idx: number; at: string } | undefined;
  let stale = true;
  if (row?.at) {
    const age = Date.now() - Date.parse(row.at);
    stale = !Number.isFinite(age) || age < 0 || age >= STALE_MS;
  }
  if (!row || stale) await refreshAllSystemIndices();
  const after = db
    .prepare("SELECT manufacturing_index AS idx FROM esi_industry_system_indices WHERE system_id = ?")
    .get(systemId) as { idx: number } | undefined;
  const idx = after?.idx;
  return idx != null && Number.isFinite(idx) && idx >= 0 ? idx : null;
}