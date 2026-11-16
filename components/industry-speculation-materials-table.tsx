"use client";

import { isk, num } from "@/lib/format";
import type { IndustrySpeculationMaterial } from "@/lib/industry-shared";

type Props = {
  rows: IndustrySpeculationMaterial[];
  overrides: Record<number, string>;
  onOverride: (typeId: number, value: string) => void;
  onReset: (typeId: number) => void;
};

export function IndustrySpeculationMaterialsTable({ rows, overrides, onOverride, onReset }: Props) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="text-left text-[11px] uppercase text-[#8b9bb4]">
          <tr>
            <th className="px-2 py-1">Material</th>
            <th className="px-2 py-1 text-right">Qty (ME)</th>
            <th className="px-2 py-1 text-right">Market</th>
            <th className="px-2 py-1 text-right">Unit buy (ISK)</th>
            <th className="px-2 py-1 text-right">Line</th>
            <th className="px-2 py-1" />
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const draft = overrides[r.typeId];
            const effective =
              draft !== undefined && draft.trim() !== ""
                ? Number(draft)
                : r.unitPrice;
            const lineCost =
              effective != null && Number.isFinite(effective) ? effective * r.qty : null;
            return (
              <tr key={r.typeId} className="border-t border-[#1d2838]">
                <td className="px-2 py-1.5 text-[#e8eef6]">{r.name}</td>
                <td className="px-2 py-1.5 text-right tabular-nums" title={`Base ${r.baseQty}`}>
                  {num(r.qty)}
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums text-[#8b9bb4]">{isk(r.marketUnitPrice)}</td>
                <td className="px-2 py-1.5 text-right">
                  <input
                    type="number"
                    min={0}
                    step="any"
                    className="w-28 rounded border border-[#2a3a51] bg-[#121a27] px-2 py-0.5 text-right text-[#e8eef6]"
                    value={draft ?? (r.unitPrice != null ? String(r.unitPrice) : "")}
                    placeholder="—"
                    onChange={(e) => onOverride(r.typeId, e.target.value)}
                  />
                </td>
                <td className="px-2 py-1.5 text-right tabular-nums">{isk(lineCost)}</td>
                <td className="px-2 py-1.5">
                  {draft !== undefined || r.priceOverridden ? (
                    <button
                      type="button"
                      className="text-xs text-[#8b9bb4] hover:text-[#f0c75e]"
                      onClick={() => onReset(r.typeId)}
                    >
                      Reset
                    </button>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}