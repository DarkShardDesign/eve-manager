import type { EsiRoles } from "./esi";
import type { StoredCharacter } from "./eve-identity";

/** ESI roles that satisfy most corporation management endpoints (assets, BPOs, divisions, …). */
const SENSITIVE_CORP_ROLES = new Set([
  "Director",
  "Station_Manager",
  "Factory_Manager",
  "Accountant",
]);

export function parseCorporationRoles(rolesJson: string | null | undefined): string[] {
  if (!rolesJson?.trim()) return [];
  try {
    const roles = JSON.parse(rolesJson) as unknown;
    if (!Array.isArray(roles)) return [];
    return roles.filter((r): r is string => typeof r === "string" && r.length > 0);
  } catch {
    return [];
  }
}

export function characterHasSensitiveCorpRole(character: StoredCharacter): boolean {
  const roles = parseCorporationRoles(character.corpRolesJson);
  return roles.some((r) => SENSITIVE_CORP_ROLES.has(r));
}

export function characterIsDirector(character: StoredCharacter): boolean {
  return parseCorporationRoles(character.corpRolesJson).includes("Director");
}

export function mergeCorporationRoles(data: EsiRoles): string[] {
  const all = [
    ...(data.roles ?? []),
    ...(data.roles_at_hq ?? []),
    ...(data.roles_at_base ?? []),
    ...(data.roles_at_other ?? []),
  ];
  return [...new Set(all.filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

export function humanizeEveRole(role: string): string {
  return role
    .split("_")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : part))
    .join(" ");
}

export function formatCorporationRolesSummary(rolesJson: string | null | undefined): string | null {
  const roles = parseCorporationRoles(rolesJson);
  if (!roles.length) return null;
  return roles.map((r) => humanizeEveRole(r)).join(" · ");
}