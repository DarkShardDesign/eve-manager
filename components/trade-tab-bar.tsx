"use client";

import { TRADE_TAB_IDS, TRADE_TAB_LABELS, type TradeTabId } from "@/lib/trade-shared";

export function TradeTabBar({
  active,
  onChange,
}: {
  active: TradeTabId;
  onChange: (tab: TradeTabId) => void;
}) {
  return (
    <nav className="mb-4 flex flex-wrap gap-1 border-b border-[#243044] pb-2">
      {TRADE_TAB_IDS.map((tab) => (
        <button
          key={tab}
          type="button"
          onClick={() => onChange(tab)}
          className={`rounded px-3 py-1 text-sm ${
            active === tab
              ? "bg-[#1e2c40] text-[#f0c75e]"
              : "text-[#8b9bb4] hover:bg-[#151d2b] hover:text-[#e8eef6]"
          }`}
        >
          {TRADE_TAB_LABELS[tab]}
        </button>
      ))}
    </nav>
  );
}