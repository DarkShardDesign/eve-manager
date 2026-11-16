import { blueprintLocationLabel } from "./blueprint-locations";
import { locationName } from "./esi-locations";
import { loadCorporationAssetTree } from "./asset-tree";
import { getDb, typeName } from "./store";
import type { CharacterIndustryJob, CorpPropertyRow, CorporationSheetTabs } from "./types";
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
const RESEARCH = new Set([3, 4, 5, 7, 8]);

export function loadCorporationTabs(corporationId: number): CorporationSheetTabs {
  return {
    wallets: loadWallets(corporationId),
    blueprints: loadBlueprints(corporationId),
    industry: loadIndustry(corporationId),
    members: loadMembers(corporationId),
    assets: loadCorporationAssetTree(corporationId),
    property: loadProperty(corporationId),
    diplomacy: loadDiplomacy(corporationId),
  };
}

function loadWallets(corporationId: number) {
  const rows = getDb()
    .prepare(
      `SELECT division, balance, division_label AS divisionLabel
       FROM esi_corp_wallets WHERE user_id = ? AND corporation_id = ? ORDER BY division`,
    )
    .all(currentUserId(), corporationId) as { division: number; balance: number; divisionLabel: string | null }[];
  return rows.map((row) => ({
    division: row.division,
    balance: row.balance,
    label: walletLabelForDisplay(row.divisionLabel, row.division),
  }));
}

function walletLabelForDisplay(stored: string | null, division: number): string {
  const fallback = `Division ${division}`;
  if (stored == null || !String(stored).trim()) return fallback;
  const text = String(stored).trim();
  if (text === "[object Object]") return fallback;
  return text;
}

function loadBlueprints(corporationId: number) {
  return getDb()
    .prepare(
      `SELECT item_id AS itemId, type_id AS typeId, location_id AS locationId, location_flag AS locationFlag,
              quantity, runs, material_efficiency AS materialEfficiency, time_efficiency AS timeEfficiency,
              is_copy AS isCopy
       FROM esi_corp_blueprints WHERE user_id = ? AND corporation_id = ? ORDER BY type_id`,
    )
    .all(currentUserId(), corporationId)
    .map((row) => {
      const r = row as {
        itemId: string;
        typeId: number;
        locationId: string;
        locationFlag: string;
        quantity: number;
        runs: number;
        materialEfficiency: number;
        timeEfficiency: number;
        isCopy: number;
      };
      return {
        ...r,
        typeName: typeName(r.typeId),
        kind: r.isCopy ? "BPC" : "BPO",
        locationName: blueprintLocationLabel(
          r.locationId,
          r.locationFlag,
          r.itemId,
          "corporation",
          corporationId,
        ),
      };
    });
}

function loadIndustry(corporationId: number): { production: CharacterIndustryJob[]; research: CharacterIndustryJob[] } {
  const rows = getDb()
    .prepare(
      `SELECT job_id AS jobId, owner_kind AS ownerKind, activity_id AS activityId, blueprint_type_id AS blueprintTypeId,
              product_type_id AS productTypeId, runs, status, start_date AS startDate, end_date AS endDate,
              facility_id AS facilityId, station_id AS stationId, installer_id AS installerId
       FROM esi_industry_jobs
       WHERE user_id = ? AND owner_kind = 'corporation' AND owner_id = ?
       ORDER BY end_date`,
    )
    .all(currentUserId(), corporationId) as Omit<
      CharacterIndustryJob,
      "activity" | "blueprintName" | "productName" | "locationName" | "ownerLabel" | "cost"
    >[];

  const mapped = rows.map((row) => ({
    ...row,
    ownerLabel: "Corporation",
    cost: null,
    activity: ACTIVITIES[row.activityId] ?? `Activity ${row.activityId}`,
    blueprintName: row.blueprintTypeId ? typeName(row.blueprintTypeId) : "—",
    productName: row.productTypeId ? typeName(row.productTypeId) : "—",
    locationName: locationName(String(row.stationId || row.facilityId || "")),
  }));
  return {
    production: mapped.filter((j) => !RESEARCH.has(j.activityId)),
    research: mapped.filter((j) => RESEARCH.has(j.activityId)),
  };
}

function loadMembers(corporationId: number) {
  return getDb()
    .prepare(
      `SELECT character_id AS characterId, character_name AS name, join_date AS joinDate,
              logon_date AS logonDate, logoff_date AS logoffDate, location_id AS locationId, ship_type_id AS shipTypeId
       FROM esi_corp_members WHERE user_id = ? AND corporation_id = ? ORDER BY character_name`,
    )
    .all(currentUserId(), corporationId)
    .map((row) => {
      const r = row as {
        characterId: number;
        name: string;
        joinDate: string | null;
        logonDate: string | null;
        logoffDate: string | null;
        locationId: string | null;
        shipTypeId: number | null;
      };
      return {
        ...r,
        locationName: r.locationId ? locationName(r.locationId) : "—",
        shipName: r.shipTypeId ? typeName(r.shipTypeId) : "—",
      };
    });
}

function loadProperty(corporationId: number): CorpPropertyRow[] {
  const rows = getDb()
    .prepare(
      `SELECT structure_id AS structureId, type_id AS typeId, system_id AS systemId, name, fuel_expires AS fuelExpires, state
       FROM esi_corp_structures WHERE user_id = ? AND corporation_id = ? ORDER BY name`,
    )
    .all(currentUserId(), corporationId) as Omit<CorpPropertyRow, "typeName">[];
  return rows.map((r) => ({
    ...r,
    typeName: r.typeId ? typeName(r.typeId) : "—",
  }));
}

function loadDiplomacy(corporationId: number) {
  const contacts = getDb()
    .prepare(
      `SELECT contact_id AS contactId, contact_name AS name, contact_type AS contactType, standing
       FROM esi_corp_contacts WHERE user_id = ? AND corporation_id = ? ORDER BY standing DESC, name`,
    )
    .all(currentUserId(), corporationId) as {
    contactId: number;
    name: string;
    contactType: string;
    standing: number;
  }[];

  const wars = getDb()
    .prepare(
      `SELECT war_id AS warId, declared_by AS declaredBy, started, ended, aggressors_json AS aggressorsJson, defenders_json AS defendersJson
       FROM esi_corp_wars WHERE user_id = ? AND corporation_id = ? AND (ended IS NULL OR ended = '') ORDER BY started DESC`,
    )
    .all(currentUserId(), corporationId)
    .map((row) => {
      const r = row as {
        warId: number;
        declaredBy: number | null;
        started: string | null;
        ended: string | null;
        aggressorsJson: string;
        defendersJson: string;
      };
      return {
        warId: r.warId,
        declaredBy: r.declaredBy,
        started: r.started,
        ended: r.ended,
        aggressors: JSON.parse(r.aggressorsJson) as unknown[],
        defenders: JSON.parse(r.defendersJson) as unknown[],
      };
    });

  const corp = getDb()
    .prepare("SELECT alliance_id AS allianceId, alliance_name AS allianceName FROM eve_corporations WHERE corporation_id = ?")
    .get(corporationId) as { allianceId: number | null; allianceName: string } | undefined;

  return {
    allianceId: corp?.allianceId ?? null,
    allianceName: corp?.allianceName || null,
    contacts,
    wars,
  };
}