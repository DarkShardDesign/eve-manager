"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { IndustrySpeculationMaterialsTable } from "@/components/industry-speculation-materials-table";
import { SearchField } from "@/components/search-field";
import { duration, isk, num } from "@/lib/format";
import {
  TRADE_HUBS,
  type IndustrySpeculationMode,
  type IndustrySpeculationResult,
} from "@/lib/industry-shared";
import {
  syncMatchesFilters,
  TRADE_AVG_SELL_OUTLIER_CAP,
  tradeSettingsForSpeculationSync,
  type TradeMarketSyncMeta,
  type TradeSettings,
} from "@/lib/trade-shared";
import { InstallStationPicker } from "@/components/install-station-picker";
import {
  loadPersistedInstallStation,
  savePersistedInstallStation,
} from "@/lib/install-station-persist";
type Hit = { typeId: number; name: string; productName?: string };

export function IndustrySpeculationPanel({
  active,
  initialBlueprintTypeId = null,
  onInitialBlueprintConsumed,
}: {
  active: boolean;
  initialBlueprintTypeId?: number | null;
  onInitialBlueprintConsumed?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [speculationMode, setSpeculationMode] = useState<IndustrySpeculationMode>("bpo");
  const [bpcRuns, setBpcRuns] = useState("1");

  const [targetMe, setTargetMe] = useState(10);
  const [targetTe, setTargetTe] = useState(20);
  const [currentMe, setCurrentMe] = useState(0);
  const [currentTe, setCurrentTe] = useState(0);
  const [bpoCost, setBpoCost] = useState("");
  const [bpoCostEdited, setBpoCostEdited] = useState(false);
  const bpoCostEditedRef = useRef(false);
  const [researchCost, setResearchCost] = useState("");
  const [autoResearch, setAutoResearch] = useState(true);
  const [buyHubStationId, setBuyHubStationId] = useState(0);
  const [sellHubStationId, setSellHubStationId] = useState(0);
  const [installStationId, setInstallStationId] = useState<number | null>(null);
  const [installStationName, setInstallStationName] = useState("");
  const [materialOverrides, setMaterialOverrides] = useState<Record<number, string>>({});

  const [result, setResult] = useState<IndustrySpeculationResult | null>(null);
  const [analyzeBusy, setAnalyzeBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [tradeSettings, setTradeSettings] = useState<TradeSettings | null>(null);
  const [syncMeta, setSyncMeta] = useState<TradeMarketSyncMeta | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);

  const syncSettings = useMemo(() => {
    if (!tradeSettings) return null;
    return tradeSettingsForSpeculationSync(tradeSettings, buyHubStationId, sellHubStationId);
  }, [tradeSettings, buyHubStationId, sellHubStationId]);

  const speculationHubIds = useMemo(() => {
    if (!syncSettings) return [] as number[];
    return syncSettings.hubStationIds;
  }, [syncSettings]);

  const cacheReady = syncSettings ? syncMatchesFilters(syncSettings, syncMeta) : false;

  useEffect(() => {
    const saved = loadPersistedInstallStation();
    if (saved) {
      setInstallStationId(saved.stationId);
      setInstallStationName(saved.name);
    }
  }, []);

  useEffect(() => {
    if (!active || !initialBlueprintTypeId) return;
    setSelectedId(initialBlueprintTypeId);
    setQuery(String(initialBlueprintTypeId));
    onInitialBlueprintConsumed?.();
  }, [active, initialBlueprintTypeId, onInitialBlueprintConsumed]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch("/api/trade/settings");
        if (!res.ok) throw new Error(`Settings HTTP ${res.status}`);
        const data = (await res.json()) as {
          settings: TradeSettings;
          syncMeta?: TradeMarketSyncMeta | null;
        };
        if (cancelled) return;
        setTradeSettings(data.settings);
        setSyncMeta(data.syncMeta ?? null);
      } catch {
        if (!cancelled) {
          setTradeSettings(null);
          setSyncMeta(null);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  useEffect(() => {
    if (!active) return;
    const raw = query.trim();
    if (raw.length < 2 && !/^\d+$/.test(raw)) {
      setHits([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void (async () => {
        setSearchBusy(true);
        try {
          const res = await fetch(`/api/industry/speculation/search?q=${encodeURIComponent(raw)}&limit=20`);
          const body = (await res.json()) as { results?: Hit[] };
          if (!cancelled) setHits(body.results ?? []);
        } catch {
          if (!cancelled) setHits([]);
        } finally {
          if (!cancelled) setSearchBusy(false);
        }
      })();
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query, active]);

  const analyze = useCallback(async () => {
    if (!selectedId) return;
    setAnalyzeBusy(true);
    setError(null);
    try {
      const materialPriceOverrides: Record<string, number> = {};
      for (const [typeId, raw] of Object.entries(materialOverrides)) {
        const n = Number(raw);
        if (raw.trim() && Number.isFinite(n) && n >= 0) materialPriceOverrides[typeId] = n;
      }
      const bpcRunsN = Number(bpcRuns);
      const payload = {
        mode: speculationMode,
        blueprintTypeId: selectedId,
        me: targetMe,
        te: targetTe,
        currentMe,
        currentTe,
        bpcRuns:
          speculationMode === "bpc" && Number.isFinite(bpcRunsN) && bpcRunsN > 0
            ? Math.round(bpcRunsN)
            : undefined,
        bpoCost:
          speculationMode === "bpc"
            ? bpoCost.trim()
              ? Number(bpoCost)
              : undefined
            : bpoCostEditedRef.current && bpoCost.trim()
              ? Number(bpoCost)
              : undefined,
        researchCost:
          speculationMode === "bpo" && !autoResearch ? Number(researchCost.trim() || "0") : undefined,
        buyHubStationId: buyHubStationId > 0 ? buyHubStationId : null,
        sellHubStationId: sellHubStationId > 0 ? sellHubStationId : null,
        installStationId: installStationId && installStationId > 0 ? installStationId : null,
        materialPriceOverrides:
          Object.keys(materialPriceOverrides).length > 0 ? materialPriceOverrides : undefined,
      };
      const res = await fetch("/api/industry/speculation/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body = (await res.json()) as { result?: IndustrySpeculationResult; error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setResult(body.result ?? null);
      if (body.result && speculationMode === "bpo" && autoResearch) {
        setResearchCost(String(Math.round(body.result.researchCost)));
      }
      if (body.result && speculationMode === "bpo" && !bpoCostEditedRef.current) {
        if (body.result.bpoMarketPrice != null) {
          setBpoCost(String(Math.round(body.result.bpoMarketPrice)));
        } else {
          setBpoCost("");
        }
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setResult(null);
    } finally {
      setAnalyzeBusy(false);
    }
  }, [
    selectedId,
    speculationMode,
    bpcRuns,
    targetMe,
    targetTe,
    currentMe,
    currentTe,
    bpoCost,
    researchCost,
    autoResearch,
    buyHubStationId,
    sellHubStationId,
    installStationId,
    materialOverrides,
  ]);

  const syncMarket = useCallback(async () => {
    if (!syncSettings) return;
    setSyncing(true);
    setSyncMessage(null);
    setError(null);
    try {
      const res = await fetch("/api/trade/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: syncSettings }),
      });
      const data = (await res.json()) as {
        error?: string;
        meta?: TradeMarketSyncMeta | null;
        result?: { ordersCount: number };
      };
      if (!res.ok) throw new Error(data.error ?? `Sync HTTP ${res.status}`);
      setSyncMeta(data.meta ?? null);
      const count = data.result?.ordersCount ?? data.meta?.ordersCount ?? 0;
      setSyncMessage(`Synced ${num(count)} orders from ESI.`);
      if (selectedId) await analyze();
    } catch (e) {
      setSyncMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }, [syncSettings, selectedId, analyze]);

  useEffect(() => {
    if (!selectedId) return;
    bpoCostEditedRef.current = false;
    setBpoCostEdited(false);
    setBpoCost("");
  }, [selectedId]);

  useEffect(() => {
    if (!active || !selectedId) return;
    void analyze();
  }, [
    active,
    selectedId,
    speculationMode,
    bpcRuns,
    targetMe,
    targetTe,
    currentMe,
    currentTe,
    autoResearch,
    buyHubStationId,
    sellHubStationId,
    installStationId,
    analyze,
  ]);

  useEffect(() => {
    if (!selectedId) return;
    if (!autoResearch) return;
    const t = window.setTimeout(() => void analyze(), 400);
    return () => window.clearTimeout(t);
  }, [bpoCost, researchCost, autoResearch, analyze, selectedId]);

  useEffect(() => {
    if (!selectedId) return;
    const t = window.setTimeout(() => void analyze(), 500);
    return () => window.clearTimeout(t);
  }, [materialOverrides, analyze, selectedId]);

  const profit = result?.profitInstant ?? result?.profitList ?? null;

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-3xl text-sm text-[#8b9bb4]">
          Search any blueprint, toggle BPO vs BPC, set ME/TE, hub prices, and material overrides. BPO mode amortizes
          acquisition + research; BPC mode spreads copy price over the runs you have left.
        </p>
        <button
          type="button"
          className="btn-accent shrink-0"
          disabled={syncing || !syncSettings}
          onClick={() => void syncMarket()}
        >
          {syncing ? "Syncing…" : "Sync market"}
        </button>
      </div>
      {!syncSettings ? (
        <p className="mb-2 text-[10px] text-[#f0c75e]">
          Pick a buy and/or sell hub — sync pulls orders at those stations only (not full Trade regions).
        </p>
      ) : syncMeta?.lastSyncAt ? (
        <p className="mb-2 text-[10px] text-[#8b9bb4]">
          Last market sync {new Date(syncMeta.lastSyncAt).toLocaleString()} · {num(syncMeta.ordersCount)} orders at{" "}
          {speculationHubIds
            .map((id) => TRADE_HUBS.find((h) => h.stationId === id)?.name ?? `station ${id}`)
            .join(", ")}
          {!cacheReady ? " · sync again after changing hubs" : ""}
        </p>
      ) : (
        <p className="mb-2 text-[10px] text-[#8b9bb4]">
          Sync caches orders at{" "}
          {speculationHubIds
            .map((id) => TRADE_HUBS.find((h) => h.stationId === id)?.name ?? `station ${id}`)
            .join(", ")}{" "}
          only (replaces cache; use Trade tab for full regions).
        </p>
      )}
      {syncMessage ? <p className="mb-2 text-[11px] text-[#f0c75e]">{syncMessage}</p> : null}

      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Search blueprint or product name…"
        className="mb-2 max-w-lg"
      />
      {searchBusy ? <p className="mb-2 text-xs text-[#6d7f9c]">Searching…</p> : null}
      {hits.length > 0 ? (
        <ul className="mb-4 max-h-40 overflow-auto rounded border border-[#1d2838] bg-[#0f151f] text-sm">
          {hits.map((h) => (
            <li key={h.typeId}>
              <button
                type="button"
                className={`flex w-full flex-col px-3 py-2 text-left hover:bg-[#151d2b] ${
                  selectedId === h.typeId ? "bg-[#1a2638] text-[#f0c75e]" : "text-[#e8eef6]"
                }`}
                onClick={() => {
                  bpoCostEditedRef.current = false;
                  setBpoCostEdited(false);
                  setBpoCost("");
                  setSelectedId(h.typeId);
                  setMaterialOverrides({});
                }}
              >
                <span>{h.name}</span>
                {h.productName ? <span className="text-xs text-[#8b9bb4]">Builds: {h.productName}</span> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {selectedId ? (
        <div>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <span className="text-sm text-[#8b9bb4]">Blueprint mode</span>
            <div className="inline-flex rounded border border-[#2a3a51] p-0.5 text-sm">
              <button
                type="button"
                className={`rounded px-3 py-1 ${
                  speculationMode === "bpo" ? "bg-[#1a2638] text-[#f0c75e]" : "text-[#8b9bb4] hover:text-[#e8eef6]"
                }`}
                onClick={() => setSpeculationMode("bpo")}
              >
                Original (BPO)
              </button>
              <button
                type="button"
                className={`rounded px-3 py-1 ${
                  speculationMode === "bpc" ? "bg-[#1a2638] text-[#f0c75e]" : "text-[#8b9bb4] hover:text-[#e8eef6]"
                }`}
                onClick={() => {
                  setSpeculationMode("bpc");
                  bpoCostEditedRef.current = false;
                  setBpoCostEdited(false);
                  setBpoCost("");
                }}
              >
                Copy (BPC)
              </button>
            </div>
            {speculationMode === "bpc" ? (
              <p className="text-xs text-[#6d7f9c]">
                ME/TE are on the copy. Enter what you paid and how many runs are left.
              </p>
            ) : null}
          </div>

          <fieldset className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-sm text-[#8b9bb4]">
              {speculationMode === "bpc" ? "Copy ME" : "Target ME"}
              <input
                type="number"
                min={0}
                max={10}
                value={targetMe}
                onChange={(e) => setTargetMe(Number(e.target.value))}
                className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1 text-[#e8eef6]"
              />
            </label>
            <label className="text-sm text-[#8b9bb4]">
              {speculationMode === "bpc" ? "Copy TE" : "Target TE"}
              <input
                type="number"
                min={0}
                max={20}
                value={targetTe}
                onChange={(e) => setTargetTe(Number(e.target.value))}
                className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1 text-[#e8eef6]"
              />
            </label>
            {speculationMode === "bpo" ? (
              <label className="text-sm text-[#8b9bb4]">
                Starting ME
                <input
                  type="number"
                  min={0}
                  max={10}
                  value={currentMe}
                  onChange={(e) => setCurrentMe(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1 text-[#e8eef6]"
                />
              </label>
            ) : (
              <label className="text-sm text-[#8b9bb4]">
                Runs on copy
                <input
                  type="number"
                  min={1}
                  value={bpcRuns}
                  onChange={(e) => setBpcRuns(e.target.value)}
                  className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1 text-[#e8eef6]"
                />
              </label>
            )}
            {speculationMode === "bpo" ? (
              <label className="text-sm text-[#8b9bb4]">
                Starting TE
                <input
                  type="number"
                  min={0}
                  max={20}
                  value={currentTe}
                  onChange={(e) => setCurrentTe(Number(e.target.value))}
                  className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1 text-[#e8eef6]"
                />
              </label>
            ) : null}
          </fieldset>

          <fieldset className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="text-sm text-[#8b9bb4]">
              Buy materials at
              <select
                value={buyHubStationId}
                onChange={(e) => setBuyHubStationId(Number(e.target.value))}
                className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1.5 text-[#e8eef6]"
              >
                <option value={0}>All (Trade filters)</option>
                {TRADE_HUBS.map((h) => (
                  <option key={h.stationId} value={h.stationId}>
                    {h.name} — {h.regionName}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm text-[#8b9bb4]">
              Sell product at
              <select
                value={sellHubStationId}
                onChange={(e) => setSellHubStationId(Number(e.target.value))}
                className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1.5 text-[#e8eef6]"
              >
                <option value={0}>All (Trade filters)</option>
                {TRADE_HUBS.map((h) => (
                  <option key={h.stationId} value={h.stationId}>
                    {h.name} — {h.regionName}
                  </option>
                ))}
              </select>
            </label>
            <InstallStationPicker
              stationId={installStationId}
              stationName={installStationName}
              characterId={null}
              onChange={(id, name) => {
                setInstallStationId(id);
                setInstallStationName(name);
                savePersistedInstallStation(id ? { stationId: id, name } : null);
              }}
            />
          </fieldset>

          <fieldset className="mb-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm text-[#8b9bb4]">
              {speculationMode === "bpc" ? "BPC price (ISK)" : "BPO acquisition (ISK)"}
              <input
                type="number"
                min={0}
                value={bpoCost}
                onChange={(e) => {
                  bpoCostEditedRef.current = true;
                  setBpoCostEdited(true);
                  setBpoCost(e.target.value);
                }}
                placeholder={speculationMode === "bpc" ? "What you paid for the copy" : "Market sell order"}
                className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1 text-[#e8eef6]"
              />
              {speculationMode === "bpo" && result && !result.bpoCostKnown && !bpoCostEdited ? (
                <span className="mt-1 block text-xs text-[#f0c75e]">
                  No BPO sell order in cache for this blueprint — sync market or enter a price.
                </span>
              ) : null}
              {speculationMode === "bpc" && !bpoCost.trim() ? (
                <span className="mt-1 block text-xs text-[#f0c75e]">Enter the BPC acquisition price.</span>
              ) : null}
            </label>
            {speculationMode === "bpo" ? (
              <label className="text-sm text-[#8b9bb4]">
                <span className="flex items-center gap-2">
                  Research cost (ISK)
                  <input
                    type="checkbox"
                    checked={autoResearch}
                    onChange={(e) => setAutoResearch(e.target.checked)}
                  />
                  <span className="text-xs">Auto from market</span>
                </span>
                <input
                  type="number"
                  min={0}
                  disabled={autoResearch}
                  value={researchCost}
                  onChange={(e) => setResearchCost(e.target.value)}
                  className="mt-1 w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1 text-[#e8eef6] disabled:opacity-50"
                />
              </label>
            ) : null}
          </fieldset>

          <button
            type="button"
            disabled={analyzeBusy}
            onClick={() => void analyze()}
            className="mb-4 rounded border border-[#2a3a51] px-3 py-1.5 text-sm enabled:hover:bg-[#151d2b] disabled:opacity-40"
          >
            {analyzeBusy ? "Analyzing…" : "Re-analyze"}
          </button>
        </div>
      ) : null}

      {error ? <p className="text-sm text-[#e07a7a]">{error}</p> : null}

      {result ? (
        <h2 className="sr-only">Analysis results</h2>
      ) : null}
      {result ? (
        <div className="space-y-4">
          <header className="rounded border border-[#243044] bg-[#101826] p-4">
            <h3 className="text-lg font-medium text-[#e8eef6]">
              {result.blueprintName}{" "}
              <span className="text-[#8b9bb4]">
                → {result.productName} ×{result.outputQty}
              </span>
            </h3>
            <p className="mt-1 text-xs text-[#6d7f9c]">{result.tradeRegionsNote}</p>
            {result.missingMaterialPrices ? (
              <p className="mt-2 text-xs text-[#f0c75e]">Some material prices missing — sync Trade or widen filters.</p>
            ) : null}
          </header>

          <p className="text-xs text-[#8b9bb4]">
            Pricing at {result.sellHubName}. Instant sell = margin at best buy order. Average listed =
            Margin prefers ESI regional trade history (30d, outlier days dropped) when the sell hub maps to a
            region; otherwise volume-weighted sell at the hub, ignoring listing orders outside{" "}
            {TRADE_AVG_SELL_OUTLIER_CAP}× the real book.
          </p>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Build cost"
              value={
                result.buildCostComplete
                  ? isk(result.buildCost + (result.installationCostComplete ? result.installationCostPerRun : 0))
                  : "—"
              }
              sub={
                result.installationCostComplete
                  ? `Mat ${isk(result.buildCost)} + install ${isk(result.installationCostPerRun)}`
                  : "Per run (materials + buy broker)"
              }
            />
            <Stat
              label="Instant sell"
              value={isk(result.profitInstant)}
              sub={
                result.productBid != null
                  ? `Best buy ${isk(result.productBid)}/unit · margin per run`
                  : "Best buy order at hub"
              }
              tone={result.profitInstant != null && result.profitInstant > 0 ? "good" : "bad"}
            />
            <Stat
              label={
                result.productRegionHistoryAvg != null
                  ? "Regional trade avg (30d)"
                  : "Average listed hub price"
              }
              value={
                (result.productRegionHistoryAvg ?? result.productAskAvg) != null
                  ? `${isk(result.productRegionHistoryAvg ?? result.productAskAvg)}/unit ×${result.outputQty}`
                  : "—"
              }
              sub={
                result.productAsk != null
                  ? `Lowest sell ${isk(result.productAsk)}/unit · margin ${isk(result.profitListAvg)}/run`
                  : result.profitListAvg != null
                    ? `Margin ${isk(result.profitListAvg)}/run`
                    : "No sell data"
              }
              tone={result.profitListAvg != null && result.profitListAvg > 0 ? "good" : "bad"}
            />
            <Stat
              label="Job time per run"
              value={duration(result.manufacturingSecondsPerRun)}
              sub={`TE ${result.timeEfficiency}`}
            />
          </div>
          {result.mode === "bpc" ? (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              <Stat
                label="Net / run (incl. BPC)"
                value={isk(result.profitPerRunAfterBpc)}
                sub="Same margin basis as break-even (avg list when available)"
                tone={
                  result.profitPerRunAfterBpc != null && result.profitPerRunAfterBpc > 0 ? "good" : "bad"
                }
              />
            </div>
          ) : null}
          {result.mode === "bpc" ? (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              <Stat label="BPC cost / run (amortized)" value={isk(result.bpcAmortizedPerRun)} />
              <Stat
                label="After all copy runs"
                value={isk(result.totalProfitOverBpcRuns)}
                tone={
                  result.totalProfitOverBpcRuns != null && result.totalProfitOverBpcRuns >= 0 ? "good" : "bad"
                }
              />
            </div>
          ) : null}

          <section className="rounded border border-[#243044] bg-[#101826] p-4">
            <h4 className="mb-2 text-sm font-semibold text-[#e8eef6]">
              {result.mode === "bpc" ? "BPC economics" : "Break-even (BPO + research)"}
            </h4>
            {!result.breakEvenReady && result.breakEvenWarnings.length > 0 ? (
              <ul className="mb-3 list-disc space-y-1 pl-5 text-xs text-[#f0c75e]">
                {result.breakEvenWarnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            ) : null}
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              {result.mode === "bpc" ? (
                <>
                  <Row
                    label="BPC price"
                    value={result.bpoCostKnown ? isk(result.bpoCost) : "—"}
                  />
                  <Row
                    label="Runs on copy"
                    value={result.bpcRuns != null ? num(result.bpcRuns) : "—"}
                  />
                  <Row
                    label="Runs to recover BPC"
                    value={
                      result.runsToBreakEven != null && result.breakEvenReady
                        ? num(result.runsToBreakEven)
                        : result.runsToBreakEven != null
                          ? num(result.runsToBreakEven)
                          : "—"
                    }
                  />
                  <Row
                    label="Covers BPC cost?"
                    value={
                      result.totalProfitOverBpcRuns != null
                        ? result.coversBpcCost
                          ? "Yes — net positive after all runs"
                          : "No — not enough margin on this copy"
                        : "—"
                    }
                    highlight={result.totalProfitOverBpcRuns != null}
                  />
                  <Row
                    label="Runs left after recovering BPC"
                    value={
                      result.runsLeftAfterRecoveringBpc != null ? num(result.runsLeftAfterRecoveringBpc) : "—"
                    }
                  />
                  <Row
                    label="Net ISK after all runs"
                    value={isk(result.totalProfitOverBpcRuns)}
                    highlight
                  />
                  <Row
                    label="Mfg time (all copy runs)"
                    value={
                      result.manufacturingWallSecondsAllBpcRuns > 0
                        ? `${duration(result.manufacturingWallSecondsAllBpcRuns)} (${result.manufacturingSlots} mfg slots)`
                        : "—"
                    }
                  />
                </>
              ) : (
                <>
                  <Row label="BPO cost" value={result.bpoCostKnown ? isk(result.bpoCost) : "—"} />
                  <Row
                    label="Research"
                    value={`${result.researchCostKnown ? isk(result.researchCost) : "—"} (${result.meJobs} ME + ${result.teJobs} TE jobs)`}
                  />
                  <Row
                    label="Total upfront"
                    value={result.breakEvenReady || result.bpoCostKnown ? isk(result.upfrontCost) : "—"}
                  />
                  <Row
                    label="Profit basis (break-even)"
                    value={
                      result.profitBasis === "history"
                        ? "Regional trade average (ESI history, 30d)"
                        : result.profitBasis === "avgList"
                          ? "Average listed sell (outlier-filtered)"
                          : result.profitBasis === "list"
                          ? "Lowest sell order (outlier-filtered)"
                          : result.profitBasis === "instant"
                            ? "Instant sell / best buy"
                            : "—"
                    }
                  />
                  <Row
                    label="Runs to break even"
                    value={
                      result.breakEvenReady && result.runsToBreakEven != null
                        ? num(result.runsToBreakEven)
                        : "—"
                    }
                  />
                  <Row
                    label="Product units to break even"
                    value={result.salesToBreakEven != null ? num(result.salesToBreakEven) : "—"}
                  />
                  <Row
                    label="Research queue time"
                    value={
                      result.researchWallSeconds > 0
                        ? `${duration(result.researchWallSeconds)} (${result.scienceSlots} science slots)`
                        : "—"
                    }
                  />
                  <Row
                    label="Mfg time to break even"
                    value={
                      result.manufacturingWallSeconds > 0
                        ? `${duration(result.manufacturingWallSeconds)} (${result.manufacturingSlots} mfg slots)`
                        : "—"
                    }
                  />
                  <Row
                    label="Total time (research → mfg)"
                    value={
                      result.totalBreakEvenSeconds > 0
                        ? duration(result.totalBreakEvenSeconds)
                        : profit != null && profit <= 0
                          ? "No profit"
                          : "—"
                    }
                    highlight
                  />
                </>
              )}
            </dl>
            {result.mode === "bpo" && result.breakEvenReady && result.runsToBreakEven != null ? (
              <p className="mt-3 text-xs text-[#8b9bb4]">
                Assumes research completes first, then {num(result.manufacturingSlots)} manufacturing slots running in
                parallel. Uses margin after Accounting/Broker on {result.feeProfile.characterName ?? "active character"}.
              </p>
            ) : null}
            {result.mode === "bpc" && result.bpcRuns != null ? (
              <p className="mt-3 text-xs text-[#8b9bb4]">
                Net per run subtracts BPC price ÷ {num(result.bpcRuns)} runs. Totals use{" "}
                {result.profitBasis === "history"
                  ? "regional trade average"
                  : result.profitBasis === "avgList"
                    ? "average listed sell"
                    : result.profitBasis === "list"
                      ? "lowest sell order"
                      : result.profitBasis === "instant"
                        ? "instant (best buy)"
                        : "—"}{" "}
                margin after
                Accounting/Broker on {result.feeProfile.characterName ?? "active character"}.
              </p>
            ) : null}
          </section>

          <IndustrySpeculationMaterialsTable
            rows={result.materials}
            overrides={materialOverrides}
            onOverride={(typeId, value) =>
              setMaterialOverrides((prev) => ({ ...prev, [typeId]: value }))
            }
            onReset={(typeId) =>
              setMaterialOverrides((prev) => {
                const next = { ...prev };
                delete next[typeId];
                return next;
              })
            }
          />
        </div>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub?: string;
  tone?: "good" | "bad";
}) {
  const color =
    tone === "good" ? "text-[#7dce9a]" : tone === "bad" ? "text-[#e07a7a]" : "text-[#e8eef6]";
  return (
    <div className="rounded border border-[#1d2838] bg-[#121a27] p-3">
      <div className="text-[10px] uppercase text-[#8b9bb4]">{label}</div>
      <div className={`mt-1 text-lg font-medium tabular-nums ${color}`}>{value}</div>
      {sub ? <div className="mt-1 text-[11px] text-[#6d7f9c]">{sub}</div> : null}
    </div>
  );
}

function Row({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <>
      <dt className="text-[#8b9bb4]">{label}</dt>
      <dd className={highlight ? "font-medium text-[#f0c75e]" : "text-[#e8eef6]"}>{value}</dd>
    </>
  );
}
