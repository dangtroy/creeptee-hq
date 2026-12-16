import { designKey } from "@/lib/shopify-write";
import { gql } from "@/lib/shopify";
import { cached } from "@/lib/core";
import { driveKey, driveReady, listFinals } from "@/lib/drive";

export const maxDuration = 60;

type Made = { keys: Map<string, string>; driveIds: Set<string> };

async function shopifyDesignKeys(): Promise<Made> {
  const keys = new Map<string, string>();
  const driveIds = new Set<string>();
  let after: string | null = null;
  for (let i = 0; i < 6; i++) {
    const d: { products: { nodes: { title: string; drive: { value: string } | null }[]; pageInfo: { hasNextPage: boolean; endCursor: string } } } = await gql(
      `query($after: String) { products(first: 250, after: $after) { nodes { title drive: metafield(namespace: "creeptee", key: "drive_file_id") { value } } pageInfo { hasNextPage endCursor } } }`,
      { after },
    );
    d.products.nodes.forEach((p) => {
      const k = designKey(p.title);
      if (k && !keys.has(k)) keys.set(k, p.title);
      if (p.drive?.value) driveIds.add(p.drive.value);
    });
    if (!d.products.pageInfo.hasNextPage) break;
    after = d.products.pageInfo.endCursor;
  }
  return { keys, driveIds };
}

/** Exact name match, or one name inside the other ("Nobody Gives a Shit" ↔ "Oh Look Nobody Gives A Shit Tee"). */
function findMade(key: string, made: Made): string | null {
  if (!key) return null;
  if (made.keys.has(key)) return made.keys.get(key)!;
  if (key.length < 8) return null;
  for (const [k, title] of made.keys) if (k.length >= 8 && (k.includes(key) || key.includes(k))) return title;
  return null;
}

// The team Drive's "Final" print files, each marked if a product already exists in Shopify.
// Both lists are kept for a few minutes so reopening Browse is instant; "fresh" skips that.
export async function POST(req: Request) {
  if (!driveReady()) return Response.json({ ready: false, files: [] });
  const fresh = Boolean((await req.json().catch(() => ({})))?.fresh);
  try {
    const [files, made] = await Promise.all([cached("drive-finals", 10 * 60_000, fresh, listFinals), cached("shopify-design-keys", 5 * 60_000, fresh, shopifyDesignKeys)]);
    return Response.json({
      ready: true,
      files: files.map((f) => {
        const key = driveKey(f.name);
        const match = made.driveIds.has(f.id) ? null : findMade(key, made);
        return { ...f, key, made: made.driveIds.has(f.id) ? "file" : match ? "name" : null, match };
      }),
    });
  } catch (e) {
    return Response.json({ ready: true, files: [], error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
