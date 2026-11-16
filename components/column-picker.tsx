"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

export type TableColumn = {
  id: string;
  label: string;
  locked?: boolean;
  defaultHidden?: boolean;
};

export type TableColumnsApi = {
  columns: readonly TableColumn[];
  show: (id: string) => boolean;
  toggle: (id: string) => void;
  reset: () => void;
  showAll: () => void;
  visibleCount: number;
};

function storageKey(tableId: string) {
  return `evemanager.columns.${tableId}`;
}

function defaultHidden(columns: readonly TableColumn[]): Set<string> {
  return new Set(columns.filter((c) => c.defaultHidden && !c.locked).map((c) => c.id));
}

function parseStored(raw: string | null, columns: readonly TableColumn[]): Set<string> | null {
  if (!raw) return null;
  try {
    const ids = JSON.parse(raw) as unknown;
    if (!Array.isArray(ids)) return null;
    const valid = new Set(columns.map((c) => c.id));
    return new Set(ids.filter((id): id is string => typeof id === "string" && valid.has(id)));
  } catch {
    return null;
  }
}

export function useTableColumns(tableId: string, columns: readonly TableColumn[]): TableColumnsApi {
  const columnsRef = useRef(columns);
  columnsRef.current = columns;
  const [hidden, setHidden] = useState(() => defaultHidden(columns));

  useEffect(() => {
    const stored = parseStored(localStorage.getItem(storageKey(tableId)), columnsRef.current);
    if (stored) setHidden(stored);
  }, [tableId]);

  const persist = useCallback(
    (next: Set<string>) => {
      setHidden(next);
      try {
        localStorage.setItem(storageKey(tableId), JSON.stringify([...next]));
      } catch {
        /* private mode */
      }
    },
    [tableId],
  );

  const show = useCallback(
    (id: string) => {
      const col = columns.find((c) => c.id === id);
      if (!col || col.locked) return true;
      return !hidden.has(id);
    },
    [columns, hidden],
  );

  const toggle = useCallback(
    (id: string) => {
      const col = columnsRef.current.find((c) => c.id === id);
      if (!col || col.locked) return;
      persist(
        (() => {
          const next = new Set(hidden);
          if (next.has(id)) next.delete(id);
          else next.add(id);
          return next;
        })(),
      );
    },
    [hidden, persist],
  );

  const reset = useCallback(() => persist(defaultHidden(columnsRef.current)), [persist]);
  const showAll = useCallback(() => persist(new Set()), [persist]);

  const visibleCount = columns.filter((c) => show(c.id)).length;

  return useMemo(
    () => ({
      columns,
      show,
      toggle,
      reset,
      showAll,
      visibleCount,
    }),
    [columns, show, toggle, reset, showAll, visibleCount],
  );
}

export function ColumnPickerHead({
  cols,
  bg = "bg-[#101826]",
}: {
  cols: TableColumnsApi;
  bg?: string;
}) {
  return (
    <th className={`${bg} w-9 px-0.5 py-1 text-right font-normal`} aria-label="Columns">
      <ColumnPickerMenu cols={cols} />
    </th>
  );
}

export function ColumnPad() {
  return <td className="w-9 p-0" aria-hidden />;
}

function ColumnPickerMenu({ cols }: { cols: TableColumnsApi }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ top: 0, right: 8 });

  const place = useCallback(() => {
    const r = btnRef.current?.getBoundingClientRect();
    if (!r) return;
    const height = menuRef.current?.offsetHeight ?? 280;
    const flip = r.bottom + 8 + height > window.innerHeight && r.top > height + 8;
    setPos({
      top: flip ? Math.max(8, r.top - height - 6) : r.bottom + 6,
      right: Math.max(8, window.innerWidth - r.right),
    });
  }, []);

  useEffect(() => {
    if (!open) return;
    const id = requestAnimationFrame(place);
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="inline-flex h-7 w-7 items-center justify-center rounded text-[#8b9bb4] hover:bg-[#1e2c40] hover:text-[#f0c75e]"
        aria-haspopup="menu"
        aria-expanded={open}
        title="Show or hide columns"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
      >
        <BurgerIcon />
      </button>
      {open && typeof document !== "undefined"
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              style={{ top: pos.top, right: pos.right }}
              className="fixed z-[80] w-56 rounded border border-[#2a3a51] bg-[#121a27] py-1 text-left shadow-xl"
            >
              <p className="px-3 py-1.5 text-[10px] uppercase tracking-wide text-[#8b9bb4]">Columns</p>
              <div className="max-h-72 overflow-y-auto">
                {cols.columns.map((col) => (
                  <label
                    key={col.id}
                    className={`flex cursor-pointer items-center gap-2 px-3 py-1 text-xs text-[#e8eef6] hover:bg-[#1e2c40] ${
                      col.locked ? "cursor-default opacity-60" : ""
                    }`}
                  >
                    <input
                      type="checkbox"
                      className="accent-[#f0c75e]"
                      checked={cols.show(col.id)}
                      disabled={col.locked}
                      onChange={() => cols.toggle(col.id)}
                    />
                    <span>{col.label}</span>
                    {col.locked ? <span className="ml-auto text-[10px] text-[#8b9bb4]">fixed</span> : null}
                  </label>
                ))}
              </div>
              <div className="mt-1 flex gap-2 border-t border-[#243044] px-3 py-1.5">
                <button type="button" className="text-[11px] text-[#8b9bb4] hover:text-[#f0c75e]" onClick={cols.showAll}>
                  Show all
                </button>
                <button type="button" className="ml-auto text-[11px] text-[#8b9bb4] hover:text-[#f0c75e]" onClick={cols.reset}>
                  Reset
                </button>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

function BurgerIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <path fill="currentColor" d="M2 3.25h10v1.5H2zm0 3h10v1.5H2zm0 3h10v1.5H2z" />
    </svg>
  );
}