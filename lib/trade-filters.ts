import { getDb } from "./store";
import { tradeSyncHubStationsOnly, type TradeSettings } from "./trade-shared";
import { securityAllowed } from "./trade-settings";

export function locationAllowed(locationId: number, settings: TradeSettings): boolean {
  if (!tradeSyncHubStationsOnly(settings)) return true;
  return settings.hubStationIds.includes(locationId);
}

export function systemPassesSecurity(systemId: number, settings: TradeSettings): boolean {
  const secRow = getDb()
    .prepare("SELECT security FROM esi_systems WHERE system_id = ?")
    .get(systemId) as { security: number } | undefined;
  const sec = secRow?.security;
  if (sec == null || !Number.isFinite(sec)) return settings.includeHighSec;
  return securityAllowed(sec, settings);
}

export function locationPassesFilters(
  locationId: number,
  systemId: number,
  settings: TradeSettings,
): boolean {
  if (!locationAllowed(locationId, settings)) return false;
  return systemPassesSecurity(systemId, settings);
}