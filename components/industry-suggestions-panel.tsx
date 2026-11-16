"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { duration, isk, num, parseIskAmount } from "@/lib/format";
import {
  IndustryProductionQueueSection,
  usePlannedProductionJobs,
} from "@/components/industry-production-queue-section";
import { InstallStationPicker } from "@/components/install-station-picker";
import {
  loadPersistedInstallStation,
  savePersistedInstallStation,
} from "@/lib/install-station-persist";
import {
  TRADE_HUBS,
  type IndustrySuggestionRow,
  type IndustrySuggestionsPayload,
  type IndustrySuggestionsSavedMeta,
} from "@/lib/industry-shared";
import {
  syncMatchesFilters,
  tradeSettingsForSpeculationSync,
  type TradeMarketSyncMeta,
  type TradeSettings,
} from "@/lib/trade-shared";

function marginUnitBasisLabel(basis: IndustrySuggestionRow["profitBasis"]): string {
  switch (basis) {
    case "history":
      return "ESI regional trade avg (30d)";
    case "avgList":
      return "Hub listed average";
    case "list":
      return "Lowest sell at hub";
    case "instant":
      return "Best buy at hub";
    default:
      return "—";
  }
}

const suggestionColumns: DataTableColumn<IndustrySuggestionRow>[] = [
  {
    id: "rank",
    label: "#",
    sortValue: (r) => r.rankScore ?? r.profitPerRun ?? -1,
    render: (r) => (
      <span
        className="tabular-nums text-[#8b9bb4]"
        title={`Score ${num(Math.round(r.rankScore ?? 0))} = margin × liquidity (sold 30d + days stock)`}
      >
        {r.rank}
      </span>
    ),
  },
  {
    id: "blueprint",
    label: "Blueprint",
    sortValue: (r) => r.blueprintName,
    render: (r) => (
      <div>
        <div className="text-[#e8eef6]">{r.blueprintName}</div>
        <div className="text-[10px] text-[#6d7f9c]">
          {r.categoryLabel} · {r.kind} ME{r.me} TE{r.te}
          {r.runsRemaining != null ? ` · ${num(r.runsRemaining)} runs` : ""}
        </div>
      </div>
    ),
  },
  {
    id: "product",
    label: "Builds",
    sortValue: (r) => r.productName,
    render: (r) => r.productName,
  },
  {
    id: "profit",
    label: "Margin / run",
    align: "right",
    sortValue: (r) => r.profitPerRun ?? -1,
    render: (r) => (
      <span className={r.profitPerRun != null && r.profitPerRun > 0 ? "text-[#7dce9a]" : "text-[#e07a7a]"}>
        {isk(r.profitPerRun)}
      </span>
    ),
  },
  {
    id: "sellUnit",
    label: "Sell / unit",
    align: "right",
    sortValue: (r) => r.marginSellUnitPrice ?? -1,
    render: (r) => {
      const qty = r.outputQty > 0 ? r.outputQty : 1;
      const basis = marginUnitBasisLabel(r.profitBasis);
      const title =
        qty > 1
          ? `${basis} · margin uses ×${num(qty)} output per run`
          : basis;
      return (
        <span className="tabular-nums text-[#c5d0e0]" title={title}>
          {r.marginSellUnitPrice != null ? isk(r.marginSellUnitPrice) : "—"}
        </span>
      );
    },
  },
  {
    id: "build",
    label: "Build cost",
    align: "right",
    sortValue: (r) => r.buildCost ?? -1,
    render: (r) => <span className="tabular-nums">{isk(r.buildCost)}</span>,
  },
  {
    id: "sold30d",
    label: "Sold 30d",
    align: "right",
    sortValue: (r) => r.soldVolume30d,
    render: (r) => (
      <span title="Units sold in the sell hub region (ESI market history)">{num(r.soldVolume30d)}</span>
    ),
  },
  {
    id: "listed",
    label: "Listed",
    align: "right",
    sortValue: (r) => r.sellVolumeListed,
    render: (r) => (
      <span title="Sell order volume remaining at hub (market sync)">{num(r.sellVolumeListed)}</span>
    ),
  },
  {
    id: "stock",
    label: "Days stock",
    align: "right",
    sortValue: (r) => r.daysOfStock ?? -1,
    render: (r) => (
      <span className="tabular-nums" title="Listed ÷ average daily sold (30d)">
        {r.daysOfStock != null ? `${r.daysOfStock < 10 ? r.daysOfStock.toFixed(1) : Math.round(r.daysOfStock)}d` : "—"}
      </span>
    ),
  },
  {
    id: "spend",
    label: "Est. spend",
    align: "right",
    sortValue: (r) => r.suggestedSpendIsk ?? -1,
    render: (r) => (
      <span
        className="tabular-nums text-[#c5d0e0]"
        title={`${isk(r.costPerRun ?? 0)}/run (mat+broker+install) × ${num(r.suggestedRuns ?? 0)} runs`}
      >
        {isk(r.suggestedSpendIsk)}
      </span>
    ),
  },
  {
    id: "suggest",
    label: "Suggest runs",
    align: "right",
    sortValue: (r) => r.suggestedRuns,
    render: (r) => (
      <span
        className="tabular-nums text-[#c5d0e0]"
        title={
          (r.suggestedRuns ?? 0) === 0
            ? `${r.daysOfStock != null && r.daysOfStock >= 7 ? "Hub already ~" + (r.daysOfStock < 10 ? r.daysOfStock.toFixed(1) : Math.round(r.daysOfStock)) + "d stock — no bulk add" : "No batch"}`
            : `~${num(r.suggestedOutputUnits)} units · ~${r.dailySold < 1 ? "—" : `${r.dailySold.toFixed(0)}/d regional sales`}`
        }
      >
        {(r.suggestedRuns ?? 0) > 0 ? num(r.suggestedRuns ?? 0) : "—"}
      </span>
    ),
  },
  {
    id: "time",
    label: "Job time",
    align: "right",
    sortValue: (r) => r.jobSeconds,
    render: (r) => duration(r.jobSeconds),
  },
];

