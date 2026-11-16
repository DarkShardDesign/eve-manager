import { getDb } from "./store";
import { currentUserId } from "./user-context";
import { DEFAULT_TRADE_SETTINGS, type TradeSettings } from "./trade-shared";

export {
  DEFAULT_TRADE_REGION_IDS,
  DEFAULT_TRADE_SETTINGS,
  TRADE_HUBS,
  resolvedTradeRegionIds,
  syncMatchesFilters,
  tradeSyncHubStationsOnly,
  type TradeSettings,
} from "./trade-shared";

export function normalizeTradeSettings(raw: Partial<TradeSettings> | null | undefined): TradeSettings {
  if (!raw) return { ...DEFAULT_TRADE_SETTINGS, hubStationIds: [...DEFAULT_TRADE_SETTINGS.hubStationIds] };
  return {
    includeHighSec: raw.includeHighSec !== false,
    includeLowSec: Boolean(raw.includeLowSec),
    includeNullSec: Boolean(raw.includeNullSec),
    regionIds: Array.isArray(raw.regionIds)
      ? [...new Set(raw.regionIds.map(Number).filter((n) => Number.isFinite(n) && n > 0))]
      : [],
    hubStationIds: Array.isArray(raw.hubStationIds)
      ? [...new Set(raw.hubStationIds.map(Number).filter((n) => Number.isFinite(n) && n > 0))]
      : [...DEFAULT_TRADE_SETTINGS.hubStationIds],
    includeAllRegionSystems: Boolean(raw.includeAllRegionSystems),
  };
}

export function loadTradeSettings(): TradeSettings {
  const row = getDb()
    .prepare("SELECT settings_json AS json FROM trade_settings WHERE user_id = ?")
    .get(currentUserId()) as { json: string } | undefined;
  if (!row?.json) return normalizeTradeSettings(null);
  try {
    return normalizeTradeSettings(JSON.parse(row.json) as Partial<TradeSettings>);
  } catch {
    return normalizeTradeSettings(null);
  }
}

export function saveTradeSettings(settings: TradeSettings): TradeSettings {
  const normalized = normalizeTradeSettings(settings);
  getDb()
    .prepare(
      `INSERT INTO trade_settings (user_id, settings_json, updated_at)
       VALUES (?, ?, datetime('now'))
       ON CONFLICT(user_id) DO UPDATE SET settings_json = excluded.settings_json, updated_at = excluded.updated_at`,
    )
    .run(currentUserId(), JSON.stringify(normalized));
  return normalized;
}

export type SecurityBand = "high" | "low" | "null";

export function securityBand(security: number): SecurityBand {
  if (security >= 0.5) return "high";
  if (security > 0) return "low";
  return "null";
}

export function securityAllowed(security: number, settings: TradeSettings): boolean {
  const band = securityBand(security);
  if (band === "high") return settings.includeHighSec;
  if (band === "low") return settings.includeLowSec;
  return settings.includeNullSec;
}