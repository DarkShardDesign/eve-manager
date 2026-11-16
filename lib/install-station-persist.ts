const STORAGE_KEY = "industry-install-station";

export type PersistedInstallStation = { stationId: number; name: string };

export function loadPersistedInstallStation(): PersistedInstallStation | null {
  if (typeof sessionStorage === "undefined") return null;
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedInstallStation;
    if (!Number.isFinite(parsed.stationId) || parsed.stationId <= 0) return null;
    return { stationId: parsed.stationId, name: String(parsed.name ?? "") };
  } catch {
    return null;
  }
}

export function savePersistedInstallStation(row: PersistedInstallStation | null): void {
  if (typeof sessionStorage === "undefined") return;
  try {
    if (!row) sessionStorage.removeItem(STORAGE_KEY);
    else sessionStorage.setItem(STORAGE_KEY, JSON.stringify(row));
  } catch {
    /* ignore */
  }
}