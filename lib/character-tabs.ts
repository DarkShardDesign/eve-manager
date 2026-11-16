import { loadCharacterAssetTree } from "./asset-tree";
import { loadPlanetSlotUsage } from "./character-slots";
import { loadCharacterIndustryTab } from "./industry-jobs";
import {
  facilityIsFull,
  loadPlanetStorageFacilities,
  planetExtractorState,
  storageAlertLabel,
} from "./pi-planet";
import { getDb, typeName } from "./store";
import type {
  AssetTreeNode,
  CharacterPlanetCard,
  CharacterSheetTabs,
  CharacterSkillGroup,
  SkillPlanTab,
} from "./types";
import { currentUserId } from "./user-context";
import type { CharacterQueueRow, CharacterSkillRow, SkillTrainingStatus } from "./types";
import { duration } from "./format";

export function loadCharacterTabs(
  characterId: number,
  queue: CharacterQueueRow[],
  trainingStatus: SkillTrainingStatus,
  planEndsAt: string | null,
): CharacterSheetTabs {
  return {
    skills: loadSkillsByGroup(characterId),
    skillPlan: buildSkillPlanTab(queue, trainingStatus, planEndsAt),
    planets: { colonies: loadPlanets(characterId), slots: loadPlanetSlotUsage(characterId) },
    industry: loadCharacterIndustryTab(characterId),
    assets: loadCharacterAssetTree(characterId),
  };
}

function loadSkillsByGroup(characterId: number): CharacterSkillGroup[] {
  const rows = getDb()
    .prepare(
      `SELECT s.skill_type_id AS typeId,
              COALESCE(m.name, t.name, 'Skill ' || s.skill_type_id) AS name,
              COALESCE(NULLIF(m.group_name, ''), 'Other') AS groupName,
              s.trained_skill_level AS level, s.active_skill_level AS activeLevel,
              s.skillpoints_in_skill AS skillpoints
       FROM esi_skills s
       LEFT JOIN type_meta m ON m.type_id = s.skill_type_id
       LEFT JOIN type_names t ON t.type_id = s.skill_type_id
       WHERE s.user_id = ? AND s.character_id = ? AND s.trained_skill_level > 0
       ORDER BY groupName, name`,
    )
    .all(currentUserId(), characterId) as (CharacterSkillRow & { groupName: string })[];

  const map = new Map<string, CharacterSkillRow[]>();
  for (const row of rows) {
    const g = row.groupName || "Other";
    const skill = {
      typeId: row.typeId,
      name: row.name,
      level: row.level,
      activeLevel: row.activeLevel,
      skillpoints: row.skillpoints,
    };
    const list = map.get(g);
    if (list) list.push(skill);
    else map.set(g, [skill]);
  }
  return [...map.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([groupName, skills]) => ({ groupName, skills }));
}

function buildSkillPlanTab(
  queue: CharacterQueueRow[],
  trainingStatus: SkillTrainingStatus,
  planEndsAt: string | null,
): SkillPlanTab {
  const now = Date.now();
  let planRemainingSeconds: number | null = null;
  if (planEndsAt) {
    const ms = Date.parse(planEndsAt);
    if (Number.isFinite(ms)) planRemainingSeconds = Math.max(0, (ms - now) / 1000);
  }
  const current = queue.find((q) => q.trainingNow) ?? queue[0];
  return {
    trainingStatus,
    planEndsAt,
    planRemainingLabel: planRemainingSeconds != null ? duration(planRemainingSeconds) : "—",
    currentSkill: current?.name ?? null,
    currentLevel: current?.finishedLevel ?? null,
    currentEndsAt: current?.finishDate ?? null,
    queue,
  };
}

function loadPlanets(characterId: number): CharacterPlanetCard[] {
  const colonies = getDb()
    .prepare(
      `SELECT planet_id AS planetId, planet_name AS planetName, planet_type AS planetType,
              solar_system_id AS solarSystemId, system_name AS systemName,
              upgrade_level AS upgradeLevel, num_pins AS numPins, last_update AS lastUpdate,
              extractor_count AS extractorCount, extractor_expires_at AS extractorExpiresAt,
              factory_count AS factoryCount, layout_synced_at AS layoutSyncedAt
       FROM esi_pi_colonies
       WHERE user_id = ? AND character_id = ?
       ORDER BY system_name, planet_name, planet_id`,
    )
    .all(currentUserId(), characterId) as unknown as Omit<CharacterPlanetCard, "storage">[];

  const storageStmt = getDb().prepare(
    `SELECT type_id AS typeId, SUM(quantity) AS quantity
     FROM esi_pi_pin_items
     WHERE user_id = ? AND character_id = ? AND planet_id = ?
     GROUP BY type_id
     HAVING quantity > 0
     ORDER BY quantity DESC`,
  );

  const cards = colonies.map((colony) => {
    const storage = storageStmt.all(currentUserId(), characterId, colony.planetId) as {
      typeId: number;
      quantity: number;
    }[];
    const layoutSynced = Boolean(colony.layoutSyncedAt);
    const extractor = planetExtractorState(
      colony.extractorCount,
      colony.extractorExpiresAt,
      layoutSynced,
    );
    const facilities = loadPlanetStorageFacilities(characterId, colony.planetId);
    const storageAlert = storageAlertLabel(facilities);
    const storageFull = facilities.some((f) => facilityIsFull(f.usedM3, f.capacityM3));
    return {
      ...colony,
      needsRestart: extractor.needsRestart,
      extractorStatus: extractor.label,
      storageFull,
      storageAlert,
      storage: storage.map((s) => ({ typeId: s.typeId, name: typeName(s.typeId), quantity: s.quantity })),
    };
  });

  return cards.sort((a, b) => {
    const score = (p: CharacterPlanetCard) =>
      (p.needsRestart ? 0 : 2) + (p.storageFull ? 0 : 1);
    return score(a) - score(b) || (a.systemName || "").localeCompare(b.systemName || "") || a.planetName.localeCompare(b.planetName);
  });
}

export type { AssetTreeNode };