import { captionText, downloadFile } from "@/lib/drive";
import { uploadBuffer } from "@/lib/shopify-write";

export const maxDuration = 120;

// Pulls a print file from the team Drive straight into Shopify's upload storage (server to server, no size cap
// from the browser), plus the design's caption doc text when there is one. Then the normal prepare step runs.
export async function POST(request: Request) {
  try {
    const { fileId, captionId } = await request.json();
    const f = await downloadFile(String(fileId));
    if (!/^image\/(png|jpeg|webp)$/.test(f.mimeType)) return Response.json({ error: "That Drive file isn't a PNG, JPG or WebP." }, { status: 400 });
    if (f.bytes.length > 20 * 1024 * 1024) return Response.json({ error: "That file is over 20 MB, Shopify's limit." }, { status: 400 });
    const [resourceUrl, caption] = await Promise.all([
      uploadBuffer(f.name, f.mimeType, f.bytes),
      captionId ? captionText(String(captionId)).catch(() => "") : Promise.resolve(""),
    ]);
    return Response.json({ resourceUrl, caption });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
