"use client";

import { useMemo, useState } from "react";
import { Collapsible } from "@/components/collapsible";
import { SearchField } from "@/components/search-field";
import { filterAssetTree, normalizeSearchQuery } from "@/lib/asset-search";
import { num } from "@/lib/format";
import type { AssetTreeNode } from "@/lib/types";

type Props = {
  nodes: AssetTreeNode[];
  emptyLabel: string;
};

export function AssetTreeTab({ nodes, emptyLabel }: Props) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(() => filterAssetTree(nodes, query), [nodes, query]);
  const searching = normalizeSearchQuery(query).length > 0;

  if (!nodes.length) {
    return <p className="text-sm text-[#8b9bb4]">{emptyLabel}</p>;
  }

  return (
    <div>
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder="Filter by name…"
        className="mb-3"
      />
      {filtered.length === 0 ? (
        <p className="text-sm text-[#8b9bb4]">No assets match &ldquo;{query.trim()}&rdquo;.</p>
      ) : (
        <div className="space-y-2">
          {filtered.map((n) => (
            <AssetNodeView
              key={n.id}
              node={n}
              depth={0}
              defaultOpen={nodes.length <= 3}
              expandAll={searching}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function AssetNodeView({
  node,
  depth,
  defaultOpen,
  expandAll,
}: {
  node: AssetTreeNode;
  depth: number;
  defaultOpen?: boolean;
  expandAll?: boolean;
}) {
  const hasKids = node.children.length > 0;
  const subtitle =
    node.kind === "stack" && node.quantity != null
      ? `× ${num(node.quantity)}`
      : node.kind !== "stack" && hasKids
        ? `${node.children.length} items`
        : undefined;

  if (!hasKids) {
    return (
      <div className="flex justify-between gap-2 py-0.5 pl-2 text-xs text-[#d5deea]" style={{ marginLeft: depth * 12 }}>
        <span className="truncate">{node.name}</span>
        {node.quantity != null ? <span className="tabular-nums text-[#f0c75e]">× {num(node.quantity)}</span> : null}
      </div>
    );
  }

  return (
    <div style={{ marginLeft: depth * 8 }}>
      <Collapsible
        title={node.name}
        subtitle={subtitle}
        defaultOpen={defaultOpen ?? depth < 2}
        forceOpen={expandAll}
      >
        <div className="space-y-1">
          {node.children.map((child) => (
            <AssetNodeView key={child.id} node={child} depth={depth + 1} expandAll={expandAll} />
          ))}
        </div>
      </Collapsible>
    </div>
  );
}