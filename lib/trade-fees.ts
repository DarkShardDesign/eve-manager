import { getDb } from "./store";
import { currentUserId } from "./user-context";
import { loadActiveCharacter, loadCharacter } from "./eve-identity";

/** Tranquility type IDs */
export const SKILL_ACCOUNTING = 16622;
export const SKILL_BROKER_RELATIONS = 3446;

/** NPC station defaults (Tranquility). */
const BASE_BROKER_FEE = 0.03;
const BASE_SALES_TAX = 0.075;

export type TradeFeeProfile = {
  accountingLevel: number;
  brokerRelationsLevel: number;
  characterId: number | null;
  characterName: string | null;
};

function trainedSkillLevel(characterId: number, skillTypeId: number): number {
  const row = getDb()
    .prepare(
      `SELECT trained_skill_level AS level
       FROM esi_skills
       WHERE user_id = ? AND character_id = ? AND skill_type_id = ?`,
    )
    .get(currentUserId(), characterId, skillTypeId) as { level: number } | undefined;
  const level = Math.round(row?.level ?? 0);
  return Math.min(5, Math.max(0, Number.isFinite(level) ? level : 0));
}

export function brokerFeeRate(brokerRelationsLevel: number): number {
  const l = Math.min(5, Math.max(0, brokerRelationsLevel));
  return BASE_BROKER_FEE * (1 - 0.03 * l);
}

export function salesTaxRate(accountingLevel: number): number {
  const l = Math.min(5, Math.max(0, accountingLevel));
  return BASE_SALES_TAX * (1 - 0.11 * l);
}

export function feeProfileWithoutSkills(): TradeFeeProfile {
  return {
    accountingLevel: 0,
    brokerRelationsLevel: 0,
    characterId: null,
    characterName: null,
  };
}

export function feeProfileForCharacter(characterId: number): TradeFeeProfile {
  const row = loadCharacter(characterId);
  if (!row) return feeProfileWithoutSkills();
  return {
    accountingLevel: trainedSkillLevel(characterId, SKILL_ACCOUNTING),
    brokerRelationsLevel: trainedSkillLevel(characterId, SKILL_BROKER_RELATIONS),
    characterId,
    characterName: row.name,
  };
}

export function feeProfileForActiveCharacter(): TradeFeeProfile {
  const active = loadActiveCharacter();
  if (!active) return feeProfileWithoutSkills();
  return feeProfileForCharacter(active.characterId);
}

/**
 * Net ISK per unit after broker + sales tax (buy from sell order, sell to buy order, relist model).
 */
export function netMarginPerUnit(buyPrice: number, sellPrice: number, profile: TradeFeeProfile): number {
  if (!Number.isFinite(buyPrice) || !Number.isFinite(sellPrice) || buyPrice <= 0) return 0;
  const broker = brokerFeeRate(profile.brokerRelationsLevel);
  const tax = salesTaxRate(profile.accountingLevel);
  const buyCost = buyPrice * (1 + broker);
  const sellRevenue = sellPrice * (1 - tax - broker);
  return sellRevenue - buyCost;
}

export function netMarginPct(buyPrice: number, sellPrice: number, profile: TradeFeeProfile): number {
  if (buyPrice <= 0) return 0;
  return (netMarginPerUnit(buyPrice, sellPrice, profile) / buyPrice) * 100;
}

export function totalNetMargin(
  buyPrice: number,
  sellPrice: number,
  volume: number,
  profile: TradeFeeProfile,
): number {
  return netMarginPerUnit(buyPrice, sellPrice, profile) * volume;
}