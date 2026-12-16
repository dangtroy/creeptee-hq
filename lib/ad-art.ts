import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { TeeColor } from "./colors";
import type { InputImage } from "./gemini";
import type { Kind } from "./kinds";
import { buildMockups, shirtFor } from "./mockup";
import { artFor } from "./new-product";

// Reference images and the no-AI promo layout for "Generate ads" in New products.
// The print file is only resized for references; the promo layout places it pixel-exact.

const MAX_SIDE = 1536;

/** Shrinks an image to a JPEG reference Gemini can take. Transparent art is flattened onto `bg`. */
export async function toRef(buf: Buffer, bg = "#111111"): Promise<InputImage> {
  const jpg = await sharp(buf).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true }).flatten({ background: bg }).jpeg({ quality: 88 }).toBuffer();
  return { mimeType: "image/jpeg", data: jpg.toString("base64") };
}

let labelRef: InputImage | null = null;
/** The real Comfort Colors neck label, so the model doesn't invent one. */
export async function neckLabelRef(): Promise<InputImage> {
  if (!labelRef) labelRef = { mimeType: "image/jpeg", data: (await readFile(path.join(process.cwd(), "lib/assets/cc1717-neck-label.jpg"))).toString("base64") };
  return labelRef;
}

/** The design's mockup on the picked shirt (plain light background) and the print art on that shirt color. */
export async function designRefs(artUrl: string, color: TeeColor, kind: Kind = "tee"): Promise<{ mockup: InputImage; art: InputImage }> {
  const art = await artFor(artUrl);
  const [mock] = await buildMockups(art.png, [color], "#e9e8e4", undefined, { scale: 0.6, format: "jpeg", kind });
  const [mockup, artRef] = await Promise.all([toRef(mock), toRef(art.png, color.hex)]);
  return { mockup, art: artRef };
}

const described = new Map<string, string>();

/**
 * One line naming the graphic's main elements and their exact colours. Stating colours in the prompt
 * stops the model drifting (e.g. a black cat coming back white). Uses Claude when ANTHROPIC_API_KEY is set.
 */
export async function describeColors(artUrl: string, art: InputImage): Promise<string> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return "";
  if (described.has(artUrl)) return described.get(artUrl)!;
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
        max_tokens: 400,
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: art.mimeType, data: art.data } },
              {
                type: "text",
                text: "This is a t-shirt graphic. In ONE line under 45 words, list its main drawn elements with their exact colours, and quote any lettering exactly with its colour. Example: grey-lavender raccoon with white face, hot-pink cap, pink-and-white striped tie, cream mug; 'SORRY FOR THE' pink, 'WEIRD VIBES' pink gradient. Reply with the line only.",
              },
            ],
          },
        ],
      }),
    });
    const body = (await res.json().catch(() => null)) as { content?: { type: string; text?: string }[] } | null;
    const text = (body?.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join(" ").replace(/\s+/g, " ").trim().slice(0, 400);
    if (text) {
      if (described.size > 40) described.delete(described.keys().next().value!);
      described.set(artUrl, text);
    }
    return text;
  } catch {
    return "";
  }
}

// ---------- promo layout (no AI) ----------
// The approved flat composite: the artwork large on a flat tonal background sampled from the art,
// a small glowing shirt bottom-right, room lower-left for one short offer line (added in the browser).

export const PROMO_SIZES = { "4:5": { w: 1080, h: 1350 }, "9:16": { w: 1080, h: 1920 } } as const;
export type PromoAspect = keyof typeof PROMO_SIZES;

// Print box on each 2000x2500 blank, same as BLANKS in lib/mockup.ts.
const PRINTS: Record<Kind, { centerX: number; top: number; maxW: number; maxH: number }> = {
  tee: { centerX: 1002, top: 650, maxW: 790, maxH: 1000 },
  hoodie: { centerX: 999, top: 1025, maxW: 776, maxH: 513 },
};

