"use client";

import { DataTable, type DataTableColumn } from "@/components/data-table";
import { SearchField } from "@/components/search-field";
import { isk, iskUnit, num } from "@/lib/format";
import type { TradeItemPayload, TradeLocationQuote } from "@/lib/trade-shared";

type TypeHit = { typeId: number; name: string };

const locationColumns: DataTableColumn<TradeLocationQuote>[] = [
  {
    id: "region",
    label: "Region",
    sortable: true,
    sortValue: (r) => r.regionName,
    render: (r) => r.regionName,
  },
  {
    id: "location",
    label: "Location",
    sortable: true,
    sortValue: (r) => r.locationName,
    render: (r) => (
      <span className="text-[#e8eef6]" title={`ID ${r.locationId}`}>
        {r.locationName}
      </span>
    ),
  },
  {
    id: "sec",
    label: "Sec",
    sortable: true,
    align: "right",
    sortValue: (r) => r.security ?? -1,
    render: (r) =>
      r.security == null ? "—" : (
        <span
          className={
            r.security >= 0.5
              ? "text-[#7dce9a]"
              : r.security > 0
                ? "text-[#f0c75e]"
                : "text-[#e07a7a]"
          }
        >
          {r.security.toFixed(1)}
        </span>
      ),
  },
  {
    id: "sell",
    label: "Best sell",
    sortable: true,
    align: "right",
    sortValue: (r) => r.bestSell ?? -1,
    render: (r) => <span className="tabular-nums text-[#e8eef6]">{isk(r.bestSell)}</span>,
  },
  {
    id: "sellVol",
    label: "Sell vol",
    sortable: true,
    align: "right",
    sortValue: (r) => r.sellVolume,
    render: (r) => <span className="tabular-nums">{num(r.sellVolume)}</span>,
  },
  {
    id: "buy",
    label: "Best buy",
    sortable: true,
    align: "right",
    sortValue: (r) => r.bestBuy ?? -1,
    render: (r) => <span className="tabular-nums text-[#e8eef6]">{isk(r.bestBuy)}</span>,
  },
  {
    id: "buyVol",
    label: "Buy vol",
    sortable: true,
    align: "right",
    sortValue: (r) => r.buyVolume,
    render: (r) => <span className="tabular-nums">{num(r.buyVolume)}</span>,
  },
];

type Props = {
  query: string;
  onQueryChange: (q: string) => void;
  searchBusy: boolean;
  hits: TypeHit[];
  onPickType: (typeId: number) => void;
  item: TradeItemPayload | null;
  itemBusy: boolean;
  itemError: string | null;
};

export function TradeMarketSearchPanel({
  query,
  onQueryChange,
  searchBusy,
  hits,
  onPickType,
  item,
  itemBusy,
  itemError,
}: Props) {
  return (
    <div>
      <p className="mb-3 max-w-2xl text-sm text-[#8b9bb4]">
        Search by item name or type ID. Quotes use your synced market cache when regions match; otherwise ESI is queried
        for that type only.
      </p>
      <SearchField
        value={query}
        onChange={onQueryChange}
        placeholder="Type name or type ID…"
        className="max-w-xl"
      />
      {searchBusy ? <p className="mt-1 text-xs text-[#6d7f9c]">Searching…</p> : null}
      {hits.length > 0 ? (
        <ul className="mt-2 max-w-xl rounded border border-[#243044] bg-[#101826] text-sm">
          {hits.map((h) => (
            <li key={h.typeId}>
              <button
                type="button"
                onClick={() => onPickType(h.typeId)}
                className="flex w-full items-baseline justify-between gap-2 px-3 py-2 text-left hover:bg-[#151d2b]"
              >
                <span className="text-[#e8eef6]">{h.name}</span>
                <span className="shrink-0 text-xs text-[#6d7f9c]">{h.typeId}</span>
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-6">
        {itemBusy ? (
          <p className="text-sm text-[#8b9bb4]">Loading market orders…</p>
        ) : itemError ? (
          <p className="text-sm text-[#e07a7a]">{itemError}</p>
        ) : item ? (
          <div className="space-y-4">
            <header className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
              <h3 className="text-xl font-semibold text-[#f0c75e]">{item.typeName}</h3>
              <span className="text-sm text-[#6d7f9c]">Type {item.typeId}</span>
              <span
                className={`text-xs uppercase tracking-wide ${
                  item.source === "cache" ? "text-[#7dce9a]" : "text-[#8b9bb4]"
                }`}
              >
                {item.source === "cache" ? "Cached sync" : "Live ESI"}
              </span>
            </header>
            <ItemSummary item={item} />
            <DataTable
              tableId="trade.locations"
              columns={locationColumns}
              rows={item.locations}
              getRowKey={(r) => `${r.regionId}:${r.locationId}`}
              defaultSortColumn="region"
              defaultSortDir="asc"
              emptyMessage={
                <p className="text-sm text-[#8b9bb4]">No orders matched your filters in the queried regions.</p>
              }
              wrapperClassName="overflow-x-auto rounded border border-[#243044]"
            />
          </div>
        ) : (
          <p className="text-sm text-[#6d7f9c]">Pick an item from search results to load quotes.</p>
        )}
      </div>
    </div>
  );
}

function ItemSummary({ item }: { item: TradeItemPayload }) {
  const spread =
    item.cheapestAsk != null && item.highestBid != null ? item.cheapestAsk - item.highestBid : null;
  return (
    <div className="flex flex-wrap gap-4 text-sm">
      <Stat label="Cheapest sell" value={isk(item.cheapestAsk)} />
      <Stat label="Highest buy" value={isk(item.highestBid)} />
      <Stat label="Spread" value={spread != null ? iskUnit(spread) : "—"} />
      <Stat label="Regions" value={String(item.regionsQueried.length)} />
      <Stat label="Locations" value={String(item.locations.length)} />
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="block text-xs uppercase tracking-wide text-[#6d7f9c]">{label}</span>
      <span className="tabular-nums text-[#e8eef6]">{value}</span>
    </div>
  );
}