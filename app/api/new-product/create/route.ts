import { trimArt } from "@/lib/mockup";
import { isBackground } from "@/lib/colors";
import { artFor, pickColors, uploadMockups } from "@/lib/new-product";
import { createProduct, printifyEditUrl, printifyTemplate, uploadArt, variantsFor } from "@/lib/printify-write";
import { adminUrl, createDraftProduct, designKey, findClashes, handleFor, shopifyTemplate, skuFor } from "@/lib/shopify-write";
import { bareTitle, isKind, SPECS, type Kind } from "@/lib/kinds";

export const maxDuration = 180;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Step 3: Printify product (saved, never published) first, then the Shopify DRAFT with the mockup.
export async function POST(request: Request) {
  const done: { printify?: { id: string; url: string } } = {};
  try {
    const b = await request.json();
    const kind: Kind = isKind(b.kind) ? b.kind : "tee";
    const spec = SPECS[kind];
    const bare = bareTitle(String(b.title || ""));
    if (!bare) return Response.json({ error: "Add a title." }, { status: 400 });
    // Tees keep the plain design name as their title (as before); other kinds add their noun so they stand apart.
    const title = kind === "tee" ? String(b.title).trim() : `${bare} ${spec.noun}`;
    const handle = handleFor(title, kind);
    const design = designKey(title);
    const tags: string[] = (b.tags || []).map((t: string) => String(t).trim()).filter(Boolean);

    const clashes = await findClashes(handle, design, kind);
    if (clashes.length && !b.allowDuplicate) {
      return Response.json({ error: `Already in Shopify: ${clashes.map((c) => c.title).join(", ")}. Change the title, or tick "Create anyway".` }, { status: 409 });
    }

    if (!process.env.PRINTIFY_API_TOKEN) throw new Error("PRINTIFY_API_TOKEN isn't set in Vercel.");
    const [pt, st, raw] = await Promise.all([
      printifyTemplate(kind),
      shopifyTemplate(kind),
      fetch(String(b.artUrl)).then(async (r) => {
        if (!r.ok) throw new Error(`Couldn't re-read the art (${r.status})`);
        return Buffer.from(await r.arrayBuffer());
      }),
    ]);

    // Colors and background come from the review step; names are checked against Printify's list.
    const colors = pickColors(b.colors, pt.colors, pt.defaultColor);
    if (colors.length > 12) return Response.json({ error: "Pick 12 colors or fewer per design." }, { status: 400 });
    const background = isBackground(b.background) ? b.background : "art";
    const { variants, missing } = variantsFor(pt, colors);

    // Full-size mockups build and upload to Shopify while Printify gets the print file.
    const mockups = artFor(String(b.artUrl), raw).then((a) => uploadMockups(a.png, handle, colors, background, kind));
    mockups.catch(() => {});

    // Printify gets the trimmed print file at full resolution; the pixels themselves are untouched.
    const art = await trimArt(raw);
    const upload = await uploadArt(`${handle}.png`, art.png);
    const p = await createProduct({
      t: pt,
      title,
      description: String(b.description || ""),
      imageId: upload.id,
      imageW: upload.width || art.width,
      imageH: upload.height || art.height,
      variants,
      price: spec.price(),
      skuFor: (color, size) => skuFor(design, size, color.code, kind),
    });
    done.printify = { id: p.id, url: printifyEditUrl(pt.shopId, p.id) };

    const mockupFor = new Map((await mockups).map((m) => [m.color.name.toLowerCase(), m.resourceUrl]));
    const description = String(b.description || "").trim();
    const product = await createDraftProduct(
      {
        title,
        handle,
        design,
        descriptionHtml: description ? `<p>${esc(description)}</p>` : "",
        seoTitle: String(b.seoTitle || ""),
        seoDescription: String(b.seoDescription || ""),
        tags,
        colors: colors
          .map((color) => ({ color, mockupResourceUrl: mockupFor.get(color.name.toLowerCase())!, sizes: variants.filter((v) => v.color.name === color.name).map((v) => v.size) }))
          .filter((c) => c.sizes.length),
        mockupAlt: String(b.alt || `${title} by CREEPTEE`),
        driveFileId: b.driveFileId ? String(b.driveFileId) : undefined,
        kind,
      },
      st,
    );

    const warnings: string[] = [];
    if (product.note) warnings.push(product.note);
    if (missing.length) warnings.push(`Printify doesn't offer ${missing.join(", ")}, so those were left out on both sides.`);
    if (p.skuMismatches.length) warnings.push(`Printify didn't take the CREEP- SKUs through its API. Open the Printify product → Pricing → SKU → Edit, set each variant to CREEP-${design}-${spec.skuPart}-[COLOR]-[SIZE] (${colors.map((c) => `${c.name} ${c.code}`).join(", ")}), then Save as draft (don't publish), or orders won't import.`);

    return Response.json({
      ok: true,
      design,
      printify: { ...done.printify, template: pt.title },
      shopify: { id: product.id, handle: product.handle, admin: adminUrl(product.id) },
      colors: colors.map((c) => c.name),
      collections: st.collections.map((c) => c.title),
      warnings,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error(`[new-product create] ${message}`);
    return Response.json({ error: message, printify: done.printify }, { status: 500 });
  }
}
