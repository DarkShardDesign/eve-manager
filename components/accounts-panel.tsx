"use client";

import { useCallback, useEffect, useState } from "react";
import type { EsiAuthStatus } from "@/lib/types";

export function AccountsPanel() {
  const [auth, setAuth] = useState<EsiAuthStatus | null>(null);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/esi/status");
    setAuth((await res.json()) as EsiAuthStatus);
  }, []);

  useEffect(() => {
    void load();
    const params = new URLSearchParams(window.location.search);
    if (params.get("eve") === "error") setMessage(params.get("reason") || "EVE login failed.");
    if (params.get("eve") === "ok") setMessage("Character linked successfully.");
  }, [load]);

  async function unlink(characterId: number, name: string) {
    if (!confirm(`Remove ${name} from Eve Manager? (Revokes SSO token.)`)) return;
    const res = await fetch("/api/esi/logout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ characterId }),
    });
    if (res.ok) {
      setMessage(`${name} unlinked.`);
      await load();
      window.dispatchEvent(new Event("eve-context"));
    }
  }

  if (!auth) return <p className="p-6 text-sm text-[#8b9bb4]">Loading…</p>;

  return (
    <div className="min-h-0 flex-1 overflow-auto p-4">
      <h1 className="mb-2 text-lg font-medium text-[#e8eef6]">EVE accounts &amp; characters</h1>
      <p className="mb-4 max-w-2xl text-xs text-[#8b9bb4]">
        Log in with EVE SSO to add characters. Each EVE login can hold multiple characters; group alts under the same
        account or add a new EVE account for a different login. Scopes include skills, wallet, assets, industry, markets,
        PI, and corporation data.
      </p>
      {message ? <p className="mb-3 text-[11px] text-[#f0c75e]">{message}</p> : null}
      {!auth.configured ? (
        <p className="text-sm text-[#e07a7a]">
          Add <code className="text-[#e8eef6]">EVE_CLIENT_ID</code> and{" "}
          <code className="text-[#e8eef6]">EVE_CLIENT_SECRET</code> to <code className="text-[#e8eef6]">.env.local</code>{" "}
          (callback: {auth.callbackUrl}).
        </p>
      ) : null}

      <div className="mb-4 flex flex-wrap gap-2">
        <a className="btn-accent" href="/api/esi/login">
          {auth.accounts.length ? "Add character (active account)" : "Log in with EVE"}
        </a>
        {auth.accounts.length ? (
          <a className="btn" href="/api/esi/login?newAccount=1">
            New EVE account
          </a>
        ) : null}
      </div>

      {auth.accounts.length === 0 ? (
        <p className="text-sm text-[#8b9bb4]">No characters linked yet.</p>
      ) : (
        <div className="space-y-4">
          {auth.accounts.map((account) => (
            <div key={account.id} className="rounded border border-[#2a3a51] bg-[#121a27] p-3">
              <h2 className="mb-2 text-sm font-medium text-[#f0c75e]">{account.name}</h2>
              <ul className="space-y-2">
                {account.characters.map((c) => (
                  <li key={c.characterId} className="flex flex-wrap items-center gap-3 text-sm">
                    <img
                      src={`https://images.evetech.net/characters/${c.characterId}/portrait?size=64`}
                      alt=""
                      className="h-10 w-10 rounded"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-[#e8eef6]">{c.name}</p>
                      <p className="text-[11px] text-[#8b9bb4]">
                        {c.corporationTicker || c.corporationName || "—"}
                        {c.totalSp != null ? ` · ${c.totalSp.toLocaleString()} SP` : ""}
                      </p>
                    </div>
                    <a className="btn text-xs" href={`/api/esi/login?accountId=${account.id}`}>
                      Re-login
                    </a>
                    <button type="button" className="btn text-xs text-[#e07a7a]" onClick={() => void unlink(c.characterId, c.name)}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <a
                className="mt-2 inline-block text-[11px] text-[#f0c75e] hover:underline"
                href={`/api/esi/login?accountId=${account.id}`}
              >
                Add another character on this EVE login
              </a>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}