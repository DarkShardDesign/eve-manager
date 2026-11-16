"use client";

import { useMemo, useState } from "react";
import { AssetTreeTab } from "@/components/asset-tree-tab";
import { DataTable, type DataTableColumn } from "@/components/data-table";
import { SearchField } from "@/components/search-field";
import { duration, isk, num } from "@/lib/format";
import { textMatches } from "@/lib/asset-search";
import { parseIsoSort } from "@/lib/table-sort";
import type { CharacterIndustryJob, CorpBlueprintRow, CorpMemberRow, CorpWalletRow, CorporationSheetTabs } from "@/lib/types";

type CorpContactRow = CorporationSheetTabs["diplomacy"]["contacts"][number];

const TAB_IDS = ["wallets", "bpo's", "industry jobs", "members", "assets", "property", "diplomacy"] as const;
export type CorporationTabId = (typeof TAB_IDS)[number];

export function CorporationTabBar({
  active,
  onChange,
}: {
  active: CorporationTabId;
  onChange: (tab: CorporationTabId) => void;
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

export function CorporationTabPanels({ active, tabs }: { active: CorporationTabId; tabs: CorporationSheetTabs }) {
  switch (active) {
    case "wallets":
      return <WalletsTab rows={tabs.wallets} />;
    case "bpo's":
      return <BlueprintsTab rows={tabs.blueprints} />;
    case "industry jobs":
      return <IndustryTab industry={tabs.industry} />;
    case "members":
      return <MembersTab rows={tabs.members} />;
    case "assets":
      return <AssetTreeTab nodes={tabs.assets} emptyLabel="No corp assets cached." />;
    case "property":
      return <PropertyTab rows={tabs.property} />;
    case "diplomacy":
      return <DiplomacyTab data={tabs.diplomacy} />;
    default:
      return null;
  }
}

function WalletsTab({ rows }: { rows: CorporationSheetTabs["wallets"] }) {
  if (!rows.length) return <p className="text-sm text-[#8b9bb4]">No wallet data — sync (needs wallet + divisions scopes).</p>;
  const total = rows.reduce((s, r) => s + r.balance, 0);
  return (
    <div className="space-y-3">
      <p className="text-sm text-[#8b9bb4]">
        Total across divisions: <span className="tabular-nums text-[#f0c75e]">{isk(total)} ISK</span>
      </p>
      <DataTable
        tableId="corp.wallets"
        columns={CORP_WALLET_COLUMNS}
        rows={rows}
        getRowKey={(r) => r.division}
        defaultSortColumn="division"
        className="w-full max-w-xl text-sm"
      />
      <p className="text-[10px] text-[#6d7f9c]">Wallet bills/journal are not imported in this version.</p>
    </div>
  );
}

function BlueprintsTab({ rows }: { rows: CorporationSheetTabs["blueprints"] }) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => {
    if (!query.trim()) return rows;
    return rows.filter(
      (r) =>
        textMatches(r.typeName, query) ||
        textMatches(r.kind, query) ||
        textMatches(r.locationName, query) ||
        textMatches(r.locationFlag, query) ||
        textMatches(String(r.typeId), query),
    );
  }, [rows, query]);

  if (!rows.length) return <p className="text-sm text-[#8b9bb4]">No corp blueprints cached.</p>;
  return (
    <div>
      <SearchField value={query} onChange={setQuery} placeholder="Filter blueprints…" className="mb-3" />
      {filtered.length === 0 ? (
        <p className="text-sm text-[#8b9bb4]">No blueprints match &ldquo;{query.trim()}&rdquo;.</p>
      ) : (
        <DataTable
          tableId="corp.blueprints"
          columns={CORP_BPO_COLUMNS}
          rows={filtered}
          getRowKey={(r) => r.itemId}
          defaultSortColumn="item"
          emptyMessage={<p className="text-sm text-[#8b9bb4]">No blueprints match &ldquo;{query.trim()}&rdquo;.</p>}
        />
      )}
    </div>
  );
}

function IndustryTab({ industry }: { industry: CorporationSheetTabs["industry"] }) {
  return (
    <div className="space-y-6">
      <JobSection title="Production" jobs={industry.production} />
      <JobSection title="Research &amp; copying" jobs={industry.research} />
    </div>
  );
}

