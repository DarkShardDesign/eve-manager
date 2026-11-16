export type SortDir = "asc" | "desc";

export type Sortable = string | number | boolean | null | undefined;

export function compareSortable(a: Sortable, b: Sortable): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") {
    if (a === b) return 0;
    return a < b ? -1 : 1;
  }
  if (typeof a === "boolean" && typeof b === "boolean") {
    return Number(a) - Number(b);
  }
  return String(a).localeCompare(String(b), undefined, { numeric: true, sensitivity: "base" });
}

export function sortRows<T>(
  rows: T[],
  sortKey: string | null,
  dir: SortDir,
  valueFor: (row: T, columnId: string) => Sortable,
): T[] {
  if (!sortKey) return rows;
  const mul = dir === "asc" ? 1 : -1;
  return [...rows].sort((left, right) => mul * compareSortable(valueFor(left, sortKey), valueFor(right, sortKey)));
}

export function parseIsoSort(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}