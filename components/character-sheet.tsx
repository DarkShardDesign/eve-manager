"use client";

import { useCallback, useEffect, useState } from "react";
import { CharacterRoster, orderAccountsByIds } from "@/components/character-roster";
import {
  CharacterTabBar,
  CharacterTabPanels,
  type CharacterTabId,
} from "@/components/character-tab-panels";
import { isk, num } from "@/lib/format";
import type { CharacterSheetPayload, EsiAuthStatus } from "@/lib/types";

export function CharacterSheet() {
  const [auth, setAuth] = useState<EsiAuthStatus | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [sheet, setSheet] = useState<CharacterSheetPayload | null | undefined>(undefined);
  const [message, setMessage] = useState("");
  const [syncing, setSyncing] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [activeTab, setActiveTab] = useState<CharacterTabId>("skills");
  const [, setTick] = useState(0);

  const loadAuth = useCallback(async () => {
    const res = await fetch("/api/esi/status");
    if (!res.ok) return null;
    const data = (await res.json()) as EsiAuthStatus;
    setAuth(data);
    return data;
  }, []);

  const loadSheet = useCallback(async (characterId: number | null) => {
    if (!characterId) {
      setSheet(null);
      return;
    }
    const res = await fetch(`/api/character?characterId=${characterId}`);
    if (!res.ok) {
      setMessage("Could not load character sheet.");
      setSheet(null);
      return;
    }
    const data = (await res.json()) as { sheet: CharacterSheetPayload | null };
    setSheet(data.sheet);
  }, []);

  const refresh = useCallback(async () => {
    const data = await loadAuth();
    const id = selectedId ?? data?.characterId ?? null;
    if (id && (!selectedId || id === selectedId)) {
      await loadSheet(id);
    }
    if (!selectedId && data?.characterId) setSelectedId(data.characterId);
  }, [loadAuth, loadSheet, selectedId]);

  useEffect(() => {
    void (async () => {
      const data = await loadAuth();
      const id = data?.characterId ?? null;
      setSelectedId(id);
      await loadSheet(id);
    })();
    const onContext = () => void refresh();
    window.addEventListener("eve-context", onContext);
    const params = new URLSearchParams(window.location.search);
    const eve = params.get("eve");
    if (eve === "ok") setMessage("Character linked. Syncing from ESI…");
    if (eve === "error") setMessage(params.get("reason") || "EVE login failed.");
    return () => window.removeEventListener("eve-context", onContext);
  }, [loadAuth, loadSheet, refresh]);

  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), 15000);
    return () => window.clearInterval(id);
  }, []);

  async function reorderAccounts(orderedAccountIds: number[]) {
    setAuth((prev) => (prev ? { ...prev, accounts: orderAccountsByIds(prev.accounts, orderedAccountIds) } : prev));
    const res = await fetch("/api/eve-accounts/order", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accountIds: orderedAccountIds }),
    });
    if (!res.ok) {
      await loadAuth();
      setMessage("Could not save account order.");
      return;
    }
    window.dispatchEvent(new Event("eve-context"));
  }

  async function selectCharacter(characterId: number) {
    if (characterId === selectedId) return;
    setSwitching(true);
    setMessage("");
    try {
      const res = await fetch("/api/esi/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId }),
      });
      if (!res.ok) {
        setMessage("Could not switch character.");
        return;
      }
      const data = (await res.json()) as EsiAuthStatus;
      setAuth(data);
      setSelectedId(characterId);
      await loadSheet(characterId);
      window.dispatchEvent(new Event("eve-context"));
    } finally {
      setSwitching(false);
    }
  }

  async function sync() {
    if (!selectedId) return;
    setSyncing(true);
    setMessage("");
    try {
      const res = await fetch("/api/character/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId: selectedId }),
      });
      const data = (await res.json()) as {
        error?: string;
        sheet?: CharacterSheetPayload | null;
        skipped?: string[];
      };
      if (data.sheet !== undefined) setSheet(data.sheet);
      if (data.error) setMessage(data.error);
      else if (data.skipped?.length) setMessage(data.skipped.join(" "));
      else setMessage("Character sheet synced from ESI.");
      await loadAuth();
      window.dispatchEvent(new Event("eve-context"));
    } finally {
      setSyncing(false);
    }
  }

  const hasCharacters = (auth?.accounts ?? []).some((a) => a.characters.length > 0);
  const loading = sheet === undefined || !auth;

  if (loading) {
    return (
      <div className="flex min-h-0 flex-1">
        <aside className="w-72 shrink-0 border-r border-[#243044] bg-[#101826]" />
        <p className="p-6 text-sm text-[#8b9bb4]">Loading…</p>
      </div>
    );
  }

  if (!hasCharacters) {
    return (
      <div className="flex min-h-0 flex-1">
        <CharacterRoster accounts={[]} selectedId={null} onSelect={() => {}} />
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
          <p className="max-w-md text-sm text-[#8b9bb4]">
            No characters linked yet. Use <strong className="text-[#e8eef6]">Accounts</strong> or the sidebar to log in
            with EVE SSO.
          </p>
          <a className="btn-accent" href="/api/esi/login">
            Log in with EVE
          </a>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1">
      <CharacterRoster
        accounts={auth.accounts}
        selectedId={selectedId}
        disabled={switching || syncing}
        onSelect={(id) => void selectCharacter(id)}
        onReorderAccounts={reorderAccounts}
      />
      <div className="min-h-0 min-w-0 flex-1 overflow-auto p-4">
        {!sheet ? (
          <p className="text-sm text-[#8b9bb4]">Select a character on the left.</p>
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-start gap-4">
              <img
                src={`https://images.evetech.net/characters/${sheet.characterId}/portrait?size=128`}
                alt=""
                className="h-20 w-20 rounded border border-[#2a3a51]"
              />
              <div className="min-w-0 flex-1">
                <h1 className="text-xl font-medium text-[#e8eef6]">{sheet.name}</h1>
                <p className="text-sm text-[#8b9bb4]">
                  {sheet.corporationTicker ? `[${sheet.corporationTicker}] ` : ""}
                  {sheet.corporationName ?? "No corporation"}
                </p>
                {sheet.corporationTitle || sheet.corporationRoles ? (
                  <p className="mt-0.5 text-sm text-[#a8b6ca]">
                    {[sheet.corporationTitle, sheet.corporationRoles].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap gap-4 text-xs tabular-nums text-[#d5deea]">
                  <Stat label="Wallet" value={isk(sheet.walletIsk)} />
                  <Stat label="Total SP" value={num(sheet.totalSp)} />
                  <Stat label="Unallocated SP" value={num(sheet.unallocatedSp)} />
                  <Stat
                    label="Training"
                    value={sheet.trainingStatus === "training" ? "Active" : "Idle"}
                    accent={sheet.trainingStatus === "training" ? "good" : "muted"}
                  />
                </div>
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

            <CharacterTabBar active={activeTab} onChange={setActiveTab} />
            <CharacterTabPanels active={activeTab} tabs={sheet.tabs} />
          </>
        )}
      </div>
    </div>
  );
}

function Stat({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: "good" | "muted";
}) {
  const color = accent === "good" ? "text-[#7dce9a]" : accent === "muted" ? "text-[#e07a7a]" : "text-[#d5deea]";
  return (
    <div>
      <span className="text-[#8b9bb4]">{label}: </span>
      <span className={color}>{value}</span>
    </div>
  );
}
