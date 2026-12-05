import { designKey } from "@/lib/shopify-write";
import { gql } from "@/lib/shopify";
import { driveReady, listFinals } from "@/lib/drive";

export const maxDuration = 60;

async function shopifyDesignKeys(): Promise<Set<string>> {
  const keys = new Set<string>();
  let after: string | null = null;
  for (let i = 0; i < 6; i++) {
    const d: { products: { nodes: { title: string }[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await gql(`query($after: String) { products(first: 250, after: $after) { nodes { title } pageInfo { hasNextPage endCursor } } }`, { after });
    d.products.nodes.forEach((p: { title: string }) => keys.add(designKey(p.title)));
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  return keys;
}

// The team Drive's "Final" print files, each marked if a product with that name already exists in Shopify.
export async function POST() {
  if (!driveReady()) return Response.json({ ready: false, files: [] });
  try {
    const [files, keys] = await Promise.all([listFinals(), shopifyDesignKeys()]);
    return Response.json({ ready: true, files: files.map((f) => ({ ...f, key: designKey(f.name.replace(/\.[a-z]+$/i, "").replace(/\bfinal\b.*$/i, "")) })), shopifyKeys: [...keys] });
  } catch (e) {
    return Response.json({ ready: true, files: [], error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
