"use client";

import { useMemo, useState, type ReactNode } from "react";
import { ColumnPad, ColumnPickerHead, useTableColumns, type TableColumn } from "@/components/column-picker";
import { sortRows, type SortDir, type Sortable } from "@/lib/table-sort";

export type DataTableColumn<T> = TableColumn & {
  sortable?: boolean;
  align?: "left" | "right";
  sortValue?: (row: T) => Sortable;
  render: (row: T) => ReactNode;
  headerClassName?: string;
  cellClassName?: string;
};

type Props<T> = {
  tableId: string;
  columns: DataTableColumn<T>[];
  rows: T[];
  getRowKey: (row: T) => string | number;
  defaultSortColumn?: string;
  defaultSortDir?: SortDir;
  emptyMessage?: ReactNode;
  className?: string;
  wrapperClassName?: string;
  getRowClassName?: (row: T) => string | undefined;
};

export function DataTable<T>({
  tableId,
  columns,
  rows,
  getRowKey,
  defaultSortColumn,
  defaultSortDir = "asc",
  emptyMessage,
  className = "w-full text-sm",
  wrapperClassName,
  getRowClassName,
}: Props<T>) {
  const meta = columns.map(({ id, label, locked, defaultHidden }) => ({ id, label, locked, defaultHidden }));
  const cols = useTableColumns(tableId, meta);
  const firstSortable = columns.find((c) => c.sortable !== false)?.id ?? columns[0]?.id ?? null;
  const [sortKey, setSortKey] = useState<string | null>(defaultSortColumn ?? firstSortable);
  const [sortDir, setSortDir] = useState<SortDir>(defaultSortDir);

  const valueFor = useMemo(() => {
    const map = new Map(columns.map((c) => [c.id, c]));
    return (row: T, columnId: string): Sortable => {
      const col = map.get(columnId);
      if (!col) return null;
      if (col.sortValue) return col.sortValue(row);
      return null;
    };
  }, [columns]);

  const sorted = useMemo(
    () => sortRows(rows, sortKey, sortDir, valueFor),
    [rows, sortKey, sortDir, valueFor],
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

  if (!rows.length) {
    return emptyMessage ? <>{emptyMessage}</> : null;
  }

  const visible = columns.filter((c) => cols.show(c.id));

  const table = (
    <table className={className}>
      <thead className="text-left text-[11px] uppercase text-[#8b9bb4]">
        <tr>
          {visible.map((col) => (
            <th
              key={col.id}
              className={`px-2 py-1 ${col.align === "right" ? "text-right" : ""} ${col.headerClassName ?? ""}`}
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
        {sorted.map((row) => (
          <tr key={getRowKey(row)} className={`border-t border-[#1d2838] ${getRowClassName?.(row) ?? ""}`}>
            {visible.map((col) => (
              <td
                key={col.id}
                className={`px-2 py-1.5 ${col.align === "right" ? "text-right tabular-nums" : ""} ${col.cellClassName ?? ""}`}
              >
                {col.render(row)}
              </td>
            ))}
            <ColumnPad />
          </tr>
        ))}
      </tbody>
    </table>
  );

  if (wrapperClassName) {
    return <div className={wrapperClassName}>{table}</div>;
  }
  return table;
}

function SortIndicator({ active, dir }: { active: boolean; dir: SortDir }) {
  if (!active) return <span className="text-[#6d7f9c] opacity-60">↕</span>;
  return <span className="text-[#f0c75e]">{dir === "desc" ? "↓" : "↑"}</span>;
}