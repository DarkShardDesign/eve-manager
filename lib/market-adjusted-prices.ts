import { esiFetch } from "./esi";
import { getDb } from "./store";

const STALE_MS = 24 * 60 * 60 * 1000;

type AdjustedPriceRow = { adjusted_price?: number; type_id?: number };

/** CCP adjusted prices used for industry EIV (ESI /markets/prices/). */
export async function ensureMarketAdjustedPrices(): Promise<void> {
  const db = getDb();
  const meta = db.prepare("SELECT fetched_at AS at FROM market_adjusted_prices_meta WHERE id = 1").get() as
    | { at: string }
    | undefined;
  if (meta?.at) {
    const age = Date.now() - Date.parse(meta.at);
    if (Number.isFinite(age) && age >= 0 && age < STALE_MS) return;
  }
  const res = await esiFetch("/markets/prices/");
  if (!res.ok) return;
  const rows = (await res.json()) as AdjustedPriceRow[];
  if (!Array.isArray(rows)) return;
  db.exec("BEGIN");
  try {
    const ins = db.prepare(
      "INSERT INTO market_adjusted_prices (type_id, adjusted_price) VALUES (?, ?) ON CONFLICT(type_id) DO UPDATE SET adjusted_price = excluded.adjusted_price",
    );
    for (const r of rows) {
      const typeId = r.type_id;
      const price = r.adjusted_price;
      if (typeId == null || !Number.isFinite(typeId) || typeId <= 0 || price == null || !Number.isFinite(price) || price < 0)
        continue;
      ins.run(typeId, price);
    }
    db.prepare(
      `INSERT INTO market_adjusted_prices_meta (id, fetched_at) VALUES (1, ?)
       ON CONFLICT(id) DO UPDATE SET fetched_at = excluded.fetched_at`,
    ).run(new Date().toISOString());
    db.exec("COMMIT");
  } catch {
    db.exec("ROLLBACK");
  }
}

export function adjustedPriceForType(typeId: number): number | null {
  const row = getDb()
    .prepare("SELECT adjusted_price AS p FROM market_adjusted_prices WHERE type_id = ?")
    .get(typeId) as { p: number } | undefined;
  const p = row?.p;
  return p != null && Number.isFinite(p) && p >= 0 ? p : null;
}