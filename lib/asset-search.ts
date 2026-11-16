import type { AssetTreeNode } from "./types";

export function normalizeSearchQuery(query: string): string {
  return query.trim().toLowerCase();
}

export function textMatches(haystack: string, query: string): boolean {
  const q = normalizeSearchQuery(query);
  if (!q) return true;
  return haystack.toLowerCase().includes(q);
}

/** Keep nodes whose name matches, or that contain matching descendants. Matching folders show all direct contents. */
export function filterAssetTree(nodes: AssetTreeNode[], query: string): AssetTreeNode[] {
  const q = normalizeSearchQuery(query);
  if (!q) return nodes;

  const out: AssetTreeNode[] = [];
  for (const node of nodes) {
    const children = filterAssetTree(node.children, q);
    if (textMatches(node.name, q)) {
      out.push({
        ...node,
        children: children.length > 0 ? children : node.children,
      });
      continue;
    }
    if (children.length > 0) {
      out.push({ ...node, children });
    }
  }
  return out;
}