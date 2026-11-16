"use client";

import { AssetTreeTab } from "@/components/asset-tree-tab";
import { Collapsible } from "@/components/collapsible";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { duration, num } from "@/lib/format";
import { parseIsoSort } from "@/lib/table-sort";
import type {
  CharacterIndustryJob,
  CharacterPlanetCard,
  CharacterQueueRow,
  CharacterSheetTabs,
  CharacterSkillGroup,
} from "@/lib/types";

const TAB_IDS = ["skills", "skill plan", "planets", "industry", "assets"] as const;
export type CharacterTabId = (typeof TAB_IDS)[number];

export function CharacterTabBar({
  active,
  onChange,
}: {
  active: CharacterTabId;
  onChange: (tab: CharacterTabId) => void;
}) {
  return (
    <nav className="mb-4 flex flex-wrap gap-1 border-b border-[#243044] pb-2">
      {TAB_IDS.map((tab) => (
        <button
          key={tab}
          type="button"
          onClick={() => onChange(tab)}
          className={`rounded px-3 py-1 text-sm capitalize ${
            active === tab
              ? "bg-[#1e2c40] text-[#f0c75e]"
              : "text-[#8b9bb4] hover:bg-[#151d2b] hover:text-[#e8eef6]"
          }`}
        >
          {tab}
        </button>
      ))}
    </nav>
  );
}

export function CharacterTabPanels({ active, tabs }: { active: CharacterTabId; tabs: CharacterSheetTabs }) {
  switch (active) {
    case "skills":
      return <SkillsTab groups={tabs.skills} />;
    case "skill plan":
      return <SkillPlanTabView plan={tabs.skillPlan} />;
    case "planets":
      return <PlanetsTab data={tabs.planets} />;
    case "industry":
      return <IndustryTab data={tabs.industry} />;
    case "assets":
      return <AssetTreeTab nodes={tabs.assets} emptyLabel="No assets cached — sync from ESI." />;
    default:
      return null;
  }
}

function SkillsTab({ groups }: { groups: CharacterSkillGroup[] }) {
  if (!groups.length) {
    return <p className="text-sm text-[#8b9bb4]">No trained skills cached — sync from ESI.</p>;
  }
  return (
    <div className="space-y-2">
      {groups.map((g) => (
        <Collapsible key={g.groupName} title={g.groupName} subtitle={`${g.skills.length} skills`}>
          <ul className="space-y-1 text-xs">
            {g.skills.map((s) => (
              <li key={s.typeId} className="flex justify-between gap-2 text-[#d5deea]">
                <span className="truncate">{s.name}</span>
                <span className="shrink-0 tabular-nums text-[#f0c75e]">
                  {s.level}
                  {s.activeLevel < s.level ? ` (${s.activeLevel})` : ""}
                  <span className="ml-2 text-[#8b9bb4]">{num(s.skillpoints)} SP</span>
                </span>
              </li>
            ))}
          </ul>
        </Collapsible>
      ))}
    </div>
  );
}

function SkillPlanTabView({ plan }: { plan: CharacterSheetTabs["skillPlan"] }) {
  return (
    <div className="space-y-4">
      <div className="rounded border border-[#2a3a51] bg-[#121a27] p-3 text-sm">
        <p className="text-[#8b9bb4]">Full queue ETA</p>
        <p className="text-lg tabular-nums text-[#f0c75e]">
          {plan.planEndsAt ? (
            <>
              {new Date(plan.planEndsAt).toLocaleString()}
              <span className="ml-2 text-sm text-[#8b9bb4]">({plan.planRemainingLabel} remaining)</span>
            </>
          ) : (
            "—"
          )}
        </p>
        <p className="mt-2 text-xs text-[#8b9bb4]">
          Status:{" "}
          <span className={plan.trainingStatus === "training" ? "text-[#7dce9a]" : "text-[#e07a7a]"}>
            {plan.trainingStatus === "training" ? "Training" : "Idle"}
          </span>
          {plan.currentSkill ? (
            <span className="ml-2 text-[#e8eef6]">
              · {plan.currentSkill} → {plan.currentLevel}
            </span>
          ) : null}
        </p>
      </div>
      <DataTable
        tableId="character.skillQueue"
        columns={SKILL_QUEUE_COLUMNS}
        rows={plan.queue}
        getRowKey={(row) => row.position}
        defaultSortColumn="position"
        defaultSortDir="asc"
        className="w-full max-w-3xl text-sm"
        emptyMessage={<p className="text-sm text-[#8b9bb4]">Queue empty or not synced.</p>}
        getRowClassName={(row) => (row.trainingNow ? "bg-[#163023]/40" : undefined)}
      />
    </div>
  );
}

