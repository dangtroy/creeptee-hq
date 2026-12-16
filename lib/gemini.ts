// Google Gemini image generation ("Nano Banana") for "Generate ads" in New products.
// Billed per image to the Google account that owns GEMINI_API_KEY; no Higgsfield credits involved.

export const GEMINI_MODELS = {
  fast: { id: "gemini-3.1-flash-image", label: "Nano Banana 2 (faster, cheaper)" },
  pro: { id: "gemini-3-pro-image", label: "Nano Banana Pro (slower, sharper detail)" },
} as const;
export type GeminiModel = keyof typeof GEMINI_MODELS;

export const ASPECTS = ["4:5", "9:16", "1:1", "16:9"] as const;
export type Aspect = (typeof ASPECTS)[number];

export const geminiReady = () => Boolean(process.env.GEMINI_API_KEY);

export type InputImage = { mimeType: string; data: string }; // base64, no data: prefix

export type GeminiResult = { mimeType: string; data: Buffer; model: string; outputTokens: number | null };

/**
 * One image from a text prompt plus reference images. Gemini returns at most one image per call,
 * so callers ask in parallel for more options.
 */
export async function generateImage(opts: { prompt: string; images: InputImage[]; aspect: Aspect; model?: GeminiModel; size?: "1K" | "2K" }): Promise<GeminiResult> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("GEMINI_API_KEY isn't set in Vercel yet.");
  const model = process.env.GEMINI_IMAGE_MODEL && opts.model !== "pro" ? process.env.GEMINI_IMAGE_MODEL : GEMINI_MODELS[opts.model || "fast"].id;

  const input = [{ text: opts.prompt }, ...opts.images.map((i) => ({ inline_data: { mime_type: i.mimeType, data: i.data } }))];
  const image = { aspectRatio: opts.aspect, imageSize: opts.size || "2K" };
  // v1beta takes the size settings as generationConfig.imageConfig; newer docs show responseFormat.image,
  // so if the API says it doesn't know one field name, the other is tried once.
  const call = (config: Record<string, unknown>) =>
    fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ contents: [{ role: "user", parts: input }], generationConfig: { responseModalities: ["IMAGE"], ...config } }),
    });
  let res = await call({ imageConfig: image });
  let body: any = await res.json().catch(() => null);
  if (res.status === 400 && /imageConfig/i.test(body?.error?.message || "")) {
    res = await call({ responseFormat: { image } });
    body = await res.json().catch(() => null);
  }
  if (!res.ok) {
    const msg = body?.error?.message || `request failed (${res.status})`;
    console.error(`[gemini ${model}] ${res.status} ${msg}`);
    throw new Error(`Gemini ${res.status}: ${msg}`);
  }
  if (body?.promptFeedback?.blockReason) throw new Error(`Gemini blocked the request (${body.promptFeedback.blockReason}). Try different wording.`);

  const cand = body?.candidates?.[0];
  const parts: any[] = cand?.content?.parts || [];
  const img = parts.map((p) => p.inlineData || p.inline_data).find((d) => d?.data);
  if (!img) {
    const text = parts.map((p) => p.text).filter(Boolean).join(" ").slice(0, 200);
    throw new Error(`Gemini didn't return an image (${cand?.finishReason || "no reason given"})${text ? `: ${text}` : ""}. Try again.`);
  }
  return {
    mimeType: img.mimeType || img.mime_type || "image/png",
    data: Buffer.from(img.data, "base64"),
    model,
    outputTokens: body?.usageMetadata?.candidatesTokenCount ?? null,
  };
}
