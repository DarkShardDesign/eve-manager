"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Collapsible } from "@/components/collapsible";
import { IndustryBlueprintTable } from "@/components/industry-blueprint-table";
import { SearchField } from "@/components/search-field";
import {
  compareBlueprintCategories,
  groupIndustryBlueprintStacks,
  type IndustryBlueprintRow,
  type IndustryBlueprintsPayload,
} from "@/lib/industry-shared";

function tableIdForCategory(category: string): string {
  return `industry.blueprints.${category.replace(/\W+/g, "_").toLowerCase()}`;
}

export function IndustryBlueprintsPanel({ active }: { active: boolean }) {
  const [data, setData] = useState<IndustryBlueprintsPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [bpoOnly, setBpoOnly] = useState(true);

  const load = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/industry/blueprints");
      const body = (await res.json()) as IndustryBlueprintsPayload & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      setData(body);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setData(null);
    } finally {
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void load();
  }, [active, load]);

  const filtered = useMemo(() => {
    if (!data) return [];
    let rows = data.rows;
    if (bpoOnly) rows = rows.filter((r) => r.kind === "BPO");
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.typeName.toLowerCase().includes(q) ||
        String(r.typeId).includes(q) ||
        r.ownerLabel.toLowerCase().includes(q) ||
        r.categoryLabel.toLowerCase().includes(q),
    );
  }, [data, query, bpoOnly]);

  const grouped = useMemo(() => {
    const map = new Map<string, IndustryBlueprintRow[]>();
    for (const row of filtered) {
      const key = row.categoryLabel;
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    return [...map.entries()].sort(([a], [b]) => compareBlueprintCategories(a, b));
  }, [filtered]);

  function categorySubtitle(rows: IndustryBlueprintRow[]): string {
    const stacks = groupIndustryBlueprintStacks(rows);
    const types = stacks.length;
    const copies = rows.length;
    if (types === copies) return `${copies} blueprint${copies === 1 ? "" : "s"}`;
    return `${types} type${types === 1 ? "" : "s"} · ${copies} cop${copies === 1 ? "y" : "ies"}`;
  }

  const searching = query.trim().length > 0;

  return (
    <div>
      <p className="mb-3 max-w-3xl text-sm text-[#8b9bb4]">
        Blueprints grouped by item category (Ships, Modules, Charges, …). Multiple copies of the same type (owner, ME,
        TE) collapse into one row — expand to see each copy. BPC stacks show total runs on the summary row. First load
        resolves blueprint products and type metadata (ESI + Everef) for grouping.
      </p>
      {data?.characterName ? (
        <p className="mb-2 text-[10px] text-[#6d7f9c]">
          Character: {data.characterName}
          {data.characterLastSync ? ` · synced ${new Date(data.characterLastSync).toLocaleString()}` : " · not synced"}
          {data.corporationName ? ` · Corp: ${data.corporationName}` : ""}
          {data.corporationLastSync
            ? ` · corp synced ${new Date(data.corporationLastSync).toLocaleString()}`
            : data.corporationId
              ? " · corp not synced"
              : ""}
        </p>
      ) : null}
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <SearchField value={query} onChange={setQuery} placeholder="Filter blueprints…" className="max-w-md" />
        <label className="flex cursor-pointer items-center gap-2 text-sm text-[#8b9bb4]">
          <input
            type="checkbox"
            checked={bpoOnly}
            onChange={(e) => setBpoOnly(e.target.checked)}
            className="rounded border-[#2a3a51]"
          />
          BPO only
        </label>
        <button
          type="button"
          disabled={busy}
          onClick={() => void load()}
          className="rounded border border-[#2a3a51] px-3 py-1.5 text-sm text-[#e8eef6] enabled:hover:bg-[#151d2b] disabled:opacity-40"
        >
          Refresh
        </button>
      </div>

      {busy ? <p className="text-sm text-[#8b9bb4]">Loading blueprints…</p> : null}
      {error ? <p className="text-sm text-[#e07a7a]">{error}</p> : null}
      {!busy && !error && filtered.length === 0 ? (
        <p className="text-sm text-[#8b9bb4]">No blueprints in cache — sync character and/or corporation from ESI.</p>
      ) : null}
      {grouped.length > 0 ? (
        <div className="space-y-2">
          {grouped.map(([category, rows]) => (
            <Collapsible
              key={category}
              title={category}
              subtitle={categorySubtitle(rows)}
              forceOpen={searching}
              defaultOpen={category === "Ships" || category === "Modules"}
            >
              <IndustryBlueprintTable tableId={tableIdForCategory(category)} rows={rows} />
            </Collapsible>
          ))}
        </div>
      ) : null}
    </div>
  );
}