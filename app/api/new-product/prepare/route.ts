import { collectionRules, defaultCopy, writeCopy } from "@/lib/copy";
import { buildMockup, preview, trimArt } from "@/lib/mockup";
import { createFileAndWait, designKey, findClashes, handleFor, skuFor, uploadBuffer } from "@/lib/shopify-write";

export const maxDuration = 120;

// Step 2: register the uploaded art in Shopify Files, build the mockup, draft the copy.
// Nothing is created in Printify or as a product yet.
export async function POST(request: Request) {
  try {
    const { resourceUrl, title, notes } = await request.json();
    const name = String(title || "").trim().replace(/\s+tee$/i, "") + " Tee";
    const art = await createFileAndWait(resourceUrl, `${name} – print file`);
    const raw = Buffer.from(await (await fetch(art.url)).arrayBuffer());
    const trimmed = await trimArt(raw);

    const handle = handleFor(name);
    const mockup = await buildMockup(trimmed.png);
    let copyError = "";
    const [mockupResourceUrl, clashes, copy, rules] = await Promise.all([
      uploadBuffer(`${handle}_mockup_bg.png`, "image/png", mockup),
      findClashes(handle, designKey(name)),
      writeCopy(name, await preview(trimmed.png, 1024), String(notes || "")).catch((e) => {
        copyError = e instanceof Error ? e.message : String(e);
        console.error(`[copywriter] ${copyError}`);
        return null;
      }),
      collectionRules().catch(() => []),
    ]);

    const warnings: string[] = [];
    if (trimmed.width < 2400) warnings.push(`The art is only ${trimmed.width}px wide once trimmed. Printify prints best from the 5000px "Final" master.`);
    if (process.env.ANTHROPIC_API_KEY && !copy) warnings.push(`The copywriter failed, so the copy starts blank. ${copyError.slice(0, 220)}`);

    const design = designKey(name);
    return Response.json({
      title: name,
      handle,
      design,
      skuExample: skuFor(design, "LG"),
      artUrl: art.url,
      artSize: { width: trimmed.width, height: trimmed.height },
      mockupResourceUrl,
      mockupPreview: `data:image/jpeg;base64,${(await preview(mockup, 720)).toString("base64")}`,
      copy: copy || defaultCopy(name),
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
