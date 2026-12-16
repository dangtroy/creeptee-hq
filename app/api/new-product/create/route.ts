import { trimArt } from "@/lib/mockup";
import { pickColors } from "@/lib/new-product";
import { createProduct, printifyEditUrl, printifyTemplate, uploadArt, variantsFor } from "@/lib/printify-write";
import { adminUrl, createDraftProduct, designKey, findClashes, handleFor, shopifyTemplate, skuFor } from "@/lib/shopify-write";

export const maxDuration = 180;

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

// Step 3: Printify product (saved, never published) first, then the Shopify DRAFT with the mockup.
export async function POST(request: Request) {
  const done: { printify?: { id: string; url: string } } = {};
  try {
    const b = await request.json();
    const title = String(b.title || "").trim();
    if (!title) return Response.json({ error: "Add a title." }, { status: 400 });
    const handle = handleFor(title);
    const design = designKey(title);
    const tags: string[] = (b.tags || []).map((t: string) => String(t).trim()).filter(Boolean);

    const clashes = await findClashes(handle, design);
    if (clashes.length && !b.allowDuplicate) {
      return Response.json({ error: `Already in Shopify: ${clashes.map((c) => c.title).join(", ")}. Change the title, or tick "Create anyway".` }, { status: 409 });
    }

    if (!process.env.PRINTIFY_API_TOKEN) throw new Error("PRINTIFY_API_TOKEN isn't set in Vercel.");
    const [pt, st, raw] = await Promise.all([
      printifyTemplate(),
      shopifyTemplate(),
      fetch(String(b.artUrl)).then(async (r) => {
        if (!r.ok) throw new Error(`Couldn't re-read the art (${r.status})`);
        return Buffer.from(await r.arrayBuffer());
      }),
    ]);

    // Colors come from the review step, each with the mockup built for it. Names are checked against Printify's list.
    const sent: { name: string; resourceUrl: string }[] = Array.isArray(b.mockups) ? b.mockups : [];
    const mockupFor = new Map(sent.map((m) => [String(m.name).toLowerCase(), String(m.resourceUrl || "")]));
    const colors = pickColors(sent.map((m) => m.name), pt.colors, pt.defaultColor).filter((c) => mockupFor.get(c.name.toLowerCase()));
    if (!colors.length) return Response.json({ error: "No shirt colors with a mockup. Pick colors and rebuild the mockups." }, { status: 400 });
    const { variants, missing } = variantsFor(pt, colors);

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
      skuFor: (color, size) => skuFor(design, size, color.code),
    });
    done.printify = { id: p.id, url: printifyEditUrl(pt.shopId, p.id) };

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
      },
      st,
    );

    const warnings: string[] = [];
    if (product.note) warnings.push(product.note);
    if (missing.length) warnings.push(`Printify doesn't offer ${missing.join(", ")}, so those were left out on both sides.`);
    if (p.skuMismatches.length) warnings.push(`Printify didn't take the CREEP- SKUs through its API. Open the Printify product → Pricing → SKU → Edit, set each variant to CREEP-${design}-TEE-[COLOR]-[SIZE] (${colors.map((c) => `${c.name} ${c.code}`).join(", ")}), then Save as draft (don't publish), or orders won't import.`);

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
