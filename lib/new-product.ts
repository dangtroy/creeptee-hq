import { cached } from "./core";
import { FALLBACK_COLORS, teeColor, uniqueCodes, type Background, type TeeColor } from "./colors";
import { buildMockups, preview } from "./mockup";
import { printifyTemplate } from "./printify-write";
import { uploadBuffer } from "./shopify-write";

export type ColorList = { colors: TeeColor[]; defaultColor: string; live: boolean; error?: string };

/** Shirt colors the Printify provider offers for the CREEPTEE blank (cached 30 min). Falls back to a built-in list. */
export async function availableColors(fresh = false): Promise<ColorList> {
  if (!process.env.PRINTIFY_API_TOKEN) return { colors: FALLBACK_COLORS, defaultColor: "Black", live: false, error: "PRINTIFY_API_TOKEN isn't set" };
  try {
    return await cached("printify-colors", 30 * 60 * 1000, fresh, async () => {
      const t = await printifyTemplate();
      return { colors: t.colors, defaultColor: t.defaultColor, live: true };
    });
  } catch (e) {
    return { colors: FALLBACK_COLORS, defaultColor: "Black", live: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Turns the color names the browser sent into known colors (unknown names are dropped), with unique SKU codes. */
export function pickColors(names: unknown, list: TeeColor[], fallback: string): TeeColor[] {
  const wanted = (Array.isArray(names) ? names : []).map((n) => String(n).trim()).filter(Boolean);
  const byName = new Map(list.map((c) => [c.name.toLowerCase(), c]));
  const picked = [...new Set(wanted.map((n) => n.toLowerCase()))].map((n) => byName.get(n)).filter((c): c is TeeColor => Boolean(c));
  return uniqueCodes(picked.length ? picked : [byName.get(fallback.toLowerCase()) || teeColor(fallback)]);
}

export type MockupOut = { color: TeeColor; resourceUrl: string; preview: string };

/** Builds one mockup per color on the chosen background, uploads each to Shopify staging, and returns small previews. */
export async function makeMockups(trimmed: Buffer, handle: string, colors: TeeColor[], background: Background): Promise<MockupOut[]> {
  const out: MockupOut[] = [];
  // Three at a time keeps memory in check on Vercel (each full-size mockup is ~20 MB raw).
  for (let i = 0; i < colors.length; i += 3) {
    const group = colors.slice(i, i + 3);
    const images = await buildMockups(trimmed, group, background);
    out.push(
      ...(await Promise.all(
        images.map(async (img, j) => ({
          color: group[j],
          resourceUrl: await uploadBuffer(`${handle}_mockup_${group[j].code.toLowerCase()}.png`, "image/png", img),
          preview: `data:image/jpeg;base64,${(await preview(img, 720)).toString("base64")}`,
        })),
      )),
    );
  }
  return out;
}
