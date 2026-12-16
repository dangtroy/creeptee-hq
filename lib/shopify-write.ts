import type { TeeColor } from "./colors";
import { bareTitle, SPECS, type Kind } from "./kinds";
import { gql } from "./shopify";

// Write side of Shopify for the New Product action.
// Needs Admin API scopes: write_products, write_files, write_inventory, read_locations (plus the existing read scopes).

export const SIZES = ["SM", "MD", "LG", "XL", "2XL", "3XL", "4XL"] as const;
export const PRICE = SPECS.tee.price();

/** "Things Are Happening Raccoon" → "THINGSAREHAPPENINGRACCOON" (the [DESIGN] SKU segment). */
export function designKey(title: string): string {
  return bareTitle(title)
    .normalize("NFKD")
    .replace(/[^A-Za-z0-9]/g, "")
    .toUpperCase();
}

export const skuFor = (design: string, size: string, colorCode = "BLK", kind: Kind = "tee") => `CREEP-${design}-${SPECS[kind].skuPart}-${colorCode}-${size}`;

export function handleFor(title: string, kind: Kind = "tee"): string {
  return `${bareTitle(title)} ${SPECS[kind].noun}`
    .toLowerCase()
    .normalize("NFKD")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

// ---------- staged uploads ----------

type StagedTarget = { url: string; resourceUrl: string; parameters: { name: string; value: string }[] };

export async function stageUpload(filename: string, mimeType: string, fileSize: number): Promise<StagedTarget> {
  const d = await gql(
    `mutation($input: [StagedUploadInput!]!) {
      stagedUploadsCreate(input: $input) {
        stagedTargets { url resourceUrl parameters { name value } }
        userErrors { field message }
      }
    }`,
    { input: [{ filename, mimeType, resource: "IMAGE", httpMethod: "POST", fileSize: String(fileSize) }] },
  );
  const r = d.stagedUploadsCreate;
  if (r.userErrors.length) throw new Error("Shopify upload: " + r.userErrors.map((e: any) => e.message).join("; "));
  return r.stagedTargets[0];
}

/** Server-side upload of a generated file (the mockup) to a staged target. Returns the resourceUrl. */
export async function uploadBuffer(filename: string, mimeType: string, buf: Buffer): Promise<string> {
  if (!filename.includes(".")) filename += mimeType === "image/png" ? ".png" : ".jpg";
  const t = await stageUpload(filename, mimeType, buf.length);
  const form = new FormData();
  for (const p of t.parameters) form.append(p.name, p.value);
  form.append("file", new Blob([new Uint8Array(buf)], { type: mimeType }), filename);
  const res = await fetch(t.url, { method: "POST", body: form });
  if (!res.ok) throw new Error(`Shopify upload ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return t.resourceUrl;
}

/** Turns an uploaded staged file into a Shopify Files image and waits until its CDN URL is ready. */
export async function createFileAndWait(resourceUrl: string, alt: string): Promise<{ id: string; url: string; width: number; height: number }> {
  const d = await gql(
    `mutation($files: [FileCreateInput!]!) {
      fileCreate(files: $files) { files { id } userErrors { field message } }
    }`,
    { files: [{ originalSource: resourceUrl, contentType: "IMAGE", alt }] },
  );
  const r = d.fileCreate;
  if (r.userErrors.length) throw new Error("Shopify file: " + r.userErrors.map((e: any) => e.message).join("; "));
  const id: string = r.files[0].id;

  for (let i = 0; i < 40; i++) {
    await new Promise((ok) => setTimeout(ok, 1500));
    const q = await gql(
      `query($id: ID!) { node(id: $id) { ... on MediaImage { fileStatus fileErrors { message } image { url width height } } } }`,
      { id },
    );
    const n = q.node;
    if (n?.fileStatus === "READY" && n.image?.url) return { id, url: n.image.url, width: n.image.width, height: n.image.height };
    if (n?.fileStatus === "FAILED") throw new Error("Shopify couldn't process the image: " + (n.fileErrors?.[0]?.message || "unknown error"));
  }
  throw new Error("Shopify is still processing the image. Try again in a minute.");
}

// ---------- template + checks ----------

export type ShopifyTemplate = {
  productType: string;
  vendor: string;
  category: string | null;
  weight: { value: number; unit: string } | null;
  locationId: string;
  metafields: { namespace: string; key: string; type: string; value: string }[];
  collections: { id: string; title: string }[];
};

// Taxonomy + Google Shopping metafields are the same for every CREEPTEE tee, so they're copied from the newest one.
const COPY_NAMESPACES = ["shopify", "mm-google-shopping"];
const DEFAULT_COLLECTIONS = ["new arrivals", "t-shirts"];

// Hoodies don't copy the tee's category or its category metafields (neckline, sleeve length...).
const HOODIE_COLLECTIONS = ["new arrivals", "hoodies", "hoodies & sweatshirts", "sweatshirts & hoodies", "sweatshirts"];
const HOODIE_WEIGHT = { value: Number(process.env.HOODIE_WEIGHT_LB || "1.2"), unit: "POUNDS" };

async function hoodieCategory(): Promise<string | null> {
  try {
    const d = await gql(`query { taxonomy { categories(search: "Hoodies", first: 10) { nodes { id name fullName isLeaf } } } }`, {});
    const nodes: { id: string; name: string; fullName: string }[] = d.taxonomy.categories.nodes;
    const hit = nodes.find((n) => /^hoodies$/i.test(n.name) && /clothing tops/i.test(n.fullName)) || nodes.find((n) => /^hoodies$/i.test(n.name));
    return hit?.id || null;
  } catch {
    return null;
  }
}

export async function shopifyTemplate(kind: Kind = "tee"): Promise<ShopifyTemplate> {
  if (kind === "hoodie") {
    const [t, category] = await Promise.all([shopifyTemplate("tee"), hoodieCategory()]);
    const d = await gql(`query { collections(first: 100) { nodes { id title ruleSet { appliedDisjunctively } } } }`, {});
    return {
      ...t,
      productType: "Hoodie",
      category,
      weight: HOODIE_WEIGHT,
      // Google Shopping fields like gender and age group carry over; anything category-shaped doesn't.
      metafields: t.metafields.filter((m) => m.namespace !== "shopify" && !/categor|product_type|custom_label/i.test(m.key)),
      collections: d.collections.nodes.filter((c: any) => !c.ruleSet && HOODIE_COLLECTIONS.includes(c.title.toLowerCase())),
    };
  }
  const d = await gql(
    `query {
      products(first: 1, query: "sku:CREEP-*", sortKey: CREATED_AT, reverse: true) {
        nodes {
          productType vendor category { id }
          metafields(first: 40) { nodes { namespace key type value } }
          variants(first: 1) { nodes { inventoryItem { measurement { weight { value unit } } inventoryLevels(first: 1) { nodes { location { id } } } } } }
        }
      }
      collections(first: 100) { nodes { id title ruleSet { appliedDisjunctively } } }
      locations(first: 1) { nodes { id } }
    }`,
    {},
  );
  const p = d.products.nodes[0];
  const v = p?.variants.nodes[0]?.inventoryItem;
  const locationId = v?.inventoryLevels.nodes[0]?.location.id || d.locations.nodes[0]?.id;
  if (!locationId) throw new Error("Shopify: no inventory location found");
  return {
    productType: p?.productType || "T-Shirt",
    vendor: p?.vendor || "CREEPTEE",
    category: p?.category?.id || null,
    weight: v?.measurement?.weight || null,
    locationId,
    metafields: (p?.metafields.nodes || []).filter((m: any) => COPY_NAMESPACES.includes(m.namespace)),
    // Manual collections only (smart collections fill themselves from tags).
    collections: d.collections.nodes.filter((c: any) => !c.ruleSet && DEFAULT_COLLECTIONS.includes(c.title.toLowerCase())),
  };
}

/** Existing products that already use this handle or design SKU, so a drop is never created twice. */
// Only true duplicates count: a product with this exact handle, or a variant SKU for this exact design.
// The old single search ("handle:… OR sku:CREEP-<DESIGN>-*") matched loosely, so "Choose Darkness"
// was flagged as a copy of "Always Choose Darkness".
export async function findClashes(handle: string, design: string, kind: Kind = "tee"): Promise<{ title: string; id: string }[]> {
  const d: {
    productByIdentifier: { id: string; title: string } | null;
    productVariants: { nodes: { sku: string | null; product: { id: string; title: string } }[] };
  } = await gql(
    `query($handle: String!, $q: String!) {
      productByIdentifier(identifier: { handle: $handle }) { id title }
      productVariants(first: 100, query: $q) { nodes { sku product { id title } } }
    }`,
    { handle, q: `sku:CREEP-${design}*` },
  );
  const prefix = `CREEP-${design}-`.toUpperCase();
  // A tee and a hoodie of the same design share the [DESIGN] key, so each only clashes with its own type.
  // Older tee SKUs may not have the TEE segment, so for tees anything but another type's segment counts.
  const others = Object.values(SPECS).filter((s) => s.kind !== kind).map((s) => `${prefix}${s.skuPart}-`);
  const mine = (sku: string) => sku.startsWith(prefix) && (kind === "tee" ? !others.some((o) => sku.startsWith(o)) : sku.startsWith(`${prefix}${SPECS[kind].skuPart}-`));
  const found = new Map<string, { id: string; title: string }>();
  if (d.productByIdentifier) found.set(d.productByIdentifier.id, d.productByIdentifier);
  for (const v of d.productVariants.nodes) {
    if (mine((v.sku || "").toUpperCase())) found.set(v.product.id, v.product);
  }
  return [...found.values()];
}

// ---------- create ----------

export type NewProduct = {
  title: string;
  handle: string;
  design: string;
  descriptionHtml: string;
  seoTitle: string;
  seoDescription: string;
  tags: string[];
  /** One entry per shirt color, in the order shown on the product (first = featured image). */
  colors: { color: TeeColor; mockupResourceUrl: string; sizes: string[] }[];
  mockupAlt: string;
  driveFileId?: string;
  kind?: Kind;
};

export async function createDraftProduct(p: NewProduct, t: ShopifyTemplate): Promise<{ id: string; handle: string; note?: string }> {
  try {
    return await productSet(p, t, t.locationId);
  } catch (e) {
    // If the catalog's stock location (Printify's fulfillment location) won't take stock from this app,
    // fall back to the store's own location so the draft still gets made.
    const msg = e instanceof Error ? e.message : String(e);
    if (!/location|inventory/i.test(msg)) throw e;
    const d = await gql(`query { locations(first: 10) { nodes { id name fulfillmentService { id } } } }`, {});
    const own = d.locations.nodes.find((l: any) => !l.fulfillmentService && l.id !== t.locationId);
    if (!own) throw e;
    const r = await productSet(p, t, own.id);
    return { ...r, note: `Stock was set at "${own.name}" instead of the Printify location (${msg}). Move it in Shopify if orders should route to Printify.` };
  }
}

async function productSet(p: NewProduct, t: ShopifyTemplate, locationId: string): Promise<{ id: string; handle: string }> {
  // One color keeps the catalog's Size-only layout; two or more add a Color option, each color with its own mockup.
  const multi = p.colors.length > 1;
  const usedSizes = SIZES.filter((s) => p.colors.some((c) => c.sizes.includes(s)));
  const file = (c: NewProduct["colors"][number]) => ({
    originalSource: c.mockupResourceUrl,
    contentType: "IMAGE",
    alt: multi ? `${p.mockupAlt} (${c.color.name})` : p.mockupAlt,
  });
  const d = await gql(
    `mutation($input: ProductSetInput!) {
      productSet(input: $input, synchronous: true) {
        product { id handle }
        userErrors { field message }
      }
    }`,
    {
      input: {
        title: p.title,
        handle: p.handle,
        descriptionHtml: p.descriptionHtml,
        vendor: t.vendor,
        productType: t.productType,
        ...(t.category ? { category: t.category } : {}),
        status: "DRAFT",
        tags: p.tags,
        seo: { title: p.seoTitle, description: p.seoDescription },
        metafields: [
          ...t.metafields,
          // Remembers which team-Drive file this product came from, so the Drive list knows it's already made.
          ...(p.driveFileId ? [{ namespace: "creeptee", key: "drive_file_id", type: "single_line_text_field", value: p.driveFileId }] : []),
        ],
        collections: t.collections.map((c) => c.id),
        files: p.colors.map((c) => file(c)),
        productOptions: multi
          ? [
              { name: "Color", values: p.colors.map((c) => ({ name: c.color.name })) },
              { name: "Size", values: usedSizes.map((name) => ({ name })) },
            ]
          : [{ name: "Size", values: usedSizes.map((name) => ({ name })) }],
        variants: p.colors.flatMap((c) =>
          SIZES.filter((size) => c.sizes.includes(size)).map((size) => ({
            optionValues: [...(multi ? [{ optionName: "Color", name: c.color.name }] : []), { optionName: "Size", name: size }],
            ...(multi ? { file: file(c) } : {}),
            sku: skuFor(p.design, size, c.color.code, p.kind || "tee"),
            price: SPECS[p.kind || "tee"].price(),
            taxable: true,
            inventoryPolicy: "DENY",
            inventoryItem: {
              tracked: true,
              requiresShipping: true,
              ...(t.weight ? { measurement: { weight: t.weight } } : {}),
            },
            inventoryQuantities: [{ locationId, name: "available", quantity: 9999 }],
          })),
        ).map((v, i) => ({ position: i + 1, ...v })),
      },
    },
  );
  const r = d.productSet;
  if (r.userErrors.length) throw new Error("Shopify: " + r.userErrors.map((e: any) => `${(e.field || []).join(".")} ${e.message}`).join("; "));
  return r.product;
}

export function adminUrl(gid: string): string {
  const store = (process.env.SHOPIFY_STORE_DOMAIN || "").replace(".myshopify.com", "");
  return `https://admin.shopify.com/store/${store}/products/${gid.split("/").pop()}`;
}

// ---------- for the ads action ----------

export type ProductPick = { id: string; title: string; handle: string; status: string; description: string; image: string | null; createdAt: string };

export async function recentProducts(): Promise<ProductPick[]> {
  const d = await gql(
    `query { products(first: 30, query: "sku:CREEP-*", sortKey: CREATED_AT, reverse: true) {
      nodes { id title handle status description createdAt featuredMedia { preview { image { url } } } }
    } }`,
    {},
  );
  return d.products.nodes.map((p: any) => ({
    id: p.id,
    title: p.title,
    handle: p.handle,
    status: p.status,
    description: p.description,
    image: p.featuredMedia?.preview?.image?.url || null,
    createdAt: p.createdAt,
  }));
}

export async function productById(id: string): Promise<ProductPick> {
  const d = await gql(
    `query($id: ID!) { product(id: $id) { id title handle status description createdAt featuredMedia { preview { image { url } } } } }`,
    { id },
  );
  const p = d.product;
  if (!p) throw new Error("Shopify: product not found");
  return { id: p.id, title: p.title, handle: p.handle, status: p.status, description: p.description, image: p.featuredMedia?.preview?.image?.url || null, createdAt: p.createdAt };
}

/** The print file the New Product action saved to Shopify Files ("<Title> – print file"), if there is one. */
export async function findPrintFile(title: string): Promise<string | null> {
  const d = await gql(
    `query($q: String!) { files(first: 10, query: $q, sortKey: CREATED_AT, reverse: true) { nodes { alt ... on MediaImage { image { url } } } } }`,
    { q: `alt:"${title.replace(/"/g, "")} – print file"` },
  );
  const hit = d.files.nodes.find((f: any) => f.alt === `${title} – print file` && f.image?.url);
  return hit?.image?.url || null;
}

export const storeUrl = () => process.env.STORE_URL || "https://creeptee.com";
