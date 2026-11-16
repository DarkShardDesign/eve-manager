"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ColumnPad, ColumnPickerHead, useTableColumns, type TableColumn } from "@/components/column-picker";
import { sortRows, type SortDir, type Sortable } from "@/lib/table-sort";
import {
  flattenBlueprintStacks,
  groupIndustryBlueprintStacks,
  stackLocationLabel,
  type IndustryBlueprintRow,
  type IndustryBlueprintViewRow,
} from "@/lib/industry-shared";

type ColMeta = TableColumn & {
  sortable?: boolean;
  align?: "left" | "right";
  sortValue?: (view: IndustryBlueprintViewRow) => Sortable;
  render: (view: IndustryBlueprintViewRow, expanded: boolean, onToggle: () => void) => ReactNode;
};

const columns: ColMeta[] = [
  {
    id: "expand",
    label: "",
    locked: true,
    sortable: false,
    render: (view, expanded, onToggle) => {
      if (view.variant === "single") return <span className="inline-block w-4" />;
      if (view.variant === "detail") return <span className="inline-block w-4" />;
      return (
        <button
          type="button"
          className="w-4 text-[#8b9bb4] hover:text-[#f0c75e]"
          aria-expanded={expanded}
          onClick={onToggle}
        >
          {expanded ? "▾" : "▸"}
        </button>
      );
    },
  },
  {
    id: "owner",
    label: "Owner",
    sortable: true,
    sortValue: (v) => rowOf(v).ownerLabel,
    render: (view) => {
      const r = rowOf(view);
      const muted = view.variant === "detail";
      return (
        <span
          className={muted ? "text-[#6d7f9c]" : r.owner === "character" ? "text-[#f0c75e]" : "text-[#7dce9a]"}
        >
          {muted ? "—" : r.ownerLabel}
        </span>
      );
    },
  },
  {
    id: "kind",
    label: "Kind",
    sortable: true,
    sortValue: (v) => rowOf(v).kind,
    render: (view) => {
      const r = rowOf(view);
      if (view.variant === "detail") return <span className="text-[#6d7f9c]">—</span>;
      if (view.variant === "stack" && view.stack.copyCount > 1) {
        return (
          <span className="text-[#8b9bb4]" title={`${view.stack.copyCount} copies`}>
            {r.kind} ×{view.stack.copyCount}
          </span>
        );
      }
      return <span className="text-[#8b9bb4]">{r.kind}</span>;
    },
  },
  {
    id: "item",
    label: "Blueprint",
    sortable: true,
    sortValue: (v) => rowOf(v).typeName,
    render: (view) => {
      const r = rowOf(view);
      if (view.variant === "detail") {
        return (
          <span className="pl-3 text-xs text-[#8b9bb4]" title={`Item ${r.itemId}`}>
            Copy · {r.itemId.slice(-8)}
          </span>
        );
      }
      return (
        <span className="text-[#e8eef6]" title={`Type ${r.typeId} · ${r.groupName}`}>
          {r.typeName}
        </span>
      );
    },
  },
  {
    id: "me",
    label: "ME",
    sortable: true,
    align: "right",
    sortValue: (v) => rowOf(v).materialEfficiency,
    render: (view) => (view.variant === "detail" ? "" : rowOf(view).materialEfficiency),
  },
  {
    id: "te",
    label: "TE",
    sortable: true,
    align: "right",
    sortValue: (v) => rowOf(v).timeEfficiency,
    render: (view) => (view.variant === "detail" ? "" : rowOf(view).timeEfficiency),
  },
  {
    id: "runs",
    label: "Runs",
    sortable: true,
    align: "right",
    sortValue: (v) => runsSortValue(v),
    render: (view) => {
      if (view.variant === "stack") {
        const { stack } = view;
        if (stack.totalRuns == null) return "∞";
        return (
          <span title="Total runs across copies">{stack.totalRuns}</span>
        );
      }
      const r = rowOf(view);
      return r.runs < 0 ? "∞" : r.runs;
    },
  },
  {
    id: "location",
    label: "Location",
    sortable: true,
    sortValue: (v) => locationSortValue(v),
    render: (view) => {
      let label: string;
      let placeId: string | undefined;
      if (view.variant === "stack") {
        label = stackLocationLabel(view.stack.copies);
        placeId = undefined;
      } else {
        const r = rowOf(view);
        label = r.locationName;
        placeId = r.locationId;
      }
      return (
        <span className="text-xs text-[#8b9bb4]" title={placeId ? `Place ${placeId}` : undefined}>
          {label}
        </span>
      );
    },
  },
];

