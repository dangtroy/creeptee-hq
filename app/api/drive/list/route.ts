import { designKey } from "@/lib/shopify-write";
import { gql } from "@/lib/shopify";
import { driveReady, listFinals } from "@/lib/drive";

export const maxDuration = 60;

async function shopifyDesignKeys(): Promise<{ keys: Set<string>; driveIds: Set<string> }> {
  const keys = new Set<string>();
  const driveIds = new Set<string>();
  let after: string | null = null;
  for (let i = 0; i < 6; i++) {
    const d: { products: { nodes: { title: string; drive: { value: string } | null }[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await gql(
      `query($after: String) { products(first: 250, after: $after) { nodes { title drive: metafield(namespace: "creeptee", key: "drive_file_id") { value } } pageInfo { hasNextPage endCursor } } }`,
      { after },
    );
    d.products.nodes.forEach((p) => {
      keys.add(designKey(p.title));
      if (p.drive?.value) driveIds.add(p.drive.value);
    });
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  return { keys, driveIds };
}

// The team Drive's "Final" print files, each marked if a product with that name already exists in Shopify.
export async function POST() {
  if (!driveReady()) return Response.json({ ready: false, files: [] });
  try {
    const [files, { keys, driveIds }] = await Promise.all([listFinals(), shopifyDesignKeys()]);
    // Made = a product was created from this exact Drive file, or a product has the same design name.
    return Response.json({
      ready: true,
      files: files.map((f) => {
        const key = designKey(f.name.replace(/\.[a-z]+$/i, "").replace(/\bfinal\b.*$/i, ""));
        return { ...f, key, made: driveIds.has(f.id) ? "file" : keys.has(key) ? "name" : null };
      }),
    });
  } catch (e) {
    return Response.json({ ready: true, files: [], error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
