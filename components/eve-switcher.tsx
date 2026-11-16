"use client";

import { useCallback, useEffect, useState } from "react";
import type { EsiAuthStatus } from "@/lib/types";

export function EveSwitcher() {
  const [auth, setAuth] = useState<EsiAuthStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/esi/status");
    setAuth((await res.json()) as EsiAuthStatus);
  }, []);

  useEffect(() => {
    void load();
    const onContext = () => void load();
    window.addEventListener("eve-context", onContext);
    return () => window.removeEventListener("eve-context", onContext);
  }, [load]);

  async function selectCharacter(characterId: number) {
    if (characterId === auth?.characterId) {
      setOpen(false);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/esi/active", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ characterId }),
      });
      setAuth((await res.json()) as EsiAuthStatus);
      window.dispatchEvent(new Event("eve-context"));
      setOpen(false);
    } finally {
      setBusy(false);
    }
  }

  if (!auth) return null;

  if (!auth.configured) {
    return <span className="text-xs text-[#e07a7a]">SSO not configured (.env.local)</span>;
  }

  const chars = auth.accounts.flatMap((a) => a.characters);
  if (chars.length === 0) {
    return (
      <a className="btn-accent text-xs" href="/api/esi/login">
        Log in with EVE
      </a>
    );
  }

  const active = chars.find((c) => c.characterId === auth.characterId) ?? chars[0];

  return (
    <div className="relative">
      <button
        type="button"
        className="flex items-center gap-2 rounded border border-[#2a3a51] bg-[#151d2b] px-2 py-1 text-left text-xs hover:border-[#f0c75e]"
        onClick={() => setOpen((v) => !v)}
        disabled={busy}
      >
        <img
          src={`https://images.evetech.net/characters/${active.characterId}/portrait?size=32`}
          alt=""
          className="h-6 w-6 rounded"
        />
        <span>
          <span className="block font-medium text-[#e8eef6]">{active.name}</span>
          <span className="block text-[10px] text-[#8b9bb4]">
            {active.corporationTicker || active.corporationName || "No corporation"}
          </span>
        </span>
      </button>
      {open ? (
        <div className="absolute right-0 z-30 mt-1 w-72 rounded border border-[#2a3a51] bg-[#121a27] p-2 text-xs shadow-lg">
          {auth.accounts.map((account) => (
            <div key={account.id} className="mb-2">
              <p className="px-1 pb-1 text-[10px] uppercase tracking-wide text-[#8b9bb4]">{account.name}</p>
              {account.characters.map((c) => (
                <button
                  key={c.characterId}
                  type="button"
                  className={`flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-[#1e2c40] ${
                    c.characterId === active.characterId ? "bg-[#1e2c40] text-[#f0c75e]" : "text-[#e8eef6]"
                  }`}
                  onClick={() => void selectCharacter(c.characterId)}
                >
                  <img
                    src={`https://images.evetech.net/characters/${c.characterId}/portrait?size=32`}
                    alt=""
                    className="h-6 w-6 rounded"
                  />
                  <span>{c.name}</span>
                </button>
              ))}
              <a
                className="mt-1 block px-1 text-[10px] text-[#f0c75e] hover:underline"
                href={`/api/esi/login?accountId=${account.id}`}
              >
                Add character to this account
              </a>
            </div>
          ))}
          <a className="block px-1 py-1 text-[#f0c75e] hover:underline" href="/api/esi/login?newAccount=1">
            Add another EVE account
          </a>
        </div>
      ) : null}
    </div>
  );
}