"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { isk, num } from "@/lib/format";
import type { CharacterIndustryJob } from "@/lib/types";
import type { PlannedJobEconomics, PlannedProductionJob, PlannedProductionSummary } from "@/lib/industry-shared";

type QueueRow =
  | { source: "live"; job: CharacterIndustryJob }
  | { source: "planned"; plan: PlannedProductionJob };

function storageKey(characterId: number) {
  return `industry-planned-jobs:${characterId}`;
}

function loadPlanned(characterId: number): PlannedProductionJob[] {
  try {
    const raw = sessionStorage.getItem(storageKey(characterId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as PlannedProductionJob[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function savePlanned(characterId: number, jobs: PlannedProductionJob[]) {
  try {
    sessionStorage.setItem(storageKey(characterId), JSON.stringify(jobs));
  } catch {
    /* ignore */
  }
}

export function usePlannedProductionJobs(characterId: number | null | undefined) {
  const [plannedJobs, setPlannedJobs] = useState<PlannedProductionJob[]>([]);

  useEffect(() => {
    if (!characterId) {
      setPlannedJobs([]);
      return;
    }
    setPlannedJobs(loadPlanned(characterId));
  }, [characterId]);

  useEffect(() => {
    if (!characterId) return;
    savePlanned(characterId, plannedJobs);
  }, [characterId, plannedJobs]);

  const addPlanned = useCallback((job: Omit<PlannedProductionJob, "id">) => {
    setPlannedJobs((prev) => [
      ...prev,
      { ...job, id: typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}` },
    ]);
  }, []);

  const removePlanned = useCallback((id: string) => {
    setPlannedJobs((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const updatePlannedRuns = useCallback((id: string, runs: number) => {
    setPlannedJobs((prev) =>
      prev.map((p) => (p.id === id ? { ...p, runs: Math.max(1, Math.round(runs)) } : p)),
    );
  }, []);

  const clearPlanned = useCallback(() => setPlannedJobs([]), []);

  return { plannedJobs, addPlanned, removePlanned, updatePlannedRuns, clearPlanned };
}

export function IndustryProductionQueueSection({
  characterId,
  productionJobs,
  buyHubStationId,
  sellHubStationId,
  installStationId,
  plannedJobs,
  onRemovePlanned,
  onUpdatePlannedRuns,
  onClearPlanned,
}: {
  characterId: number | null | undefined;
  productionJobs: CharacterIndustryJob[];
  buyHubStationId: number;
  sellHubStationId: number;
  installStationId: number | null;
  plannedJobs: PlannedProductionJob[];
  onRemovePlanned: (id: string) => void;
  onUpdatePlannedRuns: (id: string, runs: number) => void;
  onClearPlanned: () => void;
}) {
  const [planSummary, setPlanSummary] = useState<PlannedProductionSummary | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [copyMsg, setCopyMsg] = useState<string | null>(null);

  const planEconomicsById = useMemo(() => {
    const map = new Map<string, PlannedJobEconomics>();
    if (!planSummary?.jobLines) return map;
    for (const line of planSummary.jobLines) {
      if (line.planId) map.set(line.planId, line);
    }
    return map;
  }, [planSummary]);

  const queueRows = useMemo((): QueueRow[] => {
    const live: QueueRow[] = productionJobs.map((job) => ({ source: "live", job }));
    const planned: QueueRow[] = plannedJobs.map((plan) => ({ source: "planned", plan }));
    return [...live, ...planned];
  }, [productionJobs, plannedJobs]);

  useEffect(() => {
    if (!characterId || !plannedJobs.length) {
      setPlanSummary(null);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void (async () => {
        setPlanBusy(true);
        try {
          const res = await fetch("/api/industry/plan/summary", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              characterId,
              buyHubStationId,
              sellHubStationId,
              ...(installStationId ? { installStationId } : {}),
              jobs: plannedJobs.map((p) => ({
                planId: p.id,
                blueprintTypeId: p.blueprintTypeId,
                runs: p.runs,
                me: p.me,
                te: p.te,
              })),
            }),
          });
          const body = (await res.json()) as PlannedProductionSummary & { error?: string };
          if (!cancelled) {
            if (res.ok) setPlanSummary(body);
            else setPlanSummary(null);
          }
        } catch {
          if (!cancelled) setPlanSummary(null);
        } finally {
          if (!cancelled) setPlanBusy(false);
        }
      })();
    }, 400);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [characterId, buyHubStationId, sellHubStationId, installStationId, plannedJobs]);

  async function copyMultibuy() {
    if (!planSummary?.multibuyText) return;
    try {
      await navigator.clipboard.writeText(planSummary.multibuyText);
      setCopyMsg("Copied — paste into EVE Multi-Buy.");
    } catch {
      setCopyMsg("Could not copy to clipboard.");
    }
    window.setTimeout(() => setCopyMsg(null), 3000);
  }

  const queueColumns: DataTableColumn<QueueRow>[] = [
    {
      id: "status",
      label: "",
      sortValue: (r) => (r.source === "live" ? 0 : 1),
      render: (r) =>
        r.source === "live" ? (
          <span className="text-[10px] uppercase text-[#7dce9a]">Live</span>
        ) : (
          <span className="text-[10px] uppercase text-[#f0c75e]">Plan</span>
        ),
    },
    {
      id: "product",
      label: "Product",
      sortValue: (r) => (r.source === "live" ? r.job.productName : r.plan.productName),
      render: (r) =>
        r.source === "live" ? (
          <div>
            <div className="text-[#e8eef6]">{r.job.productName}</div>
            <div className="text-[10px] text-[#6d7f9c]">{r.job.blueprintName}</div>
          </div>
        ) : (
          <div>
            <div className="text-[#e8eef6]">{r.plan.productName}</div>
            <div className="text-[10px] text-[#6d7f9c]">
              {r.plan.blueprintName} · ME{r.plan.me} TE{r.plan.te}
            </div>
          </div>
        ),
    },
    {
      id: "runs",
      label: "Runs",
      align: "right",
      sortValue: (r) => (r.source === "live" ? r.job.runs : r.plan.runs),
      render: (r) =>
        r.source === "live" ? (
          num(r.job.runs)
        ) : (
          <input
            type="number"
            min={1}
            value={r.plan.runs}
            onChange={(e) => onUpdatePlannedRuns(r.plan.id, Number(e.target.value))}
            className="w-16 rounded border border-[#2a3a51] bg-[#0f151f] px-1 py-0.5 text-right tabular-nums text-[#e8eef6]"
          />
        ),
    },
    {
      id: "output",
      label: "Output",
      align: "right",
      sortValue: (r) =>
        r.source === "planned" ? (planEconomicsById.get(r.plan.id)?.expectedOutput ?? -1) : -1,
      render: (r) => {
        if (r.source !== "planned") return <span className="text-[#6d7f9c]">—</span>;
        const econ = planEconomicsById.get(r.plan.id);
        if (!econ) return <span className="text-[#6d7f9c]">{planBusy ? "…" : "—"}</span>;
        return (
          <div className="text-right">
            <div className="tabular-nums text-[#e8eef6]" title="Total units from all runs">
              {num(econ.expectedOutput)}
            </div>
            <div className="text-[10px] text-[#6d7f9c]">{num(econ.outputPerRun)} per run</div>
          </div>
        );
      },
    },
    {
      id: "profit",
      label: "Est. profit",
      align: "right",
      sortValue: (r) =>
        r.source === "planned" ? (planEconomicsById.get(r.plan.id)?.expectedProfitIsk ?? -Infinity) : -Infinity,
      render: (r) => {
        if (r.source !== "planned") return <span className="text-[#6d7f9c]">—</span>;
        const econ = planEconomicsById.get(r.plan.id);
        if (!econ) return <span className="text-[#6d7f9c]">{planBusy ? "…" : "—"}</span>;
        if (econ.expectedProfitIsk == null) return <span className="text-[#6d7f9c]">—</span>;
        return (
          <span
            className={`tabular-nums ${
              econ.expectedProfitIsk > 0 ? "text-[#7dce9a]" : econ.expectedProfitIsk < 0 ? "text-[#e07a7a]" : "text-[#e8eef6]"
            }`}
            title={
              econ.profitPerRun != null
                ? `${isk(econ.profitPerRun)} margin per run × ${num(econ.runs)} runs`
                : undefined
            }
          >
            {isk(econ.expectedProfitIsk)}
          </span>
        );
      },
    },
    {
      id: "ends",
      label: "Ends",
      sortValue: (r) => (r.source === "live" ? r.job.endDate ?? "" : ""),
      render: (r) =>
        r.source === "live" ? (
          <span className="text-[#d5deea]">{r.job.endDate ? new Date(r.job.endDate).toLocaleString() : "—"}</span>
        ) : (
          <span className="text-[#6d7f9c]">—</span>
        ),
    },
    {
      id: "location",
      label: "Location",
      sortValue: (r) => (r.source === "live" ? r.job.locationName : ""),
      render: (r) =>
        r.source === "live" ? (
          <span className="text-[#8b9bb4]">{r.job.locationName}</span>
        ) : (
          <span className="text-[#6d7f9c]">Planned</span>
        ),
    },
    {
      id: "actions",
      label: "",
      render: (r) =>
        r.source === "planned" ? (
          <button
            type="button"
            className="text-xs text-[#e07a7a] hover:underline"
            onClick={() => onRemovePlanned(r.plan.id)}
          >
            Remove
          </button>
        ) : null,
    },
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[#e8eef6]">Production queue</h3>
        {plannedJobs.length > 0 ? (
          <button type="button" className="text-xs text-[#8b9bb4] hover:text-[#e8eef6]" onClick={onClearPlanned}>
            Clear all planned
          </button>
        ) : null}
      </div>
      <p className="text-xs text-[#6d7f9c]">
        <span className="text-[#7dce9a]">Live</span> jobs from ESI ·{" "}
        <span className="text-[#f0c75e]">Plan</span> rows are what-if jobs for shopping lists (saved in this browser).
      </p>
      <DataTable
        tableId="industry.suggestions.queue"
        columns={queueColumns}
        rows={queueRows}
        getRowKey={(r) => (r.source === "live" ? `live-${r.job.jobId}` : `plan-${r.plan.id}`)}
        defaultSortColumn="ends"
        defaultSortDir="asc"
        getRowClassName={(r) => (r.source === "planned" ? "bg-[#1a2638]/60 border-l-2 border-l-[#f0c75e]" : undefined)}
        emptyMessage={
          <p className="text-sm text-[#8b9bb4]">No jobs — sync character from ESI or add planned runs from ideas below.</p>
        }
      />

      {plannedJobs.length > 0 ? (
        <div className="rounded border border-[#243044] bg-[#101826] p-4">
          <h4 className="mb-2 text-sm font-semibold text-[#e8eef6]">Planned job shopping list</h4>
          {planBusy ? <p className="mb-2 text-xs text-[#6d7f9c]">Calculating materials…</p> : null}
          {planSummary?.jobsIncomplete ? (
            <p className="mb-2 text-xs text-[#f0c75e]">
              {planSummary.jobsIncomplete} planned job(s) missing buy prices — sync hub market or check buy hub.
            </p>
          ) : null}
          {planSummary?.profitIncomplete ? (
            <p className="mb-2 text-xs text-[#f0c75e]">
              Expected profit may be incomplete — sync sell hub market or pick a sell hub above.
            </p>
          ) : null}
          <dl className="mb-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-5">
            <div>
              <dt className="text-[#8b9bb4]">Material total</dt>
              <dd className="tabular-nums text-[#e8eef6]">{isk(planSummary?.totalMaterialIsk)}</dd>
            </div>
            <div>
              <dt className="text-[#8b9bb4]">Materials (incl. broker)</dt>
              <dd className="tabular-nums text-[#e8eef6]">{isk(planSummary?.totalWithBrokerIsk)}</dd>
            </div>
            <div>
              <dt className="text-[#8b9bb4]">Job install (NPC)</dt>
              <dd className="tabular-nums text-[#e8eef6]">{isk(planSummary?.totalInstallationIsk ?? 0)}</dd>
            </div>
            <div>
              <dt className="text-[#8b9bb4]">Expected net profit</dt>
              <dd
                className={`tabular-nums ${
                  planSummary?.totalExpectedProfitIsk != null && planSummary.totalExpectedProfitIsk > 0
                    ? "text-[#7dce9a]"
                    : planSummary?.totalExpectedProfitIsk != null
                      ? "text-[#e07a7a]"
                      : "text-[#8b9bb4]"
                }`}
                title="Margin per run × runs — materials, NPC install, tax/broker, regional sell average when available"
              >
                {planSummary?.totalExpectedProfitIsk != null
                  ? isk(planSummary.totalExpectedProfitIsk)
                  : "—"}
              </dd>
            </div>
            <div>
              <dt className="text-[#8b9bb4]">Manufacturing runs</dt>
              <dd className="tabular-nums text-[#e8eef6]">{num(planSummary?.totalRuns ?? 0)}</dd>
            </div>
          </dl>
          {planSummary?.materials.length ? (
            <div className="mb-3 max-h-72 overflow-auto rounded border border-[#1d2838]">
              <table className="w-full text-sm">
                <caption className="border-b border-[#1d2838] bg-[#121a27] px-2 py-1.5 text-left text-[11px] text-[#8b9bb4]">
                  Combined materials for all planned jobs ({planSummary.materials.length} lines)
                </caption>
                <thead className="sticky top-0 bg-[#121a27] text-[11px] uppercase text-[#8b9bb4]">
                  <tr>
                    <th className="px-2 py-1 text-left">Material</th>
                    <th className="px-2 py-1 text-right">Qty</th>
                    <th className="px-2 py-1 text-right">Unit</th>
                    <th className="px-2 py-1 text-right">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {planSummary.materials.map((m) => (
                    <tr key={m.typeId} className="border-t border-[#1d2838]">
                      <td className="px-2 py-1 text-[#e8eef6]">{m.name}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{num(Math.ceil(m.quantity))}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{isk(m.unitPrice)}</td>
                      <td className="px-2 py-1 text-right tabular-nums">{isk(m.lineCost)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className="btn-accent" disabled={!planSummary?.multibuyText} onClick={() => void copyMultibuy()}>
              Copy Multi-Buy list
            </button>
            {copyMsg ? <span className="text-xs text-[#f0c75e]">{copyMsg}</span> : null}
            <span className="text-[10px] text-[#6d7f9c]">Pastes item name + quantity for EVE Multi-Buy</span>
          </div>
        </div>
      ) : null}
    </section>
  );
}