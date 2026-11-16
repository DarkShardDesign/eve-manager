"use client";

import { useEffect, useState, type ReactNode } from "react";

export function Collapsible({
  title,
  subtitle,
  defaultOpen = false,
  forceOpen = false,
  children,
}: {
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen || forceOpen);
  useEffect(() => {
    if (forceOpen) setOpen(true);
  }, [forceOpen]);
  return (
    <div className="border border-[#1d2838] rounded bg-[#121a27]">
      <button
        type="button"
        className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-[#151d2b]"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="text-[#8b9bb4]">{open ? "▾" : "▸"}</span>
        <span className="min-w-0 flex-1 font-medium text-[#e8eef6]">{title}</span>
        {subtitle ? <span className="truncate text-[11px] text-[#8b9bb4]">{subtitle}</span> : null}
      </button>
      {open ? <div className="border-t border-[#1d2838] px-3 py-2">{children}</div> : null}
    </div>
  );
}