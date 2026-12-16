import { cached } from "./core";
import { FALLBACK_COLORS, FALLBACK_HOODIE_COLORS, teeColor, uniqueCodes, type Background, type TeeColor } from "./colors";
import { buildMockups, mockupArt, PREVIEW_SCALE } from "./mockup";
import type { Kind } from "./kinds";
import { printifyTemplate } from "./printify-write";
import { uploadBuffer } from "./shopify-write";

export type ColorList = { colors: TeeColor[]; defaultColor: string; live: boolean; error?: string };

/** Colors the Printify provider offers for this product type's blank (cached 30 min). Falls back to a built-in list. */
export async function availableColors(fresh = false, kind: Kind = "tee"): Promise<ColorList> {
  const fallback = kind === "hoodie" ? FALLBACK_HOODIE_COLORS : FALLBACK_COLORS;
  if (!process.env.PRINTIFY_API_TOKEN) return { colors: fallback, defaultColor: "Black", live: false, error: "PRINTIFY_API_TOKEN isn't set" };
  try {
    return await cached(kind === "tee" ? "printify-colors" : `printify-colors|${kind}`, 30 * 60 * 1000, fresh, async () => {
      const t = await printifyTemplate(kind);
      return { colors: t.colors, defaultColor: t.defaultColor, live: true };
    });
  } catch (e) {
    return { colors: fallback, defaultColor: "Black", live: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Turns the color names the browser sent into known colors (unknown names are dropped), with unique SKU codes. */
export function pickColors(names: unknown, list: TeeColor[], fallback: string): TeeColor[] {
  const wanted = (Array.isArray(names) ? names : []).map((n) => String(n).trim()).filter(Boolean);
  const byName = new Map(list.map((c) => [c.name.toLowerCase(), c]));
  const picked = [...new Set(wanted.map((n) => n.toLowerCase()))].map((n) => byName.get(n)).filter((c): c is TeeColor => Boolean(c));
  return uniqueCodes(picked.length ? picked : [byName.get(fallback.toLowerCase()) || teeColor(fallback)]);
}

// The mockup-sized art per print file, so changing colors or background never re-downloads or re-trims it.
const arts = new Map<string, Promise<{ png: Buffer; width: number; height: number }>>();

/** Mockup-sized art for a print file URL (cached per server). Pass `raw` when the bytes are already in hand. */
export function artFor(url: string, raw?: Buffer): Promise<{ png: Buffer; width: number; height: number }> {
  if (!arts.has(url)) {
    const p = (async () => {
      let bytes = raw;
      if (!bytes) {
        const r = await fetch(url);
        if (!r.ok) throw new Error(`Couldn't re-read the art (${r.status})`);
        bytes = Buffer.from(await r.arrayBuffer());
      }
      return mockupArt(bytes);
    })();
    p.catch(() => arts.delete(url));
    if (arts.size > 40) arts.delete(arts.keys().next().value!);
    arts.set(url, p);
  }
  return arts.get(url)!;
}

/** Saves art already trimmed in this request under its Shopify URL, for later rebuilds. */
export function seedArt(url: string, art: { png: Buffer; width: number; height: number }) {
  arts.set(url, Promise.resolve(art));
}

export type MockupPreview = { color: TeeColor; preview: string };

/** Quick 800x1000 previews for the review step. Nothing is uploaded; the full-size mockups are made on Create. */
export async function previewMockups(art: Buffer, colors: TeeColor[], background: Background, kind: Kind = "tee"): Promise<MockupPreview[]> {
  const imgs = await buildMockups(art, colors, background, undefined, { scale: PREVIEW_SCALE, format: "jpeg", kind });
  return imgs.map((img, i) => ({ color: colors[i], preview: `data:image/jpeg;base64,${img.toString("base64")}` }));
}

/** Full-size mockups (2000x2500, high-quality JPEG), uploaded to Shopify staging. Three at a time to keep memory in check. */
export async function uploadMockups(art: Buffer, handle: string, colors: TeeColor[], background: Background, kind: Kind = "tee"): Promise<{ color: TeeColor; resourceUrl: string }[]> {
  const out: { color: TeeColor; resourceUrl: string }[] = [];
  const uploads: Promise<void>[] = [];
  for (let i = 0; i < colors.length; i += 3) {
    const group = colors.slice(i, i + 3);
    const images = await buildMockups(art, group, background, undefined, { format: "jpeg", kind });
    // Uploads run while the next group builds.
    images.forEach((img, j) => {
      const at = i + j;
      uploads.push(uploadBuffer(`${handle}_mockup_${group[j].code.toLowerCase()}.jpg`, "image/jpeg", img).then((resourceUrl) => void (out[at] = { color: group[j], resourceUrl })));
    });
  }
  await Promise.all(uploads);
  return out;
}
