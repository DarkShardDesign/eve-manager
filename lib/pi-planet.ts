import { getDb } from "./store";
import { currentUserId } from "./user-context";

export type PlanetExtractorState =
  | { needsRestart: true; label: string }
  | { needsRestart: false; label: string; kind: "time" | "ok" | "unknown" };

export function planetExtractorState(
  extractorCount: number,
  extractorExpiresAt: string | null,
  layoutSynced: boolean,
  now = Date.now(),
): PlanetExtractorState {
  if (extractorCount <= 0) {
    return { needsRestart: false, label: "No extractors", kind: "ok" };
  }
  if (!layoutSynced) {
    return { needsRestart: false, label: "Sync for timers", kind: "unknown" };
  }
  if (!extractorExpiresAt) {
    return { needsRestart: true, label: "Needs restart" };
  }
  const ms = Date.parse(extractorExpiresAt) - now;
  if (!Number.isFinite(ms) || ms <= 0) {
    return { needsRestart: true, label: "Needs restart" };
  }
  return { needsRestart: false, label: formatDuration(ms), kind: "time" };
}

export function colonyLayoutFromPins(
  pins: { extractor_details?: unknown; schematic_id?: number | null; factory_details?: { schematic_id?: number } | null; expiry_time?: string }[],
) {
  const extractors = pins.filter((pin) => pin.extractor_details);
  const factories = pins.filter(
    (pin) => !pin.extractor_details && (pin.schematic_id || pin.factory_details?.schematic_id),
  );
  const times = extractors
    .map((pin) => (pin.expiry_time ? Date.parse(pin.expiry_time) : NaN))
    .filter((n) => Number.isFinite(n));
  return {
    extractorCount: extractors.length,
    extractorExpiresAt: times.length ? new Date(Math.max(...times)).toISOString() : null,
    factoryCount: factories.length,
  };
}

export type PiStorageFacility = {
  pinId: string;
  kind: "launchpad" | "storage";
  usedM3: number;
  capacityM3: number;
  remainingM3: number;
};

const STORAGE_FULL_RATIO = 0.95;

export function piFacilityKind(groupName: string): PiStorageFacility["kind"] | null {
  if (groupName === "Spaceports") return "launchpad";
  if (groupName === "Storage Facilities") return "storage";
  return null;
}

export function defaultFacilityCapacityM3(kind: PiStorageFacility["kind"]): number {
  return kind === "launchpad" ? 10000 : 12000;
}

export function facilityIsFull(usedM3: number, capacityM3: number): boolean {
  if (capacityM3 <= 0) return false;
  return usedM3 >= capacityM3 * STORAGE_FULL_RATIO;
}

export function loadPlanetStorageFacilities(characterId: number, planetId: number): PiStorageFacility[] {
  const db = getDb();
  const userId = currentUserId();
  const pins = db
    .prepare(
      `SELECT p.pin_id AS pinId, p.type_id AS typeId, COALESCE(t.group_name, '') AS groupName,
              COALESCE(t.capacity_m3, 0) AS capacityM3
       FROM esi_pi_pins p
       LEFT JOIN type_meta t ON t.type_id = p.type_id
       WHERE p.user_id = ? AND p.character_id = ? AND p.planet_id = ?`,
    )
    .all(userId, characterId, planetId) as {
    pinId: string;
    typeId: number;
    groupName: string;
    capacityM3: number;
  }[];

  const items = db
    .prepare(
      `SELECT i.pin_id AS pinId, i.quantity, COALESCE(t.volume_m3, 0) AS volumeM3
       FROM esi_pi_pin_items i
       LEFT JOIN type_meta t ON t.type_id = i.type_id
       WHERE i.user_id = ? AND i.character_id = ? AND i.planet_id = ?`,
    )
    .all(userId, characterId, planetId) as { pinId: string; quantity: number; volumeM3: number }[];

  const usedByPin = new Map<string, number>();
  for (const item of items) {
    usedByPin.set(item.pinId, (usedByPin.get(item.pinId) ?? 0) + item.quantity * item.volumeM3);
  }

  const out: PiStorageFacility[] = [];
  for (const pin of pins) {
    const kind = piFacilityKind(pin.groupName);
    if (!kind) continue;
    const capacityM3 = pin.capacityM3 > 0 ? pin.capacityM3 : defaultFacilityCapacityM3(kind);
    const usedM3 = usedByPin.get(pin.pinId) ?? 0;
    out.push({
      pinId: pin.pinId,
      kind,
      usedM3,
      capacityM3,
      remainingM3: Math.max(0, capacityM3 - usedM3),
    });
  }
  return out;
}

export function storageAlertLabel(facilities: PiStorageFacility[]): string | null {
  const full = facilities.filter((f) => facilityIsFull(f.usedM3, f.capacityM3));
  if (!full.length) return null;
  const kinds = new Set(full.map((f) => f.kind));
  if (kinds.has("launchpad") && kinds.has("storage")) return "Storage & launchpad full";
  if (kinds.has("launchpad")) return "Launchpad full";
  return "Storage full";
}

export function ensurePiFacilityCapacityDefaults(): void {
  const db = getDb();
  db.prepare(
    "UPDATE type_meta SET capacity_m3 = 10000 WHERE group_name = 'Spaceports' AND capacity_m3 = 0",
  ).run();
  db.prepare(
    "UPDATE type_meta SET capacity_m3 = 12000 WHERE group_name = 'Storage Facilities' AND capacity_m3 = 0",
  ).run();
}

function formatDuration(ms: number): string {
  const sec = Math.floor(ms / 1000);
  const days = Math.floor(sec / 86400);
  const hours = Math.floor((sec % 86400) / 3600);
  const mins = Math.floor((sec % 3600) / 60);
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}