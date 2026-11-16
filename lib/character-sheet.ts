import { formatCorporationRolesSummary } from "./corp-roles";
import { loadCharacterTabs } from "./character-tabs";
import { loadCharacter } from "./eve-identity";
import { getDb, typeName } from "./store";
import type { CharacterSheetPayload, CharacterSkillRow, CharacterQueueRow, SkillTrainingStatus } from "./types";
import { currentUserId } from "./user-context";

export function loadCharacterSheet(characterId: number): CharacterSheetPayload | null {
  const character = loadCharacter(characterId);
  if (!character) return null;

  const now = Date.now();
  const skills = loadSkills(characterId);
  const queue = loadQueue(characterId, now);
  const live = queue.filter((item) => {
    if (!item.finishDate) return true;
    const end = Date.parse(item.finishDate);
    return !Number.isFinite(end) || end > now;
  });
  const current = live[0] ?? null;
  const training = Boolean(
    current?.startDate &&
      current.finishDate &&
      Date.parse(current.startDate) <= now &&
      Date.parse(current.finishDate) > now,
  );
  const planEnd = live
    .map((item) => (item.finishDate ? Date.parse(item.finishDate) : NaN))
    .filter((n) => Number.isFinite(n))
    .sort((a, b) => b - a)[0];

  const trainingStatus: SkillTrainingStatus = training ? "training" : "idle";

  return {
    characterId,
    name: character.name,
    corporationId: character.corporationId,
    corporationName: character.corporationName,
    corporationTicker: character.corporationTicker,
    corporationTitle: character.corpTitle,
    corporationRoles: formatCorporationRolesSummary(character.corpRolesJson),
    walletIsk: character.walletIsk,
    totalSp: character.totalSp,
    unallocatedSp: character.unallocatedSp,
    lastSyncAt: character.lastSyncAt,
    trainingStatus,
    currentSkill: current?.name ?? null,
    currentLevel: current?.finishedLevel ?? null,
    currentEndsAt: current?.finishDate ?? null,
    planEndsAt: Number.isFinite(planEnd) ? new Date(planEnd).toISOString() : null,
    skills,
    queue,
    tabs: loadCharacterTabs(
      characterId,
      queue,
      trainingStatus,
      Number.isFinite(planEnd) ? new Date(planEnd).toISOString() : null,
    ),
  };
}

function loadSkills(characterId: number): CharacterSkillRow[] {
  const rows = getDb()
    .prepare(
      `SELECT skill_type_id AS typeId, trained_skill_level AS level, active_skill_level AS activeLevel,
              skillpoints_in_skill AS skillpoints
       FROM esi_skills
       WHERE user_id = ? AND character_id = ? AND trained_skill_level > 0
       ORDER BY trained_skill_level DESC, skillpoints_in_skill DESC`,
    )
    .all(currentUserId(), characterId) as CharacterSkillRow[];
  return rows.map((r) => ({ ...r, name: typeName(r.typeId) }));
}

function loadQueue(characterId: number, now: number): CharacterQueueRow[] {
  const rows = getDb()
    .prepare(
      `SELECT queue_position AS position, skill_type_id AS typeId, finished_level AS finishedLevel,
              start_date AS startDate, finish_date AS finishDate
       FROM esi_skill_queue
       WHERE user_id = ? AND character_id = ?
       ORDER BY queue_position`,
    )
    .all(currentUserId(), characterId) as Omit<CharacterQueueRow, "name" | "trainingNow">[];
  return rows.map((r) => {
      const trainingNow = Boolean(
        r.startDate &&
          r.finishDate &&
          Date.parse(r.startDate) <= now &&
          Date.parse(r.finishDate) > now,
      );
    return {
      ...r,
      name: typeName(r.typeId),
      trainingNow,
    };
  });
}