type SuggestionsLoadProgress = {
  phase: "prepare" | "rank";
  done: number;
  total: number;
  label?: string;
};

const STALL_HINT_MS = 60_000;
const POLL_MS = 750;
const LONG_RUN_HINT_SEC = 120;

type SuggestionsJobPoll = {
  jobId: string;
  status: "running" | "done" | "error";
  progress: SuggestionsLoadProgress | null;
  payload: IndustrySuggestionsPayload | null;
  error: string | null;
  updatedAt: string;
};

function sleep(ms: number) {
  return new Promise<void>((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

type Props = {
  active: boolean;
  onAnalyzeBlueprint?: (blueprintTypeId: number) => void;
};

export function IndustrySuggestionsPanel({ active, onAnalyzeBlueprint }: Props) {
  const [payload, setPayload] = useState<IndustrySuggestionsPayload | null>(null);
  const [savedMeta, setSavedMeta] = useState<IndustrySuggestionsSavedMeta | null>(null);
  const [savedParamsMatch, setSavedParamsMatch] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [buyHubStationId, setBuyHubStationId] = useState(60003760);
  const [sellHubStationId, setSellHubStationId] = useState(60003760);
  const [installStationId, setInstallStationId] = useState<number | null>(null);
  const [installStationName, setInstallStationName] = useState("");
  const [includeBpc, setIncludeBpc] = useState(true);
  const [minSoldVolume30d, setMinSoldVolume30d] = useState("1");
  const [maxSpendCap, setMaxSpendCap] = useState("");
  const [tradeSettings, setTradeSettings] = useState<TradeSettings | null>(null);
  const [syncMeta, setSyncMeta] = useState<TradeMarketSyncMeta | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [loadProgress, setLoadProgress] = useState<SuggestionsLoadProgress | null>(null);
  const [loadElapsedSec, setLoadElapsedSec] = useState(0);
  const [loadStalledHint, setLoadStalledHint] = useState(false);
  const loadStartedAtRef = useRef<number | null>(null);
  const lastProgressAtRef = useRef<number | null>(null);
  const lastDoneRef = useRef(0);
  const loadAbortRef = useRef<AbortController | null>(null);
  const lastProgressKeyRef = useRef("");

  const characterId = payload?.characterId ?? null;
  const { plannedJobs, addPlanned, removePlanned, updatePlannedRuns, clearPlanned } =
    usePlannedProductionJobs(characterId);

  useEffect(() => {
    const saved = loadPersistedInstallStation();
    if (saved) {
      setInstallStationId(saved.stationId);
      setInstallStationName(saved.name);
    }
  }, []);

  const setInstallStation = useCallback((id: number | null, name: string) => {
    setInstallStationId(id);
    setInstallStationName(name);
    savePersistedInstallStation(id && name ? { stationId: id, name } : id ? { stationId: id, name: "" } : null);
  }, []);

  const syncSettings = useMemo(() => {
    if (!tradeSettings) return null;
    return tradeSettingsForSpeculationSync(tradeSettings, buyHubStationId, sellHubStationId);
  }, [tradeSettings, buyHubStationId, sellHubStationId]);

  const cacheReady = syncSettings ? syncMatchesFilters(syncSettings, syncMeta) : false;

  const maxSpendIsk = useMemo(() => parseIskAmount(maxSpendCap), [maxSpendCap]);

  const savedQueryParams = useCallback(() => {
    const params = new URLSearchParams({
      buyHubStationId: String(buyHubStationId),
      sellHubStationId: String(sellHubStationId),
      ...(installStationId ? { installStationId: String(installStationId) } : {}),
      includeBpc: includeBpc ? "1" : "0",
      minSoldVolume30d: minSoldVolume30d || "1",
      limit: "60",
    });
    if (maxSpendCap.trim()) params.set("maxSpendIsk", maxSpendCap.trim());
    return params;
  }, [buyHubStationId, sellHubStationId, installStationId, includeBpc, minSoldVolume30d, maxSpendCap]);

  const loadSaved = useCallback(async () => {
    try {
      const res = await fetch(`/api/industry/suggestions/saved?${savedQueryParams()}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = (await res.json()) as {
        meta: IndustrySuggestionsSavedMeta | null;
        payload: IndustrySuggestionsPayload | null;
        paramsMatch: boolean;
      };
      setSavedMeta(data.meta);
      setSavedParamsMatch(data.paramsMatch);
      if (data.payload?.suggestions?.length) setPayload(data.payload);
      else if (data.payload) setPayload(data.payload);
    } catch {
      /* ignore */
    }
  }, [savedQueryParams]);

  function applyJobProgress(progress: SuggestionsLoadProgress | null) {
    if (!progress) return;
    setLoadProgress(progress);
    const key = `${progress.phase}:${progress.done}/${progress.total}:${progress.label ?? ""}`;
    if (key !== lastProgressKeyRef.current) {
      lastProgressKeyRef.current = key;
      lastProgressAtRef.current = Date.now();
      setLoadStalledHint(false);
    }
    if (progress.done !== lastDoneRef.current) {
      lastDoneRef.current = progress.done;
    }
  }

  function cancelLoad() {
    loadAbortRef.current?.abort();
    loadAbortRef.current = null;
    setBusy(false);
    setLoadProgress(null);
    loadStartedAtRef.current = null;
    setError(null);
  }

  const load = useCallback(async () => {
    loadAbortRef.current?.abort();
    const ac = new AbortController();
    loadAbortRef.current = ac;

    setBusy(true);
    setError(null);
    setLoadProgress({ phase: "prepare", done: 0, total: 1, label: "Requesting rank job…" });
    setLoadElapsedSec(0);
    setLoadStalledHint(false);
    loadStartedAtRef.current = Date.now();
    lastProgressAtRef.current = Date.now();
    lastDoneRef.current = 0;
    lastProgressKeyRef.current = "";
    let jobQueued = false;
    let pollJobId: string | null = null;
    try {
      const postController = new AbortController();
      const onUserAbort = () => postController.abort();
      ac.signal.addEventListener("abort", onUserAbort);
      const postTimeout = window.setTimeout(() => postController.abort(), 120_000);
      let startBody: { jobId?: string; alreadyRunning?: boolean; error?: string } = {};
      try {
        const startRes = await fetch("/api/industry/suggestions/start", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: postController.signal,
          body: JSON.stringify({
            buyHubStationId,
            sellHubStationId,
            ...(installStationId ? { installStationId } : {}),
            includeBpc,
            minSoldVolume30d: Number(minSoldVolume30d) || 1,
            limit: 60,
            ...(maxSpendIsk != null ? { maxSpendIsk } : {}),
          }),
        });
        startBody = (await startRes.json().catch(() => ({}))) as typeof startBody;
        if (!startRes.ok) throw new Error(startBody.error ?? `HTTP ${startRes.status}`);
        if (!startBody.jobId) throw new Error("Rank job did not start");
        pollJobId = startBody.jobId;
        jobQueued = true;
      } catch (postErr) {
        if (!postController.signal.aborted) throw postErr;
        const activeRes = await fetch("/api/industry/suggestions/active", { cache: "no-store", signal: ac.signal });
        const active = (await activeRes.json().catch(() => ({}))) as { jobId?: string | null };
        if (active.jobId) {
          pollJobId = active.jobId;
          jobQueued = true;
          startBody = { jobId: active.jobId, alreadyRunning: true };
        } else if (!jobQueued) {
          throw postErr;
        }
      } finally {
        window.clearTimeout(postTimeout);
        ac.signal.removeEventListener("abort", onUserAbort);
      }

      if (!pollJobId) throw new Error("Rank job did not start");

      setLoadProgress({
        phase: "prepare",
        done: 0,
        total: 1,
        label: startBody.alreadyRunning
          ? "Attaching to rank already running on the server…"
          : "Rank job queued — reading progress…",
      });

      while (!ac.signal.aborted) {
        const pollRes = await fetch(`/api/industry/suggestions?jobId=${encodeURIComponent(pollJobId)}`, {
          signal: ac.signal,
          cache: "no-store",
        });
        const job = (await pollRes.json().catch(() => ({}))) as SuggestionsJobPoll & { error?: string };
        if (!pollRes.ok) throw new Error(job.error ?? `HTTP ${pollRes.status}`);

        applyJobProgress(job.progress);

        if (job.status === "done") {
          if (job.payload) setPayload(job.payload);
          void loadSaved();
          break;
        }
        if (job.status === "error") throw new Error(job.error ?? "Rank failed");

        await sleep(POLL_MS);
      }
    } catch (e) {
      const aborted =
        ac.signal.aborted || (e instanceof DOMException && e.name === "AbortError");
      if (aborted) {
        if (!jobQueued) {
          setError(
            "Server did not acknowledge rank within 2 minutes — restart the dev server, hard-refresh, open Production ideas again (warms the rank module), then Rank blueprints.",
          );
        }
        return;
      }
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (loadAbortRef.current === ac) loadAbortRef.current = null;
      setBusy(false);
      setLoadProgress(null);
      loadStartedAtRef.current = null;
    }
  }, [buyHubStationId, sellHubStationId, installStationId, includeBpc, minSoldVolume30d, maxSpendIsk, loadSaved]);

  useEffect(() => {
    if (!busy) return;
    const id = window.setInterval(() => {
      const started = loadStartedAtRef.current;
      if (started) setLoadElapsedSec(Math.floor((Date.now() - started) / 1000));
      const lastAt = lastProgressAtRef.current;
      if (lastAt && Date.now() - lastAt >= STALL_HINT_MS) setLoadStalledHint(true);
    }, 1000);
    return () => window.clearInterval(id);
  }, [busy]);

  useEffect(() => {
    if (!active || busy) return;
    void loadSaved();
    const onFocus = () => void loadSaved();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [active, busy, loadSaved]);

  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    void fetch("/api/industry/suggestions/warm", { cache: "no-store" }).catch(() => undefined);
    void (async () => {
      try {
        const res = await fetch("/api/trade/settings");
        if (!res.ok) return;
        const data = (await res.json()) as { settings: TradeSettings; syncMeta?: TradeMarketSyncMeta | null };
        if (cancelled) return;
        setTradeSettings(data.settings);
        setSyncMeta(data.syncMeta ?? null);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [active]);

  async function syncMarket() {
    if (!syncSettings) return;
    setSyncing(true);
    setSyncMessage(null);
    try {
      const res = await fetch("/api/trade/sync", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ settings: syncSettings }) });
      const data = (await res.json()) as { error?: string; meta?: TradeMarketSyncMeta | null; result?: { ordersCount: number } };
      if (!res.ok) throw new Error(data.error ?? `Sync HTTP ${res.status}`);
      setSyncMeta(data.meta ?? null);
      setSyncMessage(`Synced ${num(data.result?.ordersCount ?? data.meta?.ordersCount ?? 0)} orders.`);
    } catch (e) {
      setSyncMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }

  const productionJobs = payload?.jobs.production ?? [];
  const slots = payload?.jobs.slots;

  function planSuggestion(row: IndustrySuggestionRow) {
    const runs =
      row.suggestedRuns > 0
        ? row.suggestedRuns
        : row.runsRemaining != null && row.runsRemaining > 0
          ? Math.min(row.runsRemaining, 1)
          : 1;
    addPlanned({
      blueprintTypeId: row.blueprintTypeId,
      blueprintName: row.blueprintName,
      productName: row.productName,
      me: row.me,
      te: row.te,
      runs,
    });
  }

  const selectClass =
    "mt-1 block w-full min-w-[6.5rem] rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1.5 text-[#e8eef6]";
  const inputClass =
    "mt-1 block w-full rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1.5 text-[#e8eef6]";

  return (
    <div className="space-y-6">
      <section className="rounded-lg border border-[#243044] bg-[#0d131c] p-4">
        <div className="flex flex-col gap-4 xl:flex-row xl:items-stretch xl:justify-between">
          <fieldset className="grid min-w-0 flex-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <div className="space-y-2 sm:col-span-2 xl:col-span-3">
              <p className="text-[10px] font-medium uppercase tracking-wide text-[#6d7f9c]">Trade hubs</p>
              <div className="flex flex-wrap gap-3">
                <label className="min-w-[7rem] flex-1 text-sm text-[#8b9bb4] sm:max-w-[11rem]">
                  Buy materials at
                  <select
                    value={buyHubStationId}
                    onChange={(e) => setBuyHubStationId(Number(e.target.value))}
                    className={selectClass}
                  >
                    {TRADE_HUBS.map((h) => (
                      <option key={h.stationId} value={h.stationId}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="min-w-[7rem] flex-1 text-sm text-[#8b9bb4] sm:max-w-[11rem]">
                  Sell product at
                  <select
                    value={sellHubStationId}
                    onChange={(e) => setSellHubStationId(Number(e.target.value))}
                    className={selectClass}
                  >
                    {TRADE_HUBS.map((h) => (
                      <option key={h.stationId} value={h.stationId}>
                        {h.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            <div className="space-y-2 sm:col-span-2 xl:col-span-3">
              <p className="text-[10px] font-medium uppercase tracking-wide text-[#6d7f9c]">NPC install</p>
              <InstallStationPicker
                className="max-w-3xl"
                stationId={installStationId}
                stationName={installStationName}
                characterId={payload?.characterId ?? null}
                onChange={setInstallStation}
              />
            </div>

            <div className="space-y-2 sm:col-span-2 xl:col-span-3">
              <p className="text-[10px] font-medium uppercase tracking-wide text-[#6d7f9c]">Ranking limits</p>
              <div className="flex flex-wrap items-end gap-3">
                <label className="w-28 text-sm text-[#8b9bb4]">
                  Min sold (30d)
                  <input
                    type="number"
                    min={0}
                    value={minSoldVolume30d}
                    onChange={(e) => setMinSoldVolume30d(e.target.value)}
                    className={inputClass}
                    title="Minimum units sold in the sell region over the last 30 days"
                  />
                </label>
                <label className="w-32 text-sm text-[#8b9bb4]">
                  Max spend
                  <input
                    type="text"
                    value={maxSpendCap}
                    onChange={(e) => setMaxSpendCap(e.target.value)}
                    placeholder="e.g. 180m"
                    className={inputClass}
                    title="Per-plan cap: materials (incl. broker) + NPC job install per run. Jobs over one run's cost are hidden; suggest runs are capped to fit."
                  />
                </label>
                <label className="flex h-[2.375rem] items-center gap-2 pb-0.5 text-sm text-[#8b9bb4]">
                  <input
                    type="checkbox"
                    checked={includeBpc}
                    onChange={(e) => setIncludeBpc(e.target.checked)}
                    className="rounded border-[#2a3a51]"
                  />
                  Include BPCs
                </label>
              </div>
            </div>
          </fieldset>

          <div className="flex shrink-0 flex-col justify-between gap-3 border-t border-[#243044] pt-4 xl:w-52 xl:border-l xl:border-t-0 xl:pl-4 xl:pt-0">
            <div className="flex flex-wrap gap-2 xl:flex-col">
              <button
                type="button"
                className="btn-accent flex-1 xl:w-full"
                disabled={syncing || !syncSettings}
                onClick={() => void syncMarket()}
              >
                {syncing ? "Syncing…" : "Sync market"}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void load()}
                className="flex-1 rounded border border-[#3d4f6a] bg-[#1a2433] px-3 py-1.5 text-sm font-medium text-[#e8eef6] enabled:hover:bg-[#222e42] disabled:opacity-40 xl:w-full"
              >
                {busy ? "Ranking…" : payload ? "Re-rank" : "Rank blueprints"}
              </button>
            </div>
            <div className="text-[10px] leading-snug text-[#6d7f9c] xl:text-right">
              {!cacheReady ? (
                <span className="text-[#f0c75e]">Sync hubs for fresh prices before ranking</span>
              ) : (
                <span>Rank saves results per character; market cache is shared across alts on this install.</span>
              )}
              {syncMessage ? <p className="mt-1 text-[#f0c75e]">{syncMessage}</p> : null}
            </div>
          </div>
        </div>
      </section>

      <p className="text-xs text-[#8b9bb4]">
        Pick an install station for job fees. Ranking sorts by <strong className="font-normal text-[#c5d0e0]">score</strong>{" "}
        (margin × liquidity from sold 30d and days stock). <strong className="font-normal text-[#c5d0e0]">Suggest runs</strong>{" "}
        caps batches: bulk only when hub days stock &lt; 5; at 7+ days listed depth vs regional sales, suggestions are
        zero or a small trickle. Re-rank after updates. Plan run uses the suggested count.
        {maxSpendCap.trim() ? (
          <>
            {" "}
            {maxSpendIsk != null ? (
              <>
                <strong className="font-normal text-[#c5d0e0]">Max spend {isk(maxSpendIsk)}</strong> filters out
                blueprints whose single-run cost exceeds the cap and limits suggested runs.
              </>
            ) : (
              <span className="text-[#f0c75e]">Max spend not recognized — use e.g. 180m or 1.5b</span>
            )}
          </>
        ) : null}
      </p>

      {savedMeta && !busy ? (
        <p className="text-xs text-[#8b9bb4]">
          {savedMeta.scoredLocally ? "Margins from app market cache + " : "Saved rank for "}
          {payload?.characterName ?? "character"}
          {savedMeta.scoredLocally ? " skills (no EVE calls)" : ""} —{" "}
          {savedMeta.marketBuiltAt
            ? `Market ${new Date(savedMeta.marketBuiltAt).toLocaleString()}`
            : new Date(savedMeta.rankedAt).toLocaleString()}
          {!savedParamsMatch ? (
            <span className="text-[#f0c75e]"> · Filters differ from this save — Re-rank to refresh</span>
          ) : syncMeta?.lastSyncAt && savedMeta.tradeSyncAt && syncMeta.lastSyncAt !== savedMeta.tradeSyncAt ? (
            <span className="text-[#f0c75e]"> · Market synced since rank — Re-rank for new prices</span>
          ) : null}
        </p>
      ) : null}
      {payload ? (
        <div className="flex flex-wrap gap-4 text-xs text-[#6d7f9c]">
          <span>
            Mfg slots {slots?.manufacturing.used ?? 0}/{slots?.manufacturing.capacity ?? 0}
          </span>
          <span>
            Ranked {payload.suggestions.length} of {payload.scanned} scanned ({payload.skipped} skipped)
          </span>
        </div>
      ) : null}

      <IndustryProductionQueueSection
        characterId={characterId}
        productionJobs={productionJobs}
        buyHubStationId={buyHubStationId}
        sellHubStationId={sellHubStationId}
        installStationId={installStationId}
        plannedJobs={plannedJobs}
        onRemovePlanned={removePlanned}
        onUpdatePlannedRuns={updatePlannedRuns}
        onClearPlanned={clearPlanned}
      />

      <section>
        <div className="mb-2">
          <h3 className="text-sm font-semibold text-[#e8eef6]">Production ideas</h3>
        </div>
        {error ? <p className="mb-2 text-sm text-[#e07a7a]">{error}</p> : null}
        {busy && loadProgress ? (
          <div className="mb-3 rounded border border-[#2a3a51] bg-[#121a27] px-3 py-2 text-xs text-[#8b9bb4]">
            <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[#e8eef6]">
                {loadProgress.phase === "prepare"
                  ? `Batch prep (${loadProgress.done}/${loadProgress.total || "?"}) — one pass for all BPOs`
                  : `Scoring ideas (${loadProgress.done}/${loadProgress.total || "?"}) — no extra EVE calls`}
              </span>
              <span className="tabular-nums text-[#6d7f9c]">{loadElapsedSec}s</span>
            </div>
            {loadProgress.total > 0 ? (
              <div className="mb-1.5 h-1.5 overflow-hidden rounded-full bg-[#1e2a3d]">
                <div
                  className="h-full rounded-full bg-[#f0c75e] transition-[width] duration-300"
                  style={{
                    width: `${Math.min(100, Math.round((loadProgress.done / loadProgress.total) * 100))}%`,
                  }}
                />
              </div>
            ) : null}
            {loadProgress.label ? (
              <p className="truncate text-[10px] text-[#6d7f9c]" title={loadProgress.label}>
                Step: {loadProgress.label}
              </p>
            ) : null}
            {loadElapsedSec >= LONG_RUN_HINT_SEC ? (
              <p className="mt-1 text-[10px] text-[#8b9bb4]">
                Batch prep fetches ESI sales history once per product; scoring is local. Restart dev server after pulling updates.
                You can cancel and try again after a dev server refresh if the step never changes.
              </p>
            ) : null}
            {loadStalledHint ? (
              <p className="mt-1 text-[10px] text-[#f0c75e]">
                No step change for a while — the server may be on a slow ESI history fetch. If this persists beyond
                ~5 minutes, cancel and check the terminal for errors.
              </p>
            ) : null}
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={cancelLoad}
                className="text-[10px] text-[#e07a7a] hover:underline"
              >
                Cancel rank
              </button>
            </div>
          </div>
        ) : null}
        <DataTable
          tableId="industry.suggestions.rank"
          columns={[
            ...suggestionColumns,
            {
              id: "actions",
              label: "",
              render: (r) => (
                <div className="flex flex-col gap-1">
                  <button
                    type="button"
                    className="text-xs text-[#f0c75e] hover:underline"
                    onClick={() => planSuggestion(r)}
                  >
                    Plan run
                  </button>
                  {onAnalyzeBlueprint ? (
                    <button
                      type="button"
                      className="text-xs text-[#8b9bb4] hover:underline"
                      onClick={() => onAnalyzeBlueprint(r.blueprintTypeId)}
                    >
                      Speculate
                    </button>
                  ) : null}
                </div>
              ),
            },
          ]}
          rows={payload?.suggestions ?? []}
          getRowKey={(r) => String(r.blueprintTypeId)}
          defaultSortColumn="rank"
          defaultSortDir="asc"
          emptyMessage={
            busy ? (
              <p className="text-sm text-[#8b9bb4]">Waiting for ranked results…</p>
            ) : (
              <p className="text-sm text-[#8b9bb4]">
                No results yet — set hubs and filters above, sync market if needed, then use Rank blueprints.
              </p>
            )
          }
        />
      </section>
    </div>
  );
}