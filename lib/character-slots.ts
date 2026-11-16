import { getDb } from "./store";
import { currentUserId } from "./user-context";

/** Canonical Tranquility skill type IDs (see EveTrader / SDE). */
const SKILL_INTERPLANETARY_CONSOLIDATION = 2495;
const SKILL_MASS_PRODUCTION = 3387;
const SKILL_ADVANCED_MASS_PRODUCTION = 24625;
const SKILL_LABORATORY_OPERATION = 3406;
const SKILL_ADVANCED_LABORATORY_OPERATION = 24624;

const MANUFACTURING = 1;
const SCIENCE_ACTIVITIES = new Set([3, 4, 5, 7, 8]);

export type SlotUsage = {
  used: number;
  capacity: number;
};

function trainedLevel(characterId: number, skillTypeId: number): number {
  const row = getDb()
    .prepare(
      `SELECT trained_skill_level AS level
       FROM esi_skills
       WHERE user_id = ? AND character_id = ? AND skill_type_id = ?`,
    )
    .get(currentUserId(), characterId, skillTypeId) as { level: number } | undefined;
  const level = Math.round(row?.level ?? 0);
  if (!Number.isFinite(level)) return 0;
  return Math.min(5, Math.max(0, level));
}

export function colonySlotCapacity(characterId: number): number {
  return 1 + trainedLevel(characterId, SKILL_INTERPLANETARY_CONSOLIDATION);
}

export function manufacturingSlotCapacity(characterId: number): number {
  return (
    1 +
    trainedLevel(characterId, SKILL_MASS_PRODUCTION) +
    trainedLevel(characterId, SKILL_ADVANCED_MASS_PRODUCTION)
  );
}

export function scienceSlotCapacity(characterId: number): number {
  return (
    1 +
    trainedLevel(characterId, SKILL_LABORATORY_OPERATION) +
    trainedLevel(characterId, SKILL_ADVANCED_LABORATORY_OPERATION)
  );
}

function countActiveJobs(characterId: number, activityIds: number[] | Set<number>): number {
  const ids = [...activityIds];
  if (!ids.length) return 0;
  const placeholders = ids.map(() => "?").join(", ");
  const row = getDb()
    .prepare(
      `SELECT COUNT(DISTINCT job_id) AS n
       FROM esi_industry_jobs
       WHERE user_id = ?
         AND activity_id IN (${placeholders})
         AND status NOT IN ('cancelled', 'reverted', 'delivered')
         AND (
           (owner_kind = 'character' AND owner_id = ?)
           OR (owner_kind = 'corporation' AND installer_id = ?)
         )`,
    )
    .get(currentUserId(), ...ids, characterId, characterId) as { n: number } | undefined;
  return row?.n ?? 0;
}

function colonyCount(characterId: number): number {
  const row = getDb()
    .prepare(
      `SELECT COUNT(*) AS n FROM esi_pi_colonies WHERE user_id = ? AND character_id = ?`,
    )
    .get(currentUserId(), characterId) as { n: number } | undefined;
  return row?.n ?? 0;
}

function slotUsage(used: number, capacityFromSkill: number): SlotUsage {
  const capacity = Math.max(capacityFromSkill, used);
  return { used, capacity };
}

export function loadPlanetSlotUsage(characterId: number): SlotUsage {
  const used = colonyCount(characterId);
  return slotUsage(used, colonySlotCapacity(characterId));
}

export function loadIndustrySlotUsage(characterId: number): {
  manufacturing: SlotUsage;
  science: SlotUsage;
} {
  const mfgUsed = countActiveJobs(characterId, [MANUFACTURING]);
  const sciUsed = countActiveJobs(characterId, SCIENCE_ACTIVITIES);
  return {
    manufacturing: slotUsage(mfgUsed, manufacturingSlotCapacity(characterId)),
    science: slotUsage(sciUsed, scienceSlotCapacity(characterId)),
  };
}