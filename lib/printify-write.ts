import { getJson } from "./core";
import { teeColor, type TeeColor } from "./colors";
import type { Kind } from "./kinds";

// Write side of Printify for the New Product action. Products are created but NEVER published:
// publishing would push Printify's own listing and price over the Shopify product.
const BASE = "https://api.printify.com/v1";
const headers = () => ({
  Authorization: `Bearer ${process.env.PRINTIFY_API_TOKEN}`,
  "User-Agent": "creeptee-hq",
  "Content-Type": "application/json",
});
const pf = (path: string, init: RequestInit = {}) => getJson(`${BASE}${path}`, { ...init, headers: headers() }, "Printify");

// Printify size names → CREEPTEE size codes used in SKUs and on Shopify.
const SIZE_MAP: Record<string, string> = { XS: "XS", S: "SM", M: "MD", L: "LG", XL: "XL", "2XL": "2XL", "3XL": "3XL", "4XL": "4XL", "5XL": "5XL" };

async function shopId(): Promise<number> {
  if (process.env.PRINTIFY_SHOP_ID) return Number(process.env.PRINTIFY_SHOP_ID);
  const shops: any[] = await pf("/shops.json");
  const shop = shops.find((s) => /shopify/i.test(s.sales_channel || "")) || shops[0];
  if (!shop) throw new Error("Printify: no shops on this account");
  return shop.id;
}

export type PrintifyTemplate = {
  shopId: number;
  title: string;
  blueprintId: number;
  providerId: number;
  variants: { id: number; size: string }[];
  /** Every color + size the print provider offers for this blueprint. */
  catalog: { id: number; color: string; size: string }[];
  /** Shirt colors on offer, in the provider's order, with swatch hex and SKU code. */
  colors: TeeColor[];
  /** The template product's own color (Black for the CREEPTEE catalog). */
  defaultColor: string;
  placement: { x: number; topFrac: number; widthFrac: number; angle: number };
  area: { width: number; height: number };
};

/**
 * Blueprint, print provider, enabled variants and print placement are copied from an existing CREEPTEE
 * product (PRINTIFY_TEMPLATE_PRODUCT_ID, or the newest product with CREEP- SKUs), so new tees match the catalog.
 */
export async function printifyTemplate(kind: Kind = "tee"): Promise<PrintifyTemplate> {
  if (kind === "hoodie") return hoodieTemplate();
  const shop = await shopId();
  let product: any;
  if (process.env.PRINTIFY_TEMPLATE_PRODUCT_ID) {
    product = await pf(`/shops/${shop}/products/${process.env.PRINTIFY_TEMPLATE_PRODUCT_ID}.json`);
  } else {
    const pages = await pf(`/shops/${shop}/products.json?limit=20&page=1`);
    const list: any[] = pages.data || [];
    product = list.find((p) => p.variants?.some((v: any) => /^CREEP-/.test(v.sku || ""))) || list[0];
  }
  if (!product) throw new Error("Printify: no existing product to copy settings from. Set PRINTIFY_TEMPLATE_PRODUCT_ID.");

  const variants = (product.variants || [])
    // Prefer the variants carrying CREEP- SKUs (some catalog products show them as disabled), else the enabled ones.
    .filter((v: any, _i: number, all: any[]) => (all.some((x) => /^CREEP-/.test(x.sku || "")) ? /^CREEP-/.test(v.sku || "") : v.is_enabled))
    .map((v: any) => {
      // Titles look like "S / Black" or "Black / S"; take whichever part is a size.
      const parts = String(v.title || "").split("/").map((p: string) => p.trim().toUpperCase());
      const raw = parts.find((p: string) => p in SIZE_MAP) || parts[0];
      return { id: v.id, size: SIZE_MAP[raw] || raw };
    });
  if (!variants.length) throw new Error(`Printify: "${product.title}" has no enabled variants to copy`);

  const catalog = await pf(`/catalog/blueprints/${product.blueprint_id}/print_providers/${product.print_provider_id}/variants.json`);
  const all = (catalog.variants || []).map((v: any) => {
    const raw = String(v.options?.size || "").toUpperCase();
    return { id: v.id as number, color: String(v.options?.color || "").trim(), size: SIZE_MAP[raw] || raw };
  });

  // Swatch hex from the product's own color option when Printify includes it; else our table.
  const hexes = new Map<string, string>();
  for (const o of product.options || []) {
    if (o.type !== "color") continue;
    for (const v of o.values || []) if (v.title && v.colors?.[0]) hexes.set(String(v.title).trim().toLowerCase(), v.colors[0]);
  }
  const names = [...new Set(all.map((v: { color: string }) => v.color).filter(Boolean))] as string[];
  const colors = names.map((n) => teeColor(n, hexes.get(n.toLowerCase())));
  const defaultColor = all.find((v: { id: number }) => v.id === variants[0].id)?.color || "Black";

  const ph = (catalog.variants || []).find((v: any) => v.id === variants[0].id)?.placeholders?.find((p: any) => p.position === "front");
  const area = { width: ph?.width || 4500, height: ph?.height || 5100 };

  // Where the template's front image sits, expressed as top edge + width relative to the print area.
  const img = product.print_areas?.flatMap((a: any) => a.placeholders || []).find((p: any) => p.position === "front")?.images?.[0];
  let placement = { x: 0.5, topFrac: 0.05, widthFrac: 0.9, angle: 0 };
  if (img?.width && img?.height && img?.scale) {
    const hFrac = (img.scale * area.width * (img.height / img.width)) / area.height;
    placement = { x: img.x ?? 0.5, topFrac: Math.max(0, (img.y ?? 0.5) - hFrac / 2), widthFrac: img.scale, angle: img.angle || 0 };
  }

  return { shopId: shop, title: product.title, blueprintId: product.blueprint_id, providerId: product.print_provider_id, variants, catalog: all, colors, defaultColor, placement, area };
}

