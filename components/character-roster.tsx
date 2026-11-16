"use client";

import { useCallback, useState, type DragEvent } from "react";
import { isk } from "@/lib/format";
import type { EveAccountSummary } from "@/lib/types";

type Props = {
  accounts: EveAccountSummary[];
  selectedId: number | null;
  disabled?: boolean;
  onSelect: (characterId: number) => void;
  onReorderAccounts?: (orderedAccountIds: number[]) => void | Promise<void>;
};

function reorderAccountIds(ids: number[], dragId: number, targetId: number): number[] {
  if (dragId === targetId) return ids;
  const from = ids.indexOf(dragId);
  const to = ids.indexOf(targetId);
  if (from < 0 || to < 0) return ids;
  const next = [...ids];
  next.splice(from, 1);
  next.splice(to, 0, dragId);
  return next;
}

export function CharacterRoster({ accounts, selectedId, disabled, onSelect, onReorderAccounts }: Props) {
  const [draggingId, setDraggingId] = useState<number | null>(null);
  const [overId, setOverId] = useState<number | null>(null);

  const dropOnAccount = useCallback(
    (targetId: number, dragId: number | null) => {
      if (disabled || dragId == null || !onReorderAccounts) return;
      const ids = accounts.map((a) => a.id);
      const next = reorderAccountIds(ids, dragId, targetId);
      if (next.join(",") !== ids.join(",")) void onReorderAccounts(next);
    },
    [accounts, disabled, onReorderAccounts],
  );

  const onDragStart = (e: DragEvent, accountId: number) => {
    if (disabled || !onReorderAccounts) return;
    e.dataTransfer.setData("text/plain", String(accountId));
    e.dataTransfer.effectAllowed = "move";
    setDraggingId(accountId);
  };

  const total = accounts.reduce((n, a) => n + a.characters.length, 0);
  if (total === 0) {
    return (
      <aside className="flex w-64 shrink-0 flex-col border-r border-[#243044] bg-[#101826] p-3">
        <p className="text-xs text-[#8b9bb4]">No characters linked.</p>
        <a className="btn-accent mt-3 text-center text-xs" href="/api/esi/login">
          Log in with EVE
        </a>
      </aside>
    );
  }

  const canReorder = Boolean(onReorderAccounts) && accounts.length > 1 && !disabled;

  return (
    <aside className="flex w-72 shrink-0 flex-col border-r border-[#243044] bg-[#101826]">
      <div className="border-b border-[#243044] px-3 py-2">
        <p className="text-[10px] uppercase tracking-wide text-[#8b9bb4]">Characters</p>
        {canReorder ? (
          <p className="mt-0.5 text-[10px] text-[#6d7f9c]">Drag account headers to reorder</p>
        ) : null}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {accounts.map((account) => (
          <div
            key={account.id}
            className={`mb-3 last:mb-0 rounded transition-colors ${
              overId === account.id && draggingId !== account.id ? "bg-[#151d2b]" : ""
            } ${draggingId === account.id ? "opacity-50" : ""}`}
            onDragOver={
              canReorder
                ? (e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                    setOverId(account.id);
                  }
                : undefined
            }
            onDragLeave={canReorder ? () => setOverId((id) => (id === account.id ? null : id)) : undefined}
            onDrop={
              canReorder
                ? (e) => {
                    e.preventDefault();
                    const raw = e.dataTransfer.getData("text/plain");
                    const dragId = Number(raw);
                    dropOnAccount(account.id, Number.isFinite(dragId) ? dragId : draggingId);
                    setDraggingId(null);
                    setOverId(null);
                  }
                : undefined
            }
          >
            <div
              draggable={canReorder}
              onDragStart={canReorder ? (e) => onDragStart(e, account.id) : undefined}
              onDragEnd={
                canReorder
                  ? () => {
                      setDraggingId(null);
                      setOverId(null);
                    }
                  : undefined
              }
              className={`mb-1 flex items-center gap-1 px-1 ${canReorder ? "cursor-grab active:cursor-grabbing" : ""}`}
            >
              {canReorder ? (
                <span className="shrink-0 text-[#6d7f9c] select-none" aria-hidden title="Drag to reorder account">
                  ⠿
                </span>
              ) : null}
              <p className="min-w-0 flex-1 text-[10px] font-medium uppercase tracking-wide text-[#6d7f9c]">
                {account.name}
              </p>
            </div>
            <ul className="space-y-1">
              {account.characters.map((c) => {
                const active = c.characterId === selectedId;
                const training =
                  c.trainingStatus === "training" && c.currentSkill
                    ? `${c.currentSkill} → ${c.currentLevel ?? "?"}`
                    : "Not training";
                return (
                  <li key={c.characterId}>
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => onSelect(c.characterId)}
                      className={`flex w-full gap-2 rounded border p-2 text-left transition-colors ${
                        active
                          ? "border-[#8a7028] bg-[#1e2c40]"
                          : "border-transparent bg-[#121a27] hover:border-[#2a3a51] hover:bg-[#151d2b]"
                      }`}
                    >
                      <img
                        src={`https://images.evetech.net/characters/${c.characterId}/portrait?size=64`}
                        alt=""
                        className="h-11 w-11 shrink-0 rounded"
                      />
                      <div className="min-w-0 flex-1">
                        <p className={`truncate text-sm font-medium ${active ? "text-[#f0c75e]" : "text-[#e8eef6]"}`}>
                          {c.name}
                        </p>
                        <p className="truncate text-[11px] text-[#8b9bb4]">
                          {c.corporationTicker ? `[${c.corporationTicker}] ` : ""}
                          {c.corporationName ?? (c.corporationId ? "Corporation" : "No corporation")}
                        </p>
                        <p className="truncate text-[11px] tabular-nums text-[#8b9bb4]">{isk(c.walletIsk)} ISK</p>
                        <p
                          className={`truncate text-[10px] ${
                            c.trainingStatus === "training" ? "text-[#7dce9a]" : "text-[#6d7f9c]"
                          }`}
                          title={training}
                        >
                          {training}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </aside>
  );
}

export function orderAccountsByIds(
  accounts: EveAccountSummary[],
  orderedIds: number[],
): EveAccountSummary[] {
  const map = new Map(accounts.map((a) => [a.id, a]));
  const ordered = orderedIds.map((id) => map.get(id)).filter(Boolean) as EveAccountSummary[];
  const rest = accounts.filter((a) => !orderedIds.includes(a.id));
  return [...ordered, ...rest];
}