import sharp from "sharp";
import { teeColor } from "@/lib/colors";
import { isKind } from "@/lib/kinds";
import { GEMINI_MODELS, generateImage, geminiReady, type GeminiModel } from "@/lib/gemini";
import { newShotPrompt, resizePrompt, sceneById, SCENES } from "@/lib/ad-scenes";
import { describeColors, designRefs, neckLabelRef, promoImage } from "@/lib/ad-art";

export const maxDuration = 180;

type Body = {
  artUrl: string;
  title: string;
  color: { name: string; hex?: string };
  /** A scene id from lib/ad-scenes.ts, or "promo" for the no-AI layout. */
  style: string;
  aspect: "4:5" | "9:16";
  model?: GeminiModel;
  notes?: string;
  /** Colour notes from an earlier call, so they aren't worked out again. */
  colors?: string;
  kind?: string;
  /** base64 JPEG of a 4:5 photo to remake at 9:16. */
  base?: string;
};

// What the panel needs to show: whether the Gemini key is set, and the scene list.
export async function GET() {
  return Response.json({
    ready: geminiReady(),
    scenes: SCENES.map((s) => ({ id: s.id, label: s.label })),
    models: Object.entries(GEMINI_MODELS).map(([id, m]) => ({ id, label: m.label })),
  });
}

// One ad image per call. "promo" is built here without AI; every other style is one Gemini image.
export async function POST(request: Request) {
  try {
    const b = (await request.json()) as Body;
    if (!/^https:\/\/cdn\.shopify\.com\//.test(String(b.artUrl || ""))) return Response.json({ error: "Missing the print file. Prepare the design again." }, { status: 400 });
    if (b.aspect !== "4:5" && b.aspect !== "9:16") return Response.json({ error: "Unknown size." }, { status: 400 });
    const color = teeColor(String(b.color?.name || "Black"), b.color?.hex);
    const kind = isKind(b.kind) ? b.kind : "tee";
    const title = String(b.title || "").trim().replace(/\s+(tee|hoodie)$/i, "") || "Untitled";

    if (b.style === "promo") {
      const img = await promoImage(b.artUrl, color, b.aspect, kind);
      return Response.json({ image: img.toString("base64"), aspect: b.aspect, model: null, colors: b.colors || "" });
    }

    const scene = sceneById(b.style);
    if (!scene) return Response.json({ error: "Unknown style." }, { status: 400 });
    if (!geminiReady()) return Response.json({ error: "GEMINI_API_KEY isn't set in Vercel for this deployment yet." }, { status: 400 });
    if (b.base && b.base.length > 4_000_000) return Response.json({ error: "That photo is too large to remake." }, { status: 400 });

    const [refs, label] = await Promise.all([designRefs(b.artUrl, color, kind), neckLabelRef()]);
    const colors = b.colors || (await describeColors(b.artUrl, refs.art));
    const prompt = b.base ? resizePrompt(b.aspect, kind === "hoodie") : newShotPrompt({ title, colors, shirt: { ...color, kind }, scene, notes: b.notes });
    const images = [...(b.base ? [{ mimeType: "image/jpeg", data: b.base }] : []), ...(kind === "tee" ? [label] : []), refs.mockup, refs.art];

    const out = await generateImage({ prompt, images, aspect: b.aspect, model: b.model === "pro" ? "pro" : "fast" });
    const jpg = await sharp(out.data).jpeg({ quality: 90 }).toBuffer();
    return Response.json({ image: jpg.toString("base64"), aspect: b.aspect, model: out.model, colors });
  } catch (e) {
    console.error(`[ads generate] ${e instanceof Error ? e.message : e}`);
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
