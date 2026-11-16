"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TradeMarketSearchPanel } from "@/components/trade-market-search-panel";
import { TradeOpportunitiesPanel } from "@/components/trade-opportunities-panel";
import { TradeSidebar } from "@/components/trade-sidebar";
import { TradeTabBar } from "@/components/trade-tab-bar";
import { num } from "@/lib/format";
import {
  syncMatchesFilters,
  type TradeItemPayload,
  type TradeMarketSyncMeta,
  type TradeSettings,
  type TradeTabId,
} from "@/lib/trade-shared";

type TradeRegionRow = { regionId: number; name: string };
type TypeHit = { typeId: number; name: string };

export function TradePage() {
  const [bootLoading, setBootLoading] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);
  const [settings, setSettings] = useState<TradeSettings | null>(null);
  const [regions, setRegions] = useState<TradeRegionRow[]>([]);
  const [regionFilter, setRegionFilter] = useState("");
  const [settingsDirty, setSettingsDirty] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);

  const [activeTab, setActiveTab] = useState<TradeTabId>("items");
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<TypeHit[]>([]);
  const [searchBusy, setSearchBusy] = useState(false);

  const [item, setItem] = useState<TradeItemPayload | null>(null);
  const [itemBusy, setItemBusy] = useState(false);
  const [itemError, setItemError] = useState<string | null>(null);
  const [selectedTypeId, setSelectedTypeId] = useState<number | null>(null);
  const [syncMeta, setSyncMeta] = useState<TradeMarketSyncMeta | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMessage, setSyncMessage] = useState<string | null>(null);
  const [opportunitiesRefreshKey, setOpportunitiesRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/trade/settings");
        if (!res.ok) throw new Error(`Settings HTTP ${res.status}`);
        const data = (await res.json()) as {
          settings: TradeSettings;
          regions: TradeRegionRow[];
          syncMeta?: TradeMarketSyncMeta | null;
        };
        if (cancelled) return;
        setSettings(data.settings);
        setRegions(data.regions);
        setSyncMeta(data.syncMeta ?? null);
      } catch (e) {
        if (!cancelled) setBootError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setBootLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const raw = query.trim();
    if (raw.length < 2 && !/^\d+$/.test(raw)) {
      setHits([]);
      return;
    }
    let cancelled = false;
    const t = window.setTimeout(() => {
      void (async () => {
        setSearchBusy(true);
        try {
          const res = await fetch(`/api/trade/search?q=${encodeURIComponent(raw)}&limit=24`);
          if (!res.ok) throw new Error(`Search HTTP ${res.status}`);
          const data = (await res.json()) as { results: TypeHit[] };
          if (!cancelled) setHits(data.results);
        } catch {
          if (!cancelled) setHits([]);
        } finally {
          if (!cancelled) setSearchBusy(false);
        }
      })();
    }, 280);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [query]);

  const filteredRegions = useMemo(() => {
    const f = regionFilter.trim().toLowerCase();
    if (!f) return regions;
    return regions.filter((r) => r.name.toLowerCase().includes(f));
  }, [regions, regionFilter]);

  const patchSettings = useCallback((patch: Partial<TradeSettings>) => {
    setSettings((s) => (s ? { ...s, ...patch } : s));
    setSettingsDirty(true);
  }, []);

  const toggleHub = useCallback(
    (stationId: number) => {
      if (!settings) return;
      const set = new Set(settings.hubStationIds);
      if (set.has(stationId)) set.delete(stationId);
      else set.add(stationId);
      patchSettings({ hubStationIds: [...set] });
    },
    [settings, patchSettings],
  );

  const toggleRegion = useCallback(
    (regionId: number) => {
      if (!settings) return;
      const set = new Set(settings.regionIds);
      if (set.has(regionId)) set.delete(regionId);
      else set.add(regionId);
      patchSettings({ regionIds: [...set] });
    },
    [settings, patchSettings],
  );

  async function saveSettings() {
    if (!settings) return;
    setSaveBusy(true);
    try {
      const res = await fetch("/api/trade/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings }),
      });
      if (!res.ok) throw new Error(`Save HTTP ${res.status}`);
      const data = (await res.json()) as { settings: TradeSettings };
      setSettings(data.settings);
      setSettingsDirty(false);
      if (selectedTypeId != null) await loadItem(selectedTypeId);
    } catch (e) {
      setBootError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaveBusy(false);
    }
  }

  const cacheReady = settings ? syncMatchesFilters(settings, syncMeta) : false;

  async function syncMarket() {
    if (!settings) return;
    if (settingsDirty) {
      setSyncMessage("Save filters first, then sync.");
      return;
    }
    setSyncing(true);
    setSyncMessage(null);
    setBootError(null);
    try {
      const res = await fetch("/api/trade/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings }),
      });
      const data = (await res.json()) as {
        error?: string;
        meta?: TradeMarketSyncMeta | null;
        result?: { ordersCount: number };
      };
      if (!res.ok) throw new Error(data.error ?? `Sync HTTP ${res.status}`);
      setSyncMeta(data.meta ?? null);
      const count = data.result?.ordersCount ?? data.meta?.ordersCount ?? 0;
      setSyncMessage(`Synced ${num(count)} orders from ESI.`);
      setOpportunitiesRefreshKey((k) => k + 1);
      if (selectedTypeId != null) await loadItem(selectedTypeId);
    } catch (e) {
      setSyncMessage(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncing(false);
    }
  }

  async function loadItem(typeId: number) {
    setSelectedTypeId(typeId);
    setItemBusy(true);
    setItemError(null);
    setItem(null);
    try {
      const res = await fetch(`/api/trade/item?typeId=${typeId}`);
      const data = (await res.json()) as { item?: TradeItemPayload; error?: string };
      if (!res.ok) throw new Error(data.error ?? `Item HTTP ${res.status}`);
      setItem(data.item ?? null);
    } catch (e) {
      setItemError(e instanceof Error ? e.message : String(e));
    } finally {
      setItemBusy(false);
    }
  }

  const regionHint =
    settings && settings.regionIds.length === 0
      ? settings.includeAllRegionSystems
        ? "Regions come from selected hubs; all stations in those regions matching security are included."
        : "No regions picked — quotes use hub station orders only unless “All stations in region” is on."
      : settings?.includeAllRegionSystems
        ? "Custom regions: all stations matching security are included."
        : null;

  if (bootLoading) {
    return (
      <div className="flex flex-1 items-center justify-center p-8 text-sm text-[#8b9bb4]">
        Loading trade settings…
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="flex flex-1 flex-col gap-2 p-8 text-sm text-[#e07a7a]">
        <p>Could not load trade settings.</p>
        {bootError ? <p className="text-[#8b9bb4]">{bootError}</p> : null}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <TradeSidebar
        settings={settings}
        regionHint={regionHint}
        regionFilter={regionFilter}
        onRegionFilter={setRegionFilter}
        filteredRegions={filteredRegions}
        settingsDirty={settingsDirty}
        saveBusy={saveBusy}
        bootError={bootError}
        onPatch={patchSettings}
        onToggleHub={toggleHub}
        onToggleRegion={toggleRegion}
        onClearRegions={() => patchSettings({ regionIds: [] })}
        onSave={() => void saveSettings()}
      />

      <main className="min-h-0 flex-1 overflow-auto p-4">
        <div className="mb-2 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-[#e8eef6]">Trade</h2>
            {syncMeta?.lastSyncAt ? (
              <p className="mt-1 text-[10px] text-[#8b9bb4]">
                Last market sync {new Date(syncMeta.lastSyncAt).toLocaleString()} · {num(syncMeta.ordersCount)} orders
                {syncMeta.hubOnly ? " · hub stations" : ""}
                {!cacheReady ? " · re-sync after changing filters" : ""}
              </p>
            ) : (
              <p className="mt-1 text-[10px] text-[#8b9bb4]">No market sync yet — pull data from ESI.</p>
            )}
          </div>
          <button
            type="button"
            className="btn-accent shrink-0"
            disabled={syncing || saveBusy || settingsDirty}
            onClick={() => void syncMarket()}
          >
            {syncing ? "Syncing…" : "Sync from ESI"}
          </button>
        </div>
        {syncMessage ? <p className="mb-3 text-[11px] text-[#f0c75e]">{syncMessage}</p> : null}

        <TradeTabBar active={activeTab} onChange={setActiveTab} />

        {activeTab === "items" ? (
          <TradeMarketSearchPanel
            query={query}
            onQueryChange={setQuery}
            searchBusy={searchBusy}
            hits={hits}
            onPickType={(id) => void loadItem(id)}
            item={item}
            itemBusy={itemBusy}
            itemError={itemError}
          />
        ) : (
          <TradeOpportunitiesPanel
            active={activeTab === "trades"}
            cacheReady={cacheReady}
            refreshKey={opportunitiesRefreshKey}
          />
        )}
      </main>
    </div>
  );
}