function PlanetsTab({ data }: { data: CharacterSheetTabs["planets"] }) {
  const planets = data.colonies;
  if (!planets.length) {
    return (
      <div className="space-y-3">
        <SlotUsageBar label="Colony slots" slots={data.slots} />
        <p className="text-sm text-[#8b9bb4]">No PI colonies — sync from ESI.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <SlotUsageBar label="Colony slots" slots={data.slots} />
      <div className="grid gap-3 lg:grid-cols-2">
      {planets.map((p) => {
        const attention = p.needsRestart || p.storageFull;
        return (
        <article
          key={p.planetId}
          className={`rounded border p-3 text-sm ${
            attention
              ? p.needsRestart
                ? "border-[#8a4a4a] bg-[#1a1418]"
                : "border-[#8a7028] bg-[#1a1812]"
              : "border-[#2a3a51] bg-[#121a27]"
          }`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="font-medium text-[#e8eef6]">{p.planetName}</h3>
            <div className="flex shrink-0 flex-wrap justify-end gap-1">
              {p.needsRestart ? (
                <span className="rounded border border-[#8a4a4a] bg-[#2a1818] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#e07a7a]">
                  Needs restart
                </span>
              ) : p.extractorCount > 0 ? (
                <span className="text-[10px] tabular-nums text-[#8b9bb4]" title="Extractor cycle remaining">
                  {p.extractorStatus}
                </span>
              ) : null}
              {p.storageFull && p.storageAlert ? (
                <span className="rounded border border-[#8a7028] bg-[#2a2418] px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#f0c75e]">
                  {p.storageAlert}
                </span>
              ) : null}
            </div>
          </div>
          <p className="text-xs text-[#8b9bb4]">
            {p.systemName || "Unknown system"} · {p.planetType} · CCU {p.upgradeLevel}
          </p>
          <p className="mt-1 text-[11px] text-[#8b9bb4]">
            {p.numPins} pins · {p.extractorCount} extractors · {p.factoryCount} factories
          </p>
          <h4 className="mt-3 text-[11px] uppercase tracking-wide text-[#8b9bb4]">Stored commodities</h4>
          {p.storage.length === 0 ? (
            <p className="text-xs text-[#6d7f9c]">No stored goods reported.</p>
          ) : (
            <ul className="mt-1 max-h-40 space-y-0.5 overflow-y-auto text-xs">
              {p.storage.map((s) => (
                <li key={s.typeId} className="flex justify-between gap-2">
                  <span className="truncate text-[#d5deea]">{s.name}</span>
                  <span className="tabular-nums text-[#e8eef6]">{num(s.quantity)}</span>
                </li>
              ))}
            </ul>
          )}
        </article>
        );
      })}
      </div>
    </div>
  );
}

function IndustryTab({ data }: { data: CharacterSheetTabs["industry"] }) {
  return (
    <div className="space-y-6">
      <SlotUsageBar label="Manufacturing slots" slots={data.slots.manufacturing} />
      <JobTable title="Production" jobs={data.production} />
      <SlotUsageBar label="Science slots" slots={data.slots.science} />
      <JobTable title="Research &amp; copying" jobs={data.research} />
    </div>
  );
}

function SlotUsageBar({ label, slots }: { label: string; slots: { used: number; capacity: number } }) {
  const full = slots.used >= slots.capacity;
  return (
    <div className="flex flex-wrap items-baseline gap-2 rounded border border-[#2a3a51] bg-[#121a27] px-3 py-2 text-sm">
      <span className="text-[#8b9bb4]">{label}</span>
      <span className={`tabular-nums font-medium ${full ? "text-[#f0c75e]" : "text-[#e8eef6]"}`}>
        {slots.used} / {slots.capacity}
      </span>
      <span className="text-[11px] text-[#6d7f9c]">used / capacity</span>
    </div>
  );
}

function JobTable({ title, jobs }: { title: string; jobs: CharacterIndustryJob[] }) {
  const tableId = title.toLowerCase().includes("research") ? "character.jobs.research" : "character.jobs.production";
  return (
    <section>
      <h3 className="mb-2 text-sm font-medium text-[#e8eef6]">{title}</h3>
      <DataTable
        tableId={tableId}
        columns={CHARACTER_JOB_COLUMNS}
        rows={jobs}
        getRowKey={(j) => `${j.ownerKind}-${j.jobId}`}
        defaultSortColumn="ends"
        defaultSortDir="asc"
        emptyMessage={<p className="text-sm text-[#8b9bb4]">No jobs.</p>}
      />
    </section>
  );
}

const SKILL_QUEUE_COLUMNS: DataTableColumn<CharacterQueueRow>[] = [
  {
    id: "position",
    label: "#",
    sortValue: (row) => row.position,
    render: (row) => <span className="tabular-nums text-[#8b9bb4]">{row.position + 1}</span>,
  },
  {
    id: "skill",
    label: "Skill",
    sortValue: (row) => row.name,
    render: (row) => (
      <span className="text-[#e8eef6]">
        {row.name}
        {row.trainingNow ? <span className="ml-2 text-[10px] text-[#7dce9a]">now</span> : null}
      </span>
    ),
  },
  {
    id: "level",
    label: "Level",
    align: "right",
    sortValue: (row) => row.finishedLevel,
    render: (row) => row.finishedLevel,
  },
  {
    id: "finishes",
    label: "Finishes",
    sortValue: (row) => parseIsoSort(row.finishDate),
    render: (row) => <span className="text-[#d5deea]">{endCell(row.finishDate)}</span>,
  },
];

const CHARACTER_JOB_COLUMNS: DataTableColumn<CharacterIndustryJob>[] = [
  {
    id: "owner",
    label: "Owner",
    sortValue: (row) => row.ownerLabel,
    render: (row) => <span className="text-[10px] text-[#8b9bb4]">{row.ownerLabel}</span>,
  },
  {
    id: "activity",
    label: "Activity",
    sortValue: (row) => row.activity,
    render: (row) => <span className="text-[#d5deea]">{row.activity}</span>,
  },
  {
    id: "blueprint",
    label: "Blueprint / product",
    sortValue: (row) => row.blueprintName,
    render: (row) => (
      <div className="text-[#e8eef6]">
        <div className="max-w-[200px] truncate">{row.blueprintName}</div>
        {row.productName !== "—" ? <div className="text-[10px] text-[#8b9bb4]">→ {row.productName}</div> : null}
      </div>
    ),
  },
  {
    id: "runs",
    label: "Runs",
    align: "right",
    sortValue: (row) => row.runs,
    render: (row) => row.runs,
  },
  {
    id: "location",
    label: "Location",
    sortValue: (row) => row.locationName,
    render: (row) => <span className="text-xs text-[#8b9bb4]">{row.locationName}</span>,
  },
  {
    id: "status",
    label: "Status",
    sortValue: (row) => row.status,
    render: (row) => <span className="text-xs">{row.status}</span>,
  },
  {
    id: "ends",
    label: "Ends",
    sortValue: (row) => parseIsoSort(row.endDate),
    render: (row) => <span className="text-[#d5deea]">{endCell(row.endDate)}</span>,
  },
];

function endCell(iso: string | null) {
  if (!iso) return "—";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "—";
  const left = (ms - Date.now()) / 1000;
  return (
    <span>
      {new Date(ms).toLocaleString()}
      {left > 0 ? <span className="ml-1 text-[#8b9bb4]">({duration(left)})</span> : null}
    </span>
  );
}
