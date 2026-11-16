"use client";

import { useCallback, useEffect, useState } from "react";
import { CorporationRoster } from "@/components/corporation-roster";
import {
  CorporationTabBar,
  CorporationTabPanels,
  type CorporationTabId,
} from "@/components/corporation-tab-panels";
import { num } from "@/lib/format";
import type { CorporationSheetPayload, CorporationSummary } from "@/lib/types";

export function CorporationSheet() {
  const [corporations, setCorporations] = useState<CorporationSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [sheet, setSheet] = useState<CorporationSheetPayload | null | undefined>(undefined);
  const [message, setMessage] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [activeTab, setActiveTab] = useState<CorporationTabId>("wallets");

  const loadRoster = useCallback(async () => {
    const res = await fetch("/api/corporation/roster");
    if (!res.ok) return [];
    const data = (await res.json()) as { corporations: CorporationSummary[] };
    setCorporations(data.corporations ?? []);
    return data.corporations ?? [];
  }, []);

  const loadSheet = useCallback(async (corporationId: number | null) => {
    if (!corporationId) {
      setSheet(null);
      return;
    }
    const res = await fetch(`/api/corporation?corporationId=${corporationId}`);
    if (!res.ok) {
      setMessage("Could not load corporation sheet.");
      setSheet(null);
      return;
    }
    const data = (await res.json()) as { sheet: CorporationSheetPayload | null };
    setSheet(data.sheet);
  }, []);

  useEffect(() => {
    void (async () => {
      const corps = await loadRoster();
      const res = await fetch("/api/corporation");
      const data = (await res.json()) as { corporationId: number | null; sheet: CorporationSheetPayload | null };
      const id = data.corporationId ?? corps[0]?.corporationId ?? null;
      setSelectedId(id);
      setSheet(data.sheet);
    })();
  }, [loadRoster, loadSheet]);

  async function selectCorporation(corporationId: number) {
    if (corporationId === selectedId) return;
    setSwitching(true);
    setMessage("");
    try {
      const res = await fetch("/api/corporation/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ corporationId }),
      });
      if (!res.ok) {
        setMessage("Could not switch corporation.");
        return;
      }
      setSelectedId(corporationId);
      await loadSheet(corporationId);
      await loadRoster();
    } finally {
      setSwitching(false);
    }
  }

  async function sync() {
    if (!selectedId) return;
    setSyncing(true);
    setMessage("");
    try {
      const res = await fetch("/api/corporation/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ corporationId: selectedId }),
      });
      const data = (await res.json()) as {
        error?: string;
        sheet?: CorporationSheetPayload | null;
        skipped?: string[];
      };
      if (data.sheet !== undefined) setSheet(data.sheet);
      if (data.error) setMessage(data.error);
      else if (data.skipped?.length) {
        const via =
          "syncCharacterName" in data && data.syncCharacterName
            ? ` (ESI token: ${data.syncCharacterName as string})`
            : "";
        setMessage(`${data.skipped.join(" ")}${via}`);
      } else {
        const via =
          "syncCharacterName" in data && data.syncCharacterName
            ? ` using ${data.syncCharacterName as string}.`
            : ".";
        setMessage(`Corporation synced from ESI${via}`);
      }
      await loadRoster();
    } finally {
      setSyncing(false);
    }
  }

  if (sheet === undefined) {
    return (
      <div className="flex min-h-0 flex-1">
        <aside className="w-72 shrink-0 border-r border-[#243044] bg-[#101826]" />
        <p className="p-6 text-sm text-[#8b9bb4]">Loading…</p>
      </div>
    );
  }

  if (!corporations.length) {
    return (
      <div className="flex min-h-0 flex-1">
        <CorporationRoster corporations={[]} selectedId={null} onSelect={() => {}} />
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          <p className="max-w-md text-sm text-[#8b9bb4]">
            Link at least one character that is in a corporation to manage corp data here.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <CorporationRoster
        corporations={corporations}
        selectedId={selectedId}
        disabled={switching || syncing}
        onSelect={(id) => void selectCorporation(id)}
      />
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
        {!sheet ? (
          <p className="text-sm text-[#8b9bb4]">Select a corporation on the left.</p>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-start gap-4">
              <img
                src={`https://images.evetech.net/corporations/${sheet.corporationId}/logo?size=128`}
                alt=""
                className="h-20 w-20 rounded border border-[#2a3a51]"
              />
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-medium text-[#e8eef6]">
                  {sheet.ticker ? `[${sheet.ticker}] ` : ""}
                  {sheet.name}
                </h1>
                <p className="text-sm text-[#8b9bb4]">
                  {sheet.memberCount != null ? `${num(sheet.memberCount)} members` : "Member count —"}
                  {sheet.allianceName ? ` · ${sheet.allianceName}` : ""}
                </p>
                <p className="mt-1 text-[11px] text-[#6d7f9c]">{sheet.linkedCharacters} linked character(s) in this corp</p>
              </div>
              <button className="btn-accent ml-auto" disabled={syncing || switching} onClick={() => void sync()}>
                {syncing ? "Syncing…" : "Sync from ESI"}
              </button>
            </div>
            {message ? <p className="mb-3 text-[11px] text-[#f0c75e]">{message}</p> : null}
            {sheet.lastSyncAt ? (
              <p className="mb-2 text-[10px] text-[#8b9bb4]">Last sync {new Date(sheet.lastSyncAt).toLocaleString()}</p>
            ) : (
              <p className="mb-2 text-[10px] text-[#8b9bb4]">No ESI sync yet — use Sync from ESI.</p>
            )}
            <CorporationTabBar active={activeTab} onChange={setActiveTab} />
            <CorporationTabPanels active={activeTab} tabs={sheet.tabs} />
          </>
        )}
      </div>
    </div>
  );
}