// Lane Seven Three-Panel Fleece Hoodie (LS14001). There's no CREEPTEE hoodie to copy yet, so the
// settings come from Printify's catalog. Provider 29 is Monster Digital (US, 11 colors, SM–3XL);
// PRINTIFY_HOODIE_PROVIDER_ID switches it (39 = SwiftPOD).
const HOODIE_BLUEPRINT = 439;
const SIZE_ORDER = ["XS", "SM", "MD", "LG", "XL", "2XL", "3XL", "4XL", "5XL"];

async function hoodieTemplate(): Promise<PrintifyTemplate> {
  const shop = await shopId();
  const providerId = Number(process.env.PRINTIFY_HOODIE_PROVIDER_ID || 29);
  const catalog = await pf(`/catalog/blueprints/${HOODIE_BLUEPRINT}/print_providers/${providerId}/variants.json`);
  const all: { id: number; color: string; size: string }[] = (catalog.variants || []).map((v: any) => {
    const raw = String(v.options?.size || "").toUpperCase();
    return { id: v.id as number, color: String(v.options?.color || "").trim(), size: SIZE_MAP[raw] || raw };
  });
  if (!all.length) throw new Error(`Printify: print provider ${providerId} has no variants for the Lane Seven hoodie`);
  const names = [...new Set(all.map((v) => v.color).filter(Boolean))];
  const defaultColor = names.find((n) => /^black$/i.test(n)) || names[0];
  const sizes = SIZE_ORDER.filter((s) => all.some((v) => v.size === s));
  const variants = sizes.map((size) => {
    const v = all.find((x) => x.size === size && x.color === defaultColor) || all.find((x) => x.size === size)!;
    return { id: v.id, size };
  });
  const ph = (catalog.variants || [])[0]?.placeholders?.find((p: any) => p.position === "front");
  return {
    shopId: shop,
    title: "Lane Seven Three-Panel Fleece Hoodie (Printify catalog)",
    blueprintId: HOODIE_BLUEPRINT,
    providerId,
    variants,
    catalog: all,
    colors: names.map((n) => teeColor(n)),
    defaultColor,
    // Full width of the 14" front area, top-aligned like the tee; tall art is shrunk to fit its 9.33" height.
    placement: { x: 0.5, topFrac: 0, widthFrac: 1, angle: 0 },
    area: { width: ph?.width || 4200, height: ph?.height || 2799 },
  };
}

/**
 * The Printify variants for the chosen colors in the template's sizes (SM–4XL), in color order.
 * A size a color doesn't come in is left out and listed in `missing`.
 */
