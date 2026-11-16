"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { SearchField } from "@/components/search-field";
import { isk, num } from "@/lib/format";
import type { TradeFeeSummary, TradeOpportunity } from "@/lib/trade-shared";

const columns: DataTableColumn<TradeOpportunity>[] = [
  {
    id: "item",
    label: "Item",
    sortable: true,
    sortValue: (r) => r.typeName,
    render: (r) => (
      <span className="text-[#e8eef6]" title={`Type ${r.typeId}`}>
        {r.typeName}
      </span>
    ),
  },
  {
    id: "buy",
    label: "Buy at (sell order)",
    sortable: true,
    sortValue: (r) => r.buyPrice,
    render: (r) => (
      <div className="text-sm">
        <span className="tabular-nums text-[#e8eef6]">{isk(r.buyPrice)}</span>
        <span className="mt-0.5 block text-xs text-[#6d7f9c]">
          {r.buyLocationName} · {r.buyRegionName}
        </span>
      </div>
    ),
  },
  {
    id: "sell",
    label: "Sell at (buy order)",
    sortable: true,
    sortValue: (r) => r.sellPrice,
    render: (r) => (
      <div className="text-sm">
        <span className="tabular-nums text-[#e8eef6]">{isk(r.sellPrice)}</span>
        <span className="mt-0.5 block text-xs text-[#6d7f9c]">
          {r.sellLocationName} · {r.sellRegionName}
        </span>
      </div>
    ),
  },
  {
    id: "marginWithSkills",
    label: "Margin (w/ skills)",
    sortable: true,
    align: "right",
    sortValue: (r) => r.marginIskWithSkills,
    render: (r) => (
      <div className="text-right">
        <span className="tabular-nums text-[#7dce9a]">{isk(r.marginIskWithSkills)}</span>
        <span className="mt-0.5 block text-xs tabular-nums text-[#6d7f9c]">
          {r.marginPctWithSkills.toFixed(1)}%
        </span>
      </div>
    ),
  },
  {
    id: "marginWithoutSkills",
    label: "Margin (no skills)",
    sortable: true,
    align: "right",
    sortValue: (r) => r.marginIskWithoutSkills,
    render: (r) => (
      <div className="text-right">
        <span className="tabular-nums text-[#8b9bb4]">{isk(r.marginIskWithoutSkills)}</span>
        <span className="mt-0.5 block text-xs tabular-nums text-[#6d7f9c]">
          {r.marginPctWithoutSkills.toFixed(1)}%
        </span>
      </div>
    ),
  },
  {
    id: "jumps",
    label: "Jumps",
    sortable: true,
    align: "right",
    sortValue: (r) => r.jumps ?? 999_999,
    render: (r) => (
      <span className="tabular-nums" title={r.jumps == null ? "No route under security filters" : undefined}>
        {r.jumps == null ? "—" : num(r.jumps)}
      </span>
    ),
  },
  {
    id: "vol",
    label: "Volume",
    sortable: true,
    align: "right",
    sortValue: (r) => r.volume,
    render: (r) => <span className="tabular-nums">{num(r.volume)}</span>,
  },
];

type Props = {
  active: boolean;
  cacheReady: boolean;
  refreshKey: number;
};

export function TradeOpportunitiesPanel({ active, cacheReady, refreshKey }: Props) {
  const [rows, setRows] = useState<TradeOpportunity[]>([]);
  const [fees, setFees] = useState<TradeFeeSummary | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [needsSync, setNeedsSync] = useState(false);
  const [filter, setFilter] = useState("");

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/trade/opportunities?limit=300");
      const data = (await res.json()) as {
        opportunities?: TradeOpportunity[];
        needsSync?: boolean;
        fees?: TradeFeeSummary;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setRows(data.opportunities ?? []);
      setFees(data.fees ?? null);
      setNeedsSync(Boolean(data.needsSync));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setRows([]);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    if (!cacheReady) {
      setNeedsSync(true);
      setRows([]);
      return;
    }
    void load();
  }, [active, cacheReady, refreshKey, load]);

  const filtered = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) => r.typeName.toLowerCase().includes(q) || String(r.typeId).includes(q),
    );
  }, [rows, filter]);

  const feeLine = fees
    ? fees.characterName
      ? `Fees for ${fees.characterName}: Accounting ${fees.accountingLevel}, Broker Relations ${fees.brokerRelationsLevel} · tax ${fees.salesTaxPct.toFixed(2)}%, broker ${fees.brokerFeePct.toFixed(2)}%`
      : `No active character — “w/ skills” uses 0 Accounting / 0 Broker Relations. Sync a character for real skills.`
    : null;

  return (
    <div>
      <p className="mb-2 max-w-3xl text-sm text-[#8b9bb4]">
        Cross-location spreads after NPC broker fee (3% base) and sales tax (7.5% base), reduced by your active
        character&apos;s Accounting and Broker Relations. Jumps use ESI routes matching your security filters. Sorted by
        margin with skills.
      </p>
      {feeLine ? <p className="mb-3 text-[10px] text-[#6d7f9c]">{feeLine}</p> : null}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <SearchField
          value={filter}
          onChange={setFilter}
          placeholder="Filter opportunities…"
          className="max-w-md"
        />
        <button
          type="button"
          disabled={busy || !cacheReady}
          onClick={() => void load()}
          className="rounded border border-[#2a3a51] px-3 py-1.5 text-sm text-[#e8eef6] enabled:hover:bg-[#151d2b] disabled:opacity-40"
        >
          Refresh
        </button>
      </div>

      {busy ? <p className="text-sm text-[#8b9bb4]">Scanning cached orders…</p> : null}
      {error ? <p className="text-sm text-[#e07a7a]">{error}</p> : null}
      {needsSync && !busy ? (
        <p className="text-sm text-[#f0c75e]">Save filters and run Sync from ESI to list buy/sell trades.</p>
      ) : null}
      {!busy && !needsSync && filtered.length === 0 ? (
        <p className="text-sm text-[#8b9bb4]">No positive margins in cache for current filters.</p>
      ) : null}
      {filtered.length > 0 ? (
        <DataTable
          tableId="trade.opportunities"
          columns={columns}
          rows={filtered}
          getRowKey={(r) => `${r.typeId}:${r.buyLocationId}:${r.sellLocationId}`}
          defaultSortColumn="marginWithSkills"
          defaultSortDir="desc"
          wrapperClassName="overflow-x-auto rounded border border-[#243044]"
        />
      ) : null}
    </div>
  );
}