/** Average colour of the art's visible pixels, pushed dark so the art pops on it. */
async function backdropColor(art: Buffer): Promise<[number, number, number]> {
  const { data } = await sharp(art).resize(64, 64, { fit: "inside" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let r = 0, g = 0, b = 0, n = 0;
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    if (a < 0.5) continue;
    r += data[i];
    g += data[i + 1];
    b += data[i + 2];
    n++;
  }
  if (!n) return [22, 20, 19];
  const avg = [r / n, g / n, b / n];
  // Keep the hue, cap the brightness around 18%, so it reads as a deep tone of the art's own colour.
  const max = Math.max(...avg, 1);
  const k = Math.min(1, 46 / max);
  return avg.map((v) => Math.round(v * k * 0.9 + 6)) as [number, number, number];
}

/** The picked shirt with the art printed on it, transparent around the shirt, trimmed. */
async function shirtCutout(art: Buffer, color: TeeColor, kind: Kind): Promise<Buffer> {
  const s = 0.5;
  const PRINT = PRINTS[kind];
  const meta = await sharp(art).metadata();
  const scale = Math.min((PRINT.maxW * s) / (meta.width || 1), (PRINT.maxH * s) / (meta.height || 1));
  const pw = Math.max(1, Math.round((meta.width || 1) * scale));
  const ph = Math.max(1, Math.round((meta.height || 1) * scale));
  const printed = await sharp(art).resize(pw, ph, { kernel: "lanczos3" }).png().toBuffer();
  const shirt = await shirtFor(color, s, kind);
  const out = await sharp(shirt)
    .composite([{ input: printed, left: Math.round(PRINT.centerX * s - pw / 2), top: Math.round(PRINT.top * s) }])
    .png()
    .toBuffer();
  return sharp(out).trim().png().toBuffer();
}

/** Builds the promo image for one size. The art is only resized, never altered. */
export async function promoImage(artUrl: string, color: TeeColor, aspect: PromoAspect, kind: Kind = "tee"): Promise<Buffer> {
  const { w, h } = PROMO_SIZES[aspect];
  const art = (await artFor(artUrl)).png;
  const [bg, cut] = await Promise.all([backdropColor(art), shirtCutout(art, color, kind)]);

  // Artwork: as large as fits in the upper area, centered.
  const top = Math.round(h * (aspect === "9:16" ? 0.11 : 0.07));
  const areaW = Math.round(w * 0.84);
  const areaH = Math.round(h * (aspect === "9:16" ? 0.58 : 0.6));
  const big = await sharp(art).resize(areaW, areaH, { fit: "inside", kernel: "lanczos3" }).png().toBuffer();
  const bm = await sharp(big).metadata();
  const artLeft = Math.round((w - (bm.width || 0)) / 2);
  const artTop = top + Math.round((areaH - (bm.height || 0)) / 2);

  // Small shirt bottom-right with a soft glow behind it.
  const shirtW = Math.round(w * 0.3);
  const small = await sharp(cut).resize({ width: shirtW }).png().toBuffer();
  const sm = await sharp(small).metadata();
  const sw = sm.width || shirtW;
  const sh = sm.height || shirtW;
  const pad = Math.round(w * 0.06);
  const sLeft = w - sw - pad;
  const sTop = h - sh - pad;
  const glowPad = 60;
  const padded = await sharp(small).ensureAlpha().extend({ top: glowPad, bottom: glowPad, left: glowPad, right: glowPad, background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  const alpha = await sharp(padded).extractChannel(3).blur(28).linear(0.55, 0).raw().toBuffer();
  const gw = sw + glowPad * 2;
  const gh = sh + glowPad * 2;
  const glowColor = Buffer.alloc(gw * gh * 3, 235);
  const glow = await sharp(glowColor, { raw: { width: gw, height: gh, channels: 3 } }).joinChannel(alpha, { raw: { width: gw, height: gh, channels: 1 } }).png().toBuffer();

  return sharp({ create: { width: w, height: h, channels: 3, background: { r: bg[0], g: bg[1], b: bg[2] } } })
    .composite([
      { input: big, left: artLeft, top: artTop },
      { input: glow, left: sLeft - glowPad, top: sTop - glowPad },
      { input: small, left: sLeft, top: sTop },
    ])
    .jpeg({ quality: 92, chromaSubsampling: "4:4:4" })
    .toBuffer();
}
