export type EsiAuthStatus = {
  configured: boolean;
  callbackUrl: string;
  characterId: number | null;
  characterName: string | null;
  corporationId: number | null;
  corporationName: string | null;
  corporationTicker: string | null;
  lastSyncAt: string | null;
  accounts: EveAccountSummary[];
};

export type EveAccountSummary = {
  id: number;
  name: string;
  characters: EveCharacterSummary[];
};

export type EveCharacterSummary = {
  characterId: number;
  name: string;
  corporationId: number | null;
  corporationName: string | null;
  corporationTicker: string | null;
  lastSyncAt: string | null;
  walletIsk: number | null;
  totalSp: number | null;
  corpRolesJson?: string | null;
  corpTitle?: string | null;
  corporationRoles?: string | null;
  trainingStatus?: SkillTrainingStatus;
  currentSkill?: string | null;
  currentLevel?: number | null;
};

export type SkillTrainingStatus = "training" | "idle";

export type CharacterSkillRow = {
  typeId: number;
  name: string;
  level: number;
  activeLevel: number;
  skillpoints: number;
};

export type CharacterQueueRow = {
  position: number;
  typeId: number;
  name: string;
  finishedLevel: number;
  startDate: string | null;
  finishDate: string | null;
  trainingNow: boolean;
};

export type AssetTreeNode = {
  id: string;
  name: string;
  kind: "location" | "division" | "group" | "ship" | "container" | "hold" | "stack";
  quantity: number | null;
  children: AssetTreeNode[];
};

export type CharacterSkillGroup = {
  groupName: string;
  skills: CharacterSkillRow[];
};

export type SkillPlanTab = {
  trainingStatus: SkillTrainingStatus;
  planEndsAt: string | null;
  planRemainingLabel: string;
  currentSkill: string | null;
  currentLevel: number | null;
  currentEndsAt: string | null;
  queue: CharacterQueueRow[];
};

export type PlanetStorageRow = { typeId: number; name: string; quantity: number };

export type CharacterPlanetCard = {
  planetId: number;
  planetName: string;
  planetType: string;
  solarSystemId: number | null;
  systemName: string;
  upgradeLevel: number;
  numPins: number;
  lastUpdate: string | null;
  extractorCount: number;
  extractorExpiresAt: string | null;
  factoryCount: number;
  layoutSyncedAt: string | null;
  needsRestart: boolean;
  extractorStatus: string;
  storageFull: boolean;
  storageAlert: string | null;
  storage: PlanetStorageRow[];
};

export type CharacterIndustryJob = {
  jobId: number;
  ownerKind: string;
  ownerLabel: string;
  installerId: number | null;
  activityId: number;
  activity: string;
  blueprintTypeId: number | null;
  blueprintName: string;
  productTypeId: number | null;
  productName: string;
  runs: number;
  status: string;
  startDate: string | null;
  endDate: string | null;
  cost: number | null;
  facilityId: number | null;
  stationId: number | null;
  locationName: string;
};

export type SlotUsage = { used: number; capacity: number };

export type CharacterPlanetsTab = {
  colonies: CharacterPlanetCard[];
  slots: SlotUsage;
};

export type CharacterIndustryTab = {
  production: CharacterIndustryJob[];
  research: CharacterIndustryJob[];
  slots: {
    manufacturing: SlotUsage;
    science: SlotUsage;
  };
};

export type CharacterSheetTabs = {
  skills: CharacterSkillGroup[];
  skillPlan: SkillPlanTab;
  planets: CharacterPlanetsTab;
  industry: CharacterIndustryTab;
  assets: AssetTreeNode[];
};

export type CharacterSheetPayload = {
  characterId: number;
  name: string;
  corporationId: number | null;
  corporationName: string | null;
  corporationTicker: string | null;
  corporationTitle: string | null;
  corporationRoles: string | null;
  walletIsk: number | null;
  totalSp: number | null;
  unallocatedSp: number | null;
  lastSyncAt: string | null;
  trainingStatus: SkillTrainingStatus;
  currentSkill: string | null;
  currentLevel: number | null;
  currentEndsAt: string | null;
  planEndsAt: string | null;
  skills: CharacterSkillRow[];
  queue: CharacterQueueRow[];
  tabs: CharacterSheetTabs;
};

export type CorporationSummary = {
  corporationId: number;
  name: string;
  ticker: string;
  memberCount: number | null;
  allianceId: number | null;
  allianceName: string | null;
  lastSyncAt: string | null;
  linkedCharacters: number;
};

export type CorpWalletRow = { division: number; balance: number; label: string };

export type CorpBlueprintRow = {
  itemId: string;
  typeId: number;
  typeName: string;
  kind: string;
  locationId: string;
  locationName: string;
  locationFlag: string;
  quantity: number;
  runs: number;
  materialEfficiency: number;
  timeEfficiency: number;
};

export type CorpMemberRow = {
  characterId: number;
  name: string;
  joinDate: string | null;
  logonDate: string | null;
  logoffDate: string | null;
  locationName: string;
  shipName: string;
};

export type CorpPropertyRow = {
  structureId: string;
  typeId: number;
  typeName: string;
  systemId: number;
  name: string;
  fuelExpires: string | null;
  state: string;
};

export type CorporationSheetTabs = {
  wallets: CorpWalletRow[];
  blueprints: CorpBlueprintRow[];
  industry: { production: CharacterIndustryJob[]; research: CharacterIndustryJob[] };
  members: CorpMemberRow[];
  assets: AssetTreeNode[];
  property: CorpPropertyRow[];
  diplomacy: {
    allianceId: number | null;
    allianceName: string | null;
    contacts: { contactId: number; name: string; contactType: string; standing: number }[];
    wars: {
      warId: number;
      declaredBy: number | null;
      started: string | null;
      ended: string | null;
      aggressors: unknown[];
      defenders: unknown[];
    }[];
  };
};

export type CorporationSheetPayload = {
  corporationId: number;
  name: string;
  ticker: string;
  memberCount: number | null;
  allianceId: number | null;
  allianceName: string | null;
  lastSyncAt: string | null;
  linkedCharacters: number;
  tabs: CorporationSheetTabs;
};