export function variantsFor(t: PrintifyTemplate, colors: TeeColor[]): { variants: { id: number; color: TeeColor; size: string }[]; missing: string[] } {
  const sizes = [...new Set(t.variants.map((v) => v.size))]; // a multi-color template repeats each size
  const variants: { id: number; color: TeeColor; size: string }[] = [];
  const missing: string[] = [];
  for (const color of colors) {
    for (const size of sizes) {
      const hit = t.catalog.find((v) => v.color.toLowerCase() === color.name.toLowerCase() && v.size === size);
      if (hit) variants.push({ id: hit.id, color, size });
      else missing.push(`${color.name} ${size}`);
    }
  }
  return { variants, missing };
}

/** Uploads the print file (base64) to the Printify media library. */
export async function uploadArt(fileName: string, png: Buffer): Promise<{ id: string; width: number; height: number }> {
  const r = await pf("/uploads/images.json", {
    method: "POST",
    body: JSON.stringify({ file_name: fileName, contents: png.toString("base64") }),
  });
  return { id: r.id, width: r.width, height: r.height };
}

export async function createProduct(opts: {
  t: PrintifyTemplate;
  title: string;
  description: string;
  imageId: string;
  imageW: number;
  imageH: number;
  variants: { id: number; color: TeeColor; size: string }[];
  skuFor: (color: TeeColor, size: string) => string;
  /** Shopify price in dollars, e.g. "32.00". */
  price: string;
}): Promise<{ id: string; skuMismatches: string[] }> {
  const { t } = opts;
  if (!opts.variants.length) throw new Error("Printify: none of the chosen colors come in these sizes.");
  // Same printed width as the template; taller art is shrunk so it never runs past the print area.
  const maxH = Math.min(1.27 * t.placement.widthFrac * t.area.width, (0.98 - t.placement.topFrac) * t.area.height);
  let scale = t.placement.widthFrac;
  const hAt = (s: number) => s * t.area.width * (opts.imageH / opts.imageW);
  if (hAt(scale) > maxH) scale = (maxH / hAt(scale)) * scale;
  const y = t.placement.topFrac + hAt(scale) / 2 / t.area.height;

  const variants = opts.variants.map((v) => ({ id: v.id, price: Math.round(Number(opts.price) * 100), is_enabled: true }));
  const skus = new Map(opts.variants.map((v) => [v.id, opts.skuFor(v.color, v.size)]));
  const body = {
    title: opts.title,
    description: opts.description,
    blueprint_id: t.blueprintId,
    print_provider_id: t.providerId,
    variants,
    print_areas: [
      {
        variant_ids: opts.variants.map((v) => v.id),
        placeholders: [{ position: "front", images: [{ id: opts.imageId, x: t.placement.x, y, scale, angle: t.placement.angle }] }],
      },
    ],
  };
  let created: any;
  try {
    created = await pf(`/shops/${t.shopId}/products.json`, { method: "POST", body: JSON.stringify(body) });
  } catch (e) {
    console.error(`[printify create] ${e instanceof Error ? e.message : e} :: ${JSON.stringify({ ...body, print_areas: body.print_areas.map((a) => ({ ...a, variant_ids: a.variant_ids.length })) })}`);
    throw e;
  }

  // Then set the CREEP- SKUs, so Shopify orders route to this product. A failure here doesn't undo the product.
  const want = skus;
  let off = (created.variants || []).filter((v: any) => want.has(v.id) && v.sku !== want.get(v.id));
  if (off.length) {
    try {
      const updated = await pf(`/shops/${t.shopId}/products/${created.id}.json`, {
        method: "PUT",
        body: JSON.stringify({ variants: variants.map((v) => ({ ...v, sku: want.get(v.id) })) }),
      });
      off = (updated.variants || []).filter((v: any) => want.has(v.id) && v.sku !== want.get(v.id));
    } catch (e) {
      console.error(`[printify sku] ${e instanceof Error ? e.message : e}`);
    }
  }
  return { id: created.id, skuMismatches: off.map((v: any) => `${v.title}: ${v.sku}`) };
}

export function printifyEditUrl(shop: number, productId: string) {
  return `https://printify.com/app/product-details/${productId}?shopId=${shop}`;
}
