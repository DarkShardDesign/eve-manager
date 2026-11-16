import { loadCorporationTabs } from "./corporation-tabs";
import { listCorporationRoster } from "./corp-identity";
import { getDb } from "./store";
import type { CorporationSheetPayload } from "./types";
import { currentUserId } from "./user-context";

export function loadCorporationSheet(corporationId: number): CorporationSheetPayload | null {
  const roster = listCorporationRoster();
  const summary = roster.find((c) => c.corporationId === corporationId);
  if (!summary) return null;

  return {
    corporationId,
    name: summary.name,
    ticker: summary.ticker,
    memberCount: summary.memberCount,
    allianceId: summary.allianceId,
    allianceName: summary.allianceName,
    lastSyncAt: summary.lastSyncAt,
    linkedCharacters: summary.linkedCharacters,
    tabs: loadCorporationTabs(corporationId),
  };
}

export function corporationExists(corporationId: number): boolean {
  const row = getDb()
    .prepare(
      `SELECT 1 AS ok FROM eve_characters WHERE user_id = ? AND corporation_id = ? LIMIT 1`,
    )
    .get(currentUserId(), corporationId) as { ok: number } | undefined;
  return Boolean(row?.ok);
}