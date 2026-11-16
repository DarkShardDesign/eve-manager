"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type StationHit = { stationId: number; name: string; source: string };

export function InstallStationPicker({
  stationId,
  stationName,
  onChange,
  characterId,
  className = "",
}: {
  stationId: number | null;
  stationName: string;
  onChange: (stationId: number | null, name: string) => void;
  characterId: number | null;
  className?: string;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [hits, setHits] = useState<StationHit[]>([]);
  const boxRef = useRef<HTMLDivElement>(null);

  const search = useCallback(
    async (q: string) => {
      const raw = q.trim();
      if (raw.length < 2) {
        setHits([]);
        return;
      }
      setBusy(true);
      try {
        const params = new URLSearchParams({ q: raw });
        if (characterId) params.set("characterId", String(characterId));
        const res = await fetch(`/api/industry/install-stations/search?${params}`, { cache: "no-store" });
        const body = (await res.json()) as { results?: StationHit[] };
        setHits(body.results ?? []);
      } catch {
        setHits([]);
      } finally {
        setBusy(false);
      }
    },
    [characterId],
  );

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => void search(query), 280);
    return () => window.clearTimeout(t);
  }, [query, open, search]);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  return (
    <div ref={boxRef} className={`relative ${className}`}>
      <label className="text-sm text-[#8b9bb4]">
        Install jobs at (NPC)
        <div className="mt-1 flex gap-2">
          <input
            type="text"
            value={open ? query : stationName || (stationId ? `Station ${stationId}` : "")}
            placeholder="Search station name or paste ID…"
            onFocus={() => {
              setOpen(true);
              setQuery(stationName || "");
            }}
            onChange={(e) => {
              setOpen(true);
              setQuery(e.target.value);
            }}
            className="min-w-[12rem] flex-1 rounded border border-[#2a3a51] bg-[#121a27] px-2 py-1.5 text-[#e8eef6]"
          />
          {stationId ? (
            <button
              type="button"
              className="rounded border border-[#2a3a51] px-2 text-xs text-[#8b9bb4] hover:bg-[#1a2433]"
              onClick={() => {
                onChange(null, "");
                setQuery("");
              }}
            >
              Clear
            </button>
          ) : null}
        </div>
        <span className="mt-0.5 block text-[10px] text-[#6d7f9c]">
          Uses that system&apos;s manufacturing index (not buy/sell hub). Linked character improves search.
        </span>
      </label>
      {open && (query.length >= 2 || hits.length > 0) ? (
        <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded border border-[#2a3a51] bg-[#101826] py-1 shadow-lg">
          {busy ? <li className="px-3 py-2 text-xs text-[#6d7f9c]">Searching…</li> : null}
          {!busy && hits.length === 0 ? (
            <li className="px-3 py-2 text-xs text-[#6d7f9c]">No stations — try another name or numeric station ID.</li>
          ) : null}
          {hits.map((h) => (
            <li key={h.stationId}>
              <button
                type="button"
                className="w-full px-3 py-1.5 text-left text-sm text-[#e8eef6] hover:bg-[#1a2638]"
                onClick={() => {
                  onChange(h.stationId, h.name);
                  setQuery("");
                  setOpen(false);
                }}
              >
                <span>{h.name}</span>
                <span className="ml-2 text-[10px] text-[#6d7f9c]">#{h.stationId}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}