function JobSection({ title, jobs }: { title: string; jobs: CorporationSheetTabs["industry"]["production"] }) {
  return (
    <section>
      <h3 className="mb-2 text-sm font-medium text-[#e8eef6]">{title}</h3>
      {jobs.length === 0 ? (
        <p className="text-sm text-[#8b9bb4]">No jobs.</p>
      ) : (
        <DataTable
          tableId={title.toLowerCase().includes("research") ? "corp.jobs.research" : "corp.jobs.production"}
          columns={CORP_JOB_COLUMNS}
          rows={jobs}
          getRowKey={(j) => j.jobId}
          defaultSortColumn="ends"
          defaultSortDir="asc"
        />
      )}
    </section>
  );
}

function MembersTab({ rows }: { rows: CorporationSheetTabs["members"] }) {
  if (!rows.length) return <p className="text-sm text-[#8b9bb4]">No members — sync (membership + optional track_members).</p>;
  return (
    <DataTable
      tableId="corp.members"
      columns={CORP_MEMBER_COLUMNS}
      rows={rows}
      getRowKey={(m) => m.characterId}
      defaultSortColumn="member"
      className="w-full text-sm"
    />
  );
}

function PropertyTab({ rows }: { rows: CorporationSheetTabs["property"] }) {
  if (!rows.length) return <p className="text-sm text-[#8b9bb4]">No structures — sync (read_structures scope).</p>;
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      {rows.map((s) => (
        <article key={s.structureId} className="rounded border border-[#2a3a51] bg-[#121a27] p-3 text-sm">
          <h3 className="font-medium text-[#e8eef6]">{s.name}</h3>
          <p className="text-xs text-[#8b9bb4]">
            {s.typeName} · {s.state || "unknown state"}
          </p>
          {s.fuelExpires ? (
            <p className="mt-1 text-[11px] text-[#7dce9a]">Fuel until {new Date(s.fuelExpires).toLocaleString()}</p>
          ) : null}
        </article>
      ))}
    </div>
  );
}

