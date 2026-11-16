"use client";

import { useState } from "react";
import { IndustryBlueprintsPanel } from "@/components/industry-blueprints-panel";
import { IndustrySpeculationPanel } from "@/components/industry-speculation-panel";
import { IndustrySuggestionsPanel } from "@/components/industry-suggestions-panel";
import { IndustryTabBar } from "@/components/industry-tab-bar";
import type { IndustryTabId } from "@/lib/industry-shared";

export function IndustryPage() {
  const [activeTab, setActiveTab] = useState<IndustryTabId>("blueprints");
  const [speculationBlueprintId, setSpeculationBlueprintId] = useState<number | null>(null);

  return (
    <main className="min-h-0 flex-1 overflow-auto p-4">
      <h2 className="mb-1 text-lg font-semibold text-[#e8eef6]">Industry</h2>
      <p className="mb-4 text-sm text-[#8b9bb4]">
        Blueprints, build economics, and production suggestions. Each tab has its own tools (no shared filter sidebar).
      </p>
      <IndustryTabBar active={activeTab} onChange={setActiveTab} />
      {activeTab === "blueprints" ? (
        <IndustryBlueprintsPanel active />
      ) : activeTab === "speculation" ? (
        <IndustrySpeculationPanel
          active
          initialBlueprintTypeId={speculationBlueprintId}
          onInitialBlueprintConsumed={() => setSpeculationBlueprintId(null)}
        />
      ) : (
        <IndustrySuggestionsPanel
          active={activeTab === "suggestions"}
          onAnalyzeBlueprint={(id) => {
            setSpeculationBlueprintId(id);
            setActiveTab("speculation");
          }}
        />
      )}
    </main>
  );
}