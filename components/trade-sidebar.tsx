"use client";

import { TRADE_HUBS, type TradeSettings } from "@/lib/trade-shared";

type TradeRegionRow = { regionId: number; name: string };

type Props = {
  settings: TradeSettings;
  regionHint: string | null;
  regionFilter: string;
  onRegionFilter: (v: string) => void;
  filteredRegions: TradeRegionRow[];
  settingsDirty: boolean;
  saveBusy: boolean;
  bootError: string | null;
  onPatch: (patch: Partial<TradeSettings>) => void;
  onToggleHub: (stationId: number) => void;
  onToggleRegion: (regionId: number) => void;
  onClearRegions: () => void;
  onSave: () => void;
};

export function TradeSidebar({
  settings,
  regionHint,
  regionFilter,
  onRegionFilter,
  filteredRegions,
  settingsDirty,
  saveBusy,
  bootError,
  onPatch,
  onToggleHub,
  onToggleRegion,
  onClearRegions,
  onSave,
}: Props) {
  return (
    <aside className="w-full shrink-0 border-b border-[#243044] bg-[#101826] p-4 lg:w-72 lg:border-b-0 lg:border-r">
      <h2 className="mb-3 text-xs font-semibold uppercase tracking-widest text-[#8b9bb4]">Filters</h2>

      <fieldset className="mb-4 space-y-2">
        <legend className="mb-1 text-xs text-[#6d7f9c]">Security</legend>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.includeHighSec}
            onChange={(e) => onPatch({ includeHighSec: e.target.checked })}
            className="rounded border-[#2a3a51]"
          />
          High sec (≥ 0.5)
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.includeLowSec}
            onChange={(e) => onPatch({ includeLowSec: e.target.checked })}
            className="rounded border-[#2a3a51]"
          />
          Low sec (&gt; 0)
        </label>
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.includeNullSec}
            onChange={(e) => onPatch({ includeNullSec: e.target.checked })}
            className="rounded border-[#2a3a51]"
          />
          Null sec
        </label>
        <label className="mt-2 flex cursor-pointer items-start gap-2 text-sm">
          <input
            type="checkbox"
            checked={settings.includeAllRegionSystems}
            onChange={(e) => onPatch({ includeAllRegionSystems: e.target.checked })}
            className="mt-0.5 rounded border-[#2a3a51]"
          />
          <span>
            All stations in region
            <span className="mt-0.5 block text-xs font-normal text-[#6d7f9c]">
              Include every market in synced regions that matches security above (FW fronts, staging, not just hubs).
            </span>
          </span>
        </label>
      </fieldset>

      <fieldset className="mb-4 space-y-2">
        <legend className="mb-1 text-xs text-[#6d7f9c]">Trade hubs</legend>
        {TRADE_HUBS.map((hub) => (
          <label key={hub.stationId} className="flex cursor-pointer items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={settings.hubStationIds.includes(hub.stationId)}
              onChange={() => onToggleHub(hub.stationId)}
              className="rounded border-[#2a3a51]"
            />
            <span className="text-[#e8eef6]">{hub.name}</span>
            <span className="text-xs text-[#6d7f9c]">{hub.regionName}</span>
          </label>
        ))}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="mb-1 text-xs text-[#6d7f9c]">Regions (optional)</legend>
        {regionHint ? <p className="text-xs text-[#8b9bb4]">{regionHint}</p> : null}
        <input
          type="search"
          value={regionFilter}
          onChange={(e) => onRegionFilter(e.target.value)}
          placeholder="Filter regions…"
          className="w-full rounded border border-[#2a3a51] bg-[#0c121c] px-2 py-1 text-xs text-[#e8eef6] placeholder:text-[#6d7f9c] focus:border-[#8a7028] focus:outline-none"
        />
        <div className="max-h-48 overflow-y-auto rounded border border-[#243044] bg-[#0c121c] p-1">
          {filteredRegions.length === 0 ? (
            <p className="px-2 py-1 text-xs text-[#6d7f9c]">No regions</p>
          ) : (
            filteredRegions.map((r) => (
              <label
                key={r.regionId}
                className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 text-xs hover:bg-[#151d2b]"
              >
                <input
                  type="checkbox"
                  checked={settings.regionIds.includes(r.regionId)}
                  onChange={() => onToggleRegion(r.regionId)}
                />
                <span className="truncate text-[#e8eef6]">{r.name}</span>
              </label>
            ))
          )}
        </div>
        {settings.regionIds.length > 0 ? (
          <button type="button" onClick={onClearRegions} className="text-xs text-[#8b9bb4] hover:text-[#e8eef6]">
            Clear {settings.regionIds.length} region{settings.regionIds.length === 1 ? "" : "s"}
          </button>
        ) : null}
      </fieldset>

      <div className="mt-4 flex flex-wrap gap-2">
        <button
          type="button"
          disabled={!settingsDirty || saveBusy}
          onClick={onSave}
          className="rounded bg-[#1e2c40] px-3 py-1.5 text-sm text-[#f0c75e] enabled:hover:bg-[#263652] disabled:opacity-40"
        >
          {saveBusy ? "Saving…" : "Save filters"}
        </button>
        {settingsDirty ? <span className="self-center text-xs text-[#f0c75e]">Unsaved changes</span> : null}
      </div>
      {bootError ? <p className="mt-2 text-xs text-[#e07a7a]">{bootError}</p> : null}
    </aside>
  );
}