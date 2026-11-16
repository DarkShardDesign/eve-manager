/**
 * Ranks ideas by profit × liquidity — and caps suggested batch size so you do not flood the hub.
 *
 * Days stock = listed at sell hub ÷ regional daily sales (30d). If that is already high,
 * we do not suggest large batches (margin collapse / oversupply).
 */

/** Below this, the hub looks undersupplied — OK to suggest meaningful batches. */
const UNDERSUPPLIED_DAYS = 5;
/** At/above this, treat the hub as adequately stocked — no bulk suggestions. */
const COMFORTABLE_DAYS = 7;
/** Between comfortable and ideal, at most a trickle (fraction of one day’s regional sales). */
const TRICKLE_MAX_DAYS = 12;
/** Never suggest more than this fraction of one day’s regional sales when topping up a warm market. */
const TRICKLE_DAY_FRACTION = 0.35;
/** Max single batch as fraction of regional 30d sales (only when undersupplied). */
const MAX_BATCH_FRACTION_OF_MONTHLY_SOLD = 0.08;
const MAX_SUGGESTED_RUNS = 50_000;

export type SuggestionLiquidityInput = {
  profitPerRun: number;
  outputQty: number;
  soldVolume30d: number;
  sellVolumeListed: number;
  daysOfStock: number | null;
  runsRemaining: number | null;
};

export type SuggestionScore = {
  rankScore: number;
  liquidityFactor: number;
  suggestedRuns: number;
  suggestedOutputUnits: number;
  dailySold: number;
};

function liquidityFactor(daysOfStock: number | null, soldVolume30d: number): number {
  if (soldVolume30d <= 0) return 0;
  const days = daysOfStock ?? 90;
  if (days < UNDERSUPPLIED_DAYS) return 1.1;
  if (days < COMFORTABLE_DAYS) return 1.0;
  if (days < TRICKLE_MAX_DAYS) return 0.55 - ((days - COMFORTABLE_DAYS) / (TRICKLE_MAX_DAYS - COMFORTABLE_DAYS)) * 0.35;
  if (days < 30) return 0.2 - ((days - TRICKLE_MAX_DAYS) / (30 - TRICKLE_MAX_DAYS)) * 0.1;
  return 0.08;
}

function volumeBoost(soldVolume30d: number): number {
  if (soldVolume30d <= 0) return 0;
  return 0.55 + 0.45 * Math.min(1, Math.sqrt(soldVolume30d) / Math.sqrt(500));
}

export function scoreIndustrySuggestion(input: SuggestionLiquidityInput): SuggestionScore {
  const outputQty = Math.max(1, Math.round(input.outputQty));
  const dailySold = input.soldVolume30d / 30;
  const days = input.daysOfStock;
  const liq = liquidityFactor(days, input.soldVolume30d);
  const vol = volumeBoost(input.soldVolume30d);
  const profit = input.profitPerRun;

  let rankScore = profit > 0 ? profit * liq * vol : profit;

  const stockDays =
    days ?? (dailySold > 0 && input.sellVolumeListed > 0 ? input.sellVolumeListed / dailySold : null);

  let suggestedOutputUnits = 0;
  if (profit > 0 && dailySold > 0 && stockDays != null) {
    if (stockDays < UNDERSUPPLIED_DAYS) {
      const deficitDays = COMFORTABLE_DAYS - stockDays;
      const fillUnits = deficitDays * dailySold;
      const monthlyCap = input.soldVolume30d * MAX_BATCH_FRACTION_OF_MONTHLY_SOLD;
      suggestedOutputUnits = Math.floor(Math.min(fillUnits, monthlyCap));
    } else if (stockDays < COMFORTABLE_DAYS) {
      const deficitDays = COMFORTABLE_DAYS - stockDays;
      suggestedOutputUnits = Math.floor(deficitDays * dailySold * 0.5);
    } else if (stockDays < TRICKLE_MAX_DAYS) {
      suggestedOutputUnits = Math.floor(
        dailySold *
          TRICKLE_DAY_FRACTION *
          ((TRICKLE_MAX_DAYS - stockDays) / (TRICKLE_MAX_DAYS - COMFORTABLE_DAYS)),
      );
    }
  }

  let suggestedRuns = suggestedOutputUnits > 0 ? Math.floor(suggestedOutputUnits / outputQty) : 0;
  if (suggestedRuns === 0 && profit > 0 && stockDays != null && stockDays < COMFORTABLE_DAYS) {
    suggestedRuns = 1;
    suggestedOutputUnits = outputQty;
  }

  suggestedRuns = Math.min(suggestedRuns, MAX_SUGGESTED_RUNS);
  if (input.runsRemaining != null && input.runsRemaining >= 0) {
    suggestedRuns = Math.min(suggestedRuns, Math.max(0, input.runsRemaining));
  }
  suggestedOutputUnits = suggestedRuns * outputQty;

  if (profit <= 0) {
    rankScore = profit;
    suggestedRuns = 0;
    suggestedOutputUnits = 0;
  }

  return {
    rankScore,
    liquidityFactor: liq * vol,
    suggestedRuns,
    suggestedOutputUnits,
    dailySold,
  };
}