function DiplomacyTab({ data }: { data: CorporationSheetTabs["diplomacy"] }) {
  return (
    <div className="space-y-6">
      {data.allianceName ? (
        <p className="text-sm text-[#e8eef6]">
          Alliance: <span className="text-[#f0c75e]">{data.allianceName}</span>
        </p>
      ) : (
        <p className="text-sm text-[#8b9bb4]">Not in an alliance (or not synced).</p>
      )}
      <section>
        <h3 className="mb-2 text-sm font-medium text-[#e8eef6]">Active wars</h3>
        {data.wars.length === 0 ? (
          <p className="text-sm text-[#8b9bb4]">No active wars listed.</p>
        ) : (
          <ul className="space-y-2 text-sm">
            {data.wars.map((w) => (
              <li key={w.warId} className="rounded border border-[#1d2838] bg-[#121a27] px-3 py-2">
                <span className="text-[#e8eef6]">War #{w.warId}</span>
                {w.started ? <span className="ml-2 text-xs text-[#8b9bb4]">since {new Date(w.started).toLocaleDateString()}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h3 className="mb-2 text-sm font-medium text-[#e8eef6]">Contacts &amp; standings</h3>
        {data.contacts.length === 0 ? (
          <p className="text-sm text-[#8b9bb4]">No contacts — sync (read_contacts).</p>
        ) : (
          <DataTable
            tableId="corp.contacts"
            columns={CORP_CONTACT_COLUMNS}
            rows={data.contacts}
            getRowKey={(c) => c.contactId}
            defaultSortColumn="standing"
            defaultSortDir="desc"
          />
        )}
      </section>
    </div>
  );
}

const CORP_WALLET_COLUMNS: DataTableColumn<CorpWalletRow>[] = [
  {
    id: "division",
    label: "Division",
    sortValue: (r) => r.label || `Division ${r.division}`,
    render: (r) => <span className="text-[#e8eef6]">{r.label || `Division ${r.division}`}</span>,
  },
  {
    id: "balance",
    label: "Balance",
    align: "right",
    sortValue: (r) => r.balance,
    render: (r) => isk(r.balance),
  },
];

const CORP_BPO_COLUMNS: DataTableColumn<CorpBlueprintRow>[] = [
  {
    id: "type",
    label: "Type",
    sortValue: (r) => r.kind,
    render: (r) => <span className="text-[#8b9bb4]">{r.kind}</span>,
  },
  {
    id: "item",
    label: "Item",
    sortValue: (r) => r.typeName,
    render: (r) => <span className="text-[#e8eef6]">{r.typeName}</span>,
  },
  {
    id: "me",
    label: "ME",
    align: "right",
    sortValue: (r) => r.materialEfficiency,
    render: (r) => r.materialEfficiency,
  },
  {
    id: "te",
    label: "TE",
    align: "right",
    sortValue: (r) => r.timeEfficiency,
    render: (r) => r.timeEfficiency,
  },
  {
    id: "runs",
    label: "Runs",
    align: "right",
    sortValue: (r) => (r.runs < 0 ? Number.MAX_SAFE_INTEGER : r.runs),
    render: (r) => (r.runs < 0 ? "∞" : r.runs),
  },
  {
    id: "location",
    label: "Location",
    sortValue: (r) => `${r.locationName} ${r.locationFlag}`,
    render: (r) => (
      <span className="text-xs text-[#8b9bb4]">
        {r.locationName}
        {r.locationFlag ? ` · ${r.locationFlag}` : ""}
      </span>
    ),
  },
];

const CORP_JOB_COLUMNS: DataTableColumn<CharacterIndustryJob>[] = [
  {
    id: "activity",
    label: "Activity",
    sortValue: (r) => r.activity,
    render: (r) => r.activity,
  },
  {
    id: "blueprint",
    label: "Blueprint → product",
    sortValue: (r) => r.blueprintName,
    render: (r) => (
      <span className="text-[#e8eef6]">
        {r.blueprintName}
        {r.productName !== "—" ? <span className="text-[#8b9bb4]"> → {r.productName}</span> : null}
      </span>
    ),
  },
  {
    id: "runs",
    label: "Runs",
    align: "right",
    sortValue: (r) => r.runs,
    render: (r) => r.runs,
  },
  {
    id: "location",
    label: "Location",
    sortValue: (r) => r.locationName,
    render: (r) => <span className="text-xs text-[#8b9bb4]">{r.locationName}</span>,
  },
  {
    id: "status",
    label: "Status",
    sortValue: (r) => r.status,
    render: (r) => <span className="text-xs">{r.status}</span>,
  },
  {
    id: "ends",
    label: "Ends",
    sortValue: (r) => parseIsoSort(r.endDate),
    render: (r) => <span className="text-xs">{endCell(r.endDate)}</span>,
  },
];

const CORP_MEMBER_COLUMNS: DataTableColumn<CorpMemberRow>[] = [
  {
    id: "member",
    label: "Member",
    locked: true,
    sortValue: (r) => r.name,
    render: (r) => <span className="text-[#e8eef6]">{r.name}</span>,
  },
  {
    id: "joined",
    label: "Joined",
    sortValue: (r) => parseIsoSort(r.joinDate),
    render: (r) => (
      <span className="text-xs text-[#8b9bb4]">{r.joinDate ? new Date(r.joinDate).toLocaleDateString() : "—"}</span>
    ),
  },
  {
    id: "lastOnline",
    label: "Last online",
    sortValue: (r) => parseIsoSort(r.logoffDate ?? r.logonDate),
    render: (r) => (
      <span className="text-xs text-[#8b9bb4]">
        {r.logoffDate
          ? new Date(r.logoffDate).toLocaleString()
          : r.logonDate
            ? new Date(r.logonDate).toLocaleString()
            : "—"}
      </span>
    ),
  },
  {
    id: "location",
    label: "Location",
    defaultHidden: true,
    sortValue: (r) => r.locationName,
    render: (r) => <span className="text-xs text-[#8b9bb4]">{r.locationName}</span>,
  },
  {
    id: "ship",
    label: "Ship",
    defaultHidden: true,
    sortValue: (r) => r.shipName,
    render: (r) => <span className="text-xs">{r.shipName}</span>,
  },
];

const CORP_CONTACT_COLUMNS: DataTableColumn<CorpContactRow>[] = [
  {
    id: "name",
    label: "Name",
    sortValue: (r) => r.name,
    render: (r) => <span className="text-[#e8eef6]">{r.name}</span>,
  },
  {
    id: "type",
    label: "Type",
    sortValue: (r) => r.contactType,
    render: (r) => <span className="text-xs text-[#8b9bb4]">{r.contactType}</span>,
  },
  {
    id: "standing",
    label: "Standing",
    align: "right",
    sortValue: (r) => r.standing,
    render: (r) => r.standing.toFixed(2),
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