import { fetchSystemSecurity } from "./esi";
import { getDb } from "./store";
import { mapPool } from "./esi";

export async function systemSecurityStatus(systemId: number): Promise<number | null> {
  if (!Number.isFinite(systemId) || systemId <= 0) return null;
  const row = getDb()
    .prepare("SELECT security FROM esi_systems WHERE system_id = ?")
    .get(systemId) as { security: number } | undefined;
  if (row && Number.isFinite(row.security)) return row.security;
  const sec = await fetchSystemSecurity(systemId);
  if (sec == null) return null;
  getDb()
    .prepare("INSERT INTO esi_systems (system_id, security) VALUES (?, ?) ON CONFLICT(system_id) DO UPDATE SET security = excluded.security")
    .run(systemId, sec);
  return sec;
}

export async function warmSystemSecurities(systemIds: number[]): Promise<void> {
  const unique = [...new Set(systemIds.filter((id) => Number.isFinite(id) && id > 0))];
  const db = getDb();
  const missing: number[] = [];
  for (const id of unique) {
    const hit = db.prepare("SELECT 1 AS ok FROM esi_systems WHERE system_id = ?").get(id);
    if (!hit) missing.push(id);
  }
  if (!missing.length) return;
  await mapPool(missing, 6, async (systemId) => {
    const sec = await fetchSystemSecurity(systemId);
    if (sec == null) return;
    db.prepare("INSERT INTO esi_systems (system_id, security) VALUES (?, ?) ON CONFLICT(system_id) DO UPDATE SET security = excluded.security").run(
      systemId,
      sec,
    );
  });
}