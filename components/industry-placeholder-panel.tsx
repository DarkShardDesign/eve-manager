"use client";

import type { IndustryTabId } from "@/lib/industry-shared";

const COPY: Record<Exclude<IndustryTabId, "blueprints">, { title: string; body: string }> = {
  speculation: {
    title: "Speculation",
    body: "Coming next: search any BPO, set ME/TE levels, compare build cost to regional sell prices and volume.",
  },
  suggestions: {
    title: "Production ideas",
    body: "Coming next: rank items you can build from owned BPO/BPCs by margin after fees, skipping low-volume outliers.",
  },
};

export function IndustryPlaceholderPanel({ tab }: { tab: Exclude<IndustryTabId, "blueprints"> }) {
  const { title, body } = COPY[tab];
  return (
    <div className="max-w-xl rounded border border-[#243044] bg-[#101826] p-6">
      <h3 className="mb-2 text-lg font-semibold text-[#e8eef6]">{title}</h3>
      <p className="text-sm text-[#8b9bb4]">{body}</p>
      <p className="mt-4 text-xs text-[#6d7f9c]">Phase 2 / 3 of Industry — use BPO inventory while this is built out.</p>
    </div>
  );
}