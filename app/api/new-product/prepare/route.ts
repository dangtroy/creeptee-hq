import { collectionRules, defaultCopy, writeCopy } from "@/lib/copy";
import { captionText, downloadFile } from "@/lib/drive";
import { isBackground } from "@/lib/colors";
import { mockupArt, preview } from "@/lib/mockup";
import { availableColors, pickColors, previewMockups, seedArt } from "@/lib/new-product";
import { createFileAndWait, designKey, findClashes, handleFor, skuFor, uploadBuffer } from "@/lib/shopify-write";
import { bareTitle, isKind, SPECS, type Kind } from "@/lib/kinds";

export const maxDuration = 120;

// Step 2: register the uploaded art in Shopify Files, preview the mockups, draft the copy.
// Nothing is created in Printify or as a product yet; full-size mockups are made on Create.
export async function POST(request: Request) {
  try {
    const { resourceUrl, artUrl, title, driveFileId, captionId, colors: colorNames, background: bg, kind: k } = await request.json();
    const kind: Kind = isKind(k) ? k : "tee";
    const background = isBackground(bg) ? bg : "art";
    let notes = "";
    const name = `${bareTitle(String(title || ""))} ${SPECS[kind].noun}`;
    const alt = `${name} – print file`;

    // Drive files go straight from Drive into the mockup step; saving the print file to Shopify Files runs alongside.
    let raw: Buffer;
    let artReady: Promise<{ url: string }>;
    if (/^https:\/\/cdn\.shopify\.com\//.test(String(artUrl || ""))) {
      // Already saved to Shopify Files (switching a design between tee and hoodie): reuse it.
      const r = await fetch(String(artUrl));
      if (!r.ok) return Response.json({ error: `Couldn't re-read the print file (${r.status}). Add the design again.` }, { status: 400 });
      raw = Buffer.from(await r.arrayBuffer());
      artReady = Promise.resolve({ url: String(artUrl) });
    } else if (driveFileId) {
      const [f, caption] = await Promise.all([downloadFile(String(driveFileId)), captionId ? captionText(String(captionId)).catch(() => "") : Promise.resolve("")]);
      if (!/^image\/(png|jpeg|webp)$/.test(f.mimeType)) return Response.json({ error: "That Drive file isn't a PNG, JPG or WebP." }, { status: 400 });
      if (f.bytes.length > 20 * 1024 * 1024) return Response.json({ error: "That file is over 20 MB, Shopify's limit." }, { status: 400 });
      raw = f.bytes;
      notes = caption;
      artReady = uploadBuffer(f.name, f.mimeType, f.bytes).then((ru) => createFileAndWait(ru, alt));
    } else {
      const art = await createFileAndWait(resourceUrl, alt);
      raw = Buffer.from(await (await fetch(art.url)).arrayBuffer());
      artReady = Promise.resolve(art);
    }
    const trimmed = await mockupArt(raw);

    const handle = handleFor(name, kind);
    const list = await availableColors(false, kind);
    const colors = pickColors(colorNames, list.colors, list.defaultColor);
    let copyError = "";
    const [art, mockups, clashes, copy, rules] = await Promise.all([
      artReady,
      previewMockups(trimmed.png, colors, background, kind),
      findClashes(handle, designKey(name), kind),
      writeCopy(name, await preview(trimmed.png, 1024), notes, kind).catch((e) => {
        copyError = e instanceof Error ? e.message : String(e);
        console.error(`[copywriter] ${copyError}`);
        return null;
      }),
      collectionRules().catch(() => []),
    ]);

    seedArt(art.url, trimmed);

    const warnings: string[] = [];
    if (trimmed.width < 2400) warnings.push(`The art is only ${trimmed.width}px wide once trimmed. Printify prints best from the 5000px "Final" master.`);
    if (process.env.ANTHROPIC_API_KEY && !copy) warnings.push(`The copywriter failed, so the copy starts blank. ${copyError.slice(0, 220)}`);

    const design = designKey(name);
    return Response.json({
      title: name,
      handle,
      design,
      kind,
      price: SPECS[kind].price(),
      skuExample: skuFor(design, "LG", colors[0].code, kind),
      artUrl: art.url,
      artSize: { width: trimmed.width, height: trimmed.height },
      background,
      mockups,
      copy: copy || defaultCopy(name, kind),
      aiCopy: Boolean(copy),
      copywriter: Boolean(process.env.ANTHROPIC_API_KEY),
      clashes,
      collectionRules: rules,
      warnings,
    });
  } catch (e) {
    console.error(`[new-product prepare] ${e instanceof Error ? e.message : e}`);
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
