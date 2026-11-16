import { formatCorporationRolesSummary } from "./corp-roles";
import { getDb, typeName } from "./store";
import type { EveAccountSummary, SkillTrainingStatus } from "./types";
import { currentUserId } from "./user-context";

export type CharacterTrainingPreview = {
  trainingStatus: SkillTrainingStatus;
  currentSkill: string | null;
  currentLevel: number | null;
};

export function trainingPreviewForCharacter(characterId: number, now = Date.now()): CharacterTrainingPreview {
  const rows = getDb()
    .prepare(
      `SELECT queue_position AS position, skill_type_id AS typeId, finished_level AS finishedLevel,
              start_date AS startDate, finish_date AS finishDate
       FROM esi_skill_queue
       WHERE user_id = ? AND character_id = ?
       ORDER BY queue_position`,
    )
    .all(currentUserId(), characterId) as {
    position: number;
    typeId: number;
    finishedLevel: number;
    startDate: string | null;
    finishDate: string | null;
  }[];

  const live = rows.filter((item) => {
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

  return {
    trainingStatus: training ? "training" : "idle",
    currentSkill: current ? typeName(current.typeId) : null,
    currentLevel: current?.finishedLevel ?? null,
  };
}

export function enrichRosterAccounts(accounts: EveAccountSummary[]): EveAccountSummary[] {
  return accounts.map((account) => ({
    ...account,
    characters: account.characters.map((c) => ({
      ...c,
      ...trainingPreviewForCharacter(c.characterId),
      corporationRoles: formatCorporationRolesSummary(c.corpRolesJson ?? null),
      corpTitle: c.corpTitle ?? null,
    })),
  }));
}