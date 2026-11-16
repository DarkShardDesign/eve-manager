"use client";

import { num } from "@/lib/format";
import type { CorporationSummary } from "@/lib/types";

type Props = {
  corporations: CorporationSummary[];
  selectedId: number | null;
  disabled?: boolean;
  onSelect: (corporationId: number) => void;
};

export function CorporationRoster({ corporations, selectedId, disabled, onSelect }: Props) {
  if (corporations.length === 0) {
    return (
      <aside className="flex w-72 shrink-0 flex-col border-r border-[#243044] bg-[#101826] p-3">
        <p className="text-xs text-[#8b9bb4]">
          No corporations yet. Link characters in a corp under <strong className="text-[#e8eef6]">Accounts</strong>.
        </p>
      </aside>
    );
  }

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-[#243044] bg-[#101826]">
      <div className="border-b border-[#243044] px-3 py-2">
        <p className="text-[10px] uppercase tracking-wide text-[#8b9bb4]">Corporations</p>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2 space-y-1">
        {corporations.map((corp) => {
          const active = corp.corporationId === selectedId;
          return (
            <button
              key={corp.corporationId}
              type="button"
              disabled={disabled}
              onClick={() => onSelect(corp.corporationId)}
              className={`flex w-full gap-2 rounded border p-2 text-left text-xs transition-colors ${
                active
                  ? "border-[#8a7028] bg-[#1e2c40]"
                  : "border-transparent bg-[#121a27] hover:border-[#2a3a51] hover:bg-[#151d2b]"
              }`}
            >
              <img
                src={`https://images.evetech.net/corporations/${corp.corporationId}/logo?size=64`}
                alt=""
                className="h-11 w-11 shrink-0 rounded"
              />
              <div className="min-w-0 flex-1">
                <p className={`truncate text-sm font-medium ${active ? "text-[#f0c75e]" : "text-[#e8eef6]"}`}>
                  {corp.ticker ? `[${corp.ticker}] ` : ""}
                  {corp.name}
                </p>
                <p className="text-[11px] text-[#8b9bb4]">
                  {corp.memberCount != null ? `${num(corp.memberCount)} members` : "Members —"}
                  {corp.linkedCharacters ? ` · ${corp.linkedCharacters} linked` : ""}
                </p>
                {corp.allianceName ? (
                  <p className="truncate text-[10px] text-[#6d7f9c]">{corp.allianceName}</p>
                ) : null}
              </div>
            </button>
          );
        })}
      </div>
    </aside>
  );
}