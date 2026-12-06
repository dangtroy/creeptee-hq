import sharp from "sharp";
import { ASPECTS, generateImage, type Aspect, type GeminiModel } from "@/lib/gemini";
import { newShotPrompt, refinePrompt, resizePrompt, sceneById, type DesignRef } from "@/lib/ad-scenes";
import { describeColors, loadDesigns, neckLabelRef, type Upload } from "@/lib/ad-art";

export const maxDuration = 180;

type Body = {
  mode: "new" | "refine" | "resize";
  products?: string[];
  uploads?: Upload[];
  designs?: DesignRef[]; // colour notes from an earlier call, so they aren't worked out again
  sceneId?: string;
  notes?: string;
  aspect: Aspect;
  model?: GeminiModel;
  base?: string; // base64 JPEG of the photo being refined/resized
  instruction?: string;
};

// One generated photo per call (the page asks twice in parallel for two options).
export async function POST(request: Request) {
  try {
    const b = (await request.json()) as Body;
    if (!ASPECTS.includes(b.aspect)) return Response.json({ error: "Unknown size." }, { status: 400 });
    if (b.mode !== "new" && !b.base) return Response.json({ error: "Pick the photo to change first." }, { status: 400 });
    if (b.mode === "refine" && !b.instruction?.trim()) return Response.json({ error: "Say what to change." }, { status: 400 });

    const d = await loadDesigns((b.products || []).slice(0, 2), (b.uploads || []).slice(0, 2), b.designs || []);
    const missing = d.artForCheck.filter((a) => !d.designs.find((x) => x.title === a.title)?.colors);
    if (b.mode === "new" && missing.length) {
      const colors = await describeColors(missing);
      d.designs = d.designs.map((x) => ({ ...x, colors: x.colors || colors[x.title] }));
    }

    const label = await neckLabelRef();
    const prompt =
      b.mode === "new"
        ? newShotPrompt({ designs: d.designs, scene: sceneById(b.sceneId || "") || null, notes: b.notes || "" })
        : b.mode === "refine"
          ? refinePrompt(b.instruction!)
          : resizePrompt(b.aspect);
    const images = [...(b.base ? [{ mimeType: "image/jpeg", data: b.base }] : []), label, ...d.refs];

    const out = await generateImage({ prompt, images, aspect: b.aspect, model: b.model });
    const jpg = await sharp(out.data).jpeg({ quality: 90 }).toBuffer();
    const meta = await sharp(jpg).metadata();
    return Response.json({
      image: jpg.toString("base64"),
      width: meta.width,
      height: meta.height,
      aspect: b.aspect,
      model: out.model,
      designs: d.designs,
    });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