function rowOf(view: IndustryBlueprintViewRow): IndustryBlueprintRow {
  if (view.variant === "stack") return view.stack.representative;
  return view.row;
}

function runsSortValue(view: IndustryBlueprintViewRow): Sortable {
  if (view.variant === "stack") {
    if (view.stack.totalRuns == null) return Number.MAX_SAFE_INTEGER;
    return view.stack.totalRuns;
  }
  const r = rowOf(view);
  return r.runs < 0 ? Number.MAX_SAFE_INTEGER : r.runs;
}

function locationSortValue(view: IndustryBlueprintViewRow): Sortable {
  if (view.variant === "stack") return stackLocationLabel(view.stack.copies);
  return rowOf(view).locationName;
}

type Props = {
  tableId: string;
  rows: IndustryBlueprintRow[];
};

export function IndustryBlueprintTable({ tableId, rows }: Props) {
  const stacks = useMemo(() => groupIndustryBlueprintStacks(rows), [rows]);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());

  const toggle = (key: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const meta = columns.map(({ id, label, locked, defaultHidden }) => ({ id, label, locked, defaultHidden }));
  const cols = useTableColumns(tableId, meta);
  const [sortKey, setSortKey] = useState<string | null>("item");
  const [sortDir, setSortDir] = useState<SortDir>("asc");

  const sortedStacks = useMemo(
    () => sortRows(stacks, sortKey, sortDir, (stack, columnId) => {
      const col = columns.find((c) => c.id === columnId);
      if (!col?.sortValue) return null;
      const pseudo: IndustryBlueprintViewRow =
        stack.copyCount === 1
          ? { variant: "single", row: stack.copies[0]! }
          : { variant: "stack", stack };
      return col.sortValue(pseudo);
    }),
    [stacks, sortKey, sortDir],
  );

  const sortedFlat = useMemo(
    () => flattenBlueprintStacks(sortedStacks, expanded),
    [sortedStacks, expanded],
  );

  function onSort(columnId: string) {
    const col = columns.find((c) => c.id === columnId);
    if (!col || col.sortable === false) return;
    if (sortKey === columnId) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(columnId);
      setSortDir("asc");
    }
  }

  const visible = columns.filter((c) => cols.show(c.id));

  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-[11px] uppercase text-[#8b9bb4]">
          <tr>
            {visible.map((col) => (
              <th
                key={col.id}
                className={`px-2 py-1 ${col.align === "right" ? "text-right" : ""}`}
              >
                {col.sortable === false ? (
                  col.label
                ) : (
                  <button
                    type="button"
                    className={`inline-flex items-center gap-0.5 font-inherit uppercase tracking-wide hover:text-[#f0c75e] ${
                      col.align === "right" ? "ml-auto" : ""
                    }`}
                    onClick={() => onSort(col.id)}
                  >
                    {col.label}
                    <SortIndicator active={sortKey === col.id} dir={sortDir} />
                  </button>
                )}
              </th>
            ))}
            <ColumnPickerHead cols={cols} />
          </tr>
        </thead>
        <tbody>
          {sortedFlat.map((view) => {
            const key =
              view.variant === "single"
                ? `s:${view.row.owner}:${view.row.itemId}`
                : view.variant === "stack"
                  ? `h:${view.stack.key}`
                  : `d:${view.row.itemId}`;
            const stackKey = view.variant === "stack" ? view.stack.key : view.variant === "detail" ? view.stackKey : null;
            const isExpanded = stackKey != null && expanded.has(stackKey);
            return (
              <tr
                key={key}
                className={`border-t border-[#1d2838] ${view.variant === "detail" ? "bg-[#0f151f]" : ""}`}
              >
                {visible.map((col) => (
                  <td
                    key={col.id}
                    className={`px-2 py-1.5 ${col.align === "right" ? "text-right tabular-nums" : ""}`}
                  >
                    {col.render(
                      view,
                      isExpanded,
                      stackKey ? () => toggle(stackKey) : () => {},
                    )}
                  </td>
                ))}
                <ColumnPad />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SortIndicator({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) return <span className="text-[#4a5a72]">↕</span>;
  return <span className="text-[#f0c75e]">{dir === "asc" ? "↑" : "↓"}</span>;
}