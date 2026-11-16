import { loadIndustrySlotUsage } from "./character-slots";
import { getDb, typeName } from "./store";
import type { CharacterIndustryJob, CharacterIndustryTab } from "./types";
import { currentUserId } from "./user-context";

const ACTIVITIES: Record<number, string> = {
  1: "Manufacturing",
  3: "TE research",
  4: "ME research",
  5: "Copying",
  7: "Reverse engineering",
  8: "Invention",
  9: "Reaction",
  11: "Reaction",
};

const RESEARCH_ACTIVITIES = new Set([3, 4, 5, 7, 8]);

function locationNameForJob(stationId: number | null, facilityId: number | null): string {
  const id = stationId || facilityId;
  if (!id) return "—";
  const cached = getDb().prepare("SELECT name FROM esi_place_names WHERE place_id = ?").get(String(id)) as
    | { name: string }
    | undefined;
  return cached?.name ?? String(id);
}

export function loadCharacterIndustryTab(characterId: number): CharacterIndustryTab {
  const rows = getDb()
    .prepare(
      `SELECT job_id AS jobId, owner_kind AS ownerKind, activity_id AS activityId, blueprint_type_id AS blueprintTypeId,
              product_type_id AS productTypeId, runs, status, start_date AS startDate, end_date AS endDate,
              cost, facility_id AS facilityId, station_id AS stationId, installer_id AS installerId
       FROM esi_industry_jobs
       WHERE user_id = ? AND (
         (owner_kind = 'character' AND owner_id = ?)
         OR (owner_kind = 'corporation' AND installer_id = ?)
       )
       ORDER BY end_date`,
    )
    .all(currentUserId(), characterId, characterId) as Omit<
      CharacterIndustryJob,
      "activity" | "blueprintName" | "productName" | "locationName" | "ownerLabel"
    >[];

  const mapped = rows.map((row) => ({
    ...row,
    ownerLabel: row.ownerKind === "corporation" ? "Corporation" : "Character",
    activity: ACTIVITIES[row.activityId] ?? `Activity ${row.activityId}`,
    blueprintName: row.blueprintTypeId ? typeName(row.blueprintTypeId) : "—",
    productName: row.productTypeId ? typeName(row.productTypeId) : "—",
    locationName: locationNameForJob(row.stationId, row.facilityId),
  }));

  const slots = loadIndustrySlotUsage(characterId);
  return {
    production: mapped.filter((j) => !RESEARCH_ACTIVITIES.has(j.activityId)),
    research: mapped.filter((j) => RESEARCH_ACTIVITIES.has(j.activityId)),
    slots,
  };
}