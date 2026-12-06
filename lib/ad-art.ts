import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { InputImage } from "./gemini";
import type { DesignRef } from "./ad-scenes";
import { findPrintFile, productById } from "./shopify-write";

// Reference images for the Create ad action: each design's product mockup + print artwork,
// plus the real Comfort Colors neck label (cropped from the CC1717 blank photo).

const MAX_SIDE = 1536;

/** Shrinks any image to a JPEG reference Gemini can take (keeps request size small). */
export async function toRef(buf: Buffer): Promise<InputImage> {
  const jpg = await sharp(buf).rotate().resize(MAX_SIDE, MAX_SIDE, { fit: "inside", withoutEnlargement: true }).flatten({ background: "#111111" }).jpeg({ quality: 88 }).toBuffer();
  return { mimeType: "image/jpeg", data: jpg.toString("base64") };
}

async function fetchBuf(url: string): Promise<Buffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Couldn't download ${url.split("?")[0].split("/").pop()} (${res.status})`);
  return Buffer.from(await res.arrayBuffer());
}

let labelRef: InputImage | null = null;
export async function neckLabelRef(): Promise<InputImage> {
  if (!labelRef) labelRef = { mimeType: "image/jpeg", data: (await readFile(path.join(process.cwd(), "lib/assets/cc1717-neck-label.jpg"))).toString("base64") };
  return labelRef;
}

export type Upload = { name: string; data: string }; // base64 JPEG/PNG from the browser
export type Designs = { refs: InputImage[]; designs: DesignRef[]; artForCheck: { title: string; image: InputImage }[] };

const titleFromName = (name: string) =>
  name
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_-]+/g, " ")
    .replace(/\b(final|colors?|cores|mockup|transparent|bg)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase()) || "Uploaded design";

/** Loads references for up to two picked products and/or uploaded images. */
export async function loadDesigns(productIds: string[], uploads: Upload[], known: DesignRef[] = []): Promise<Designs> {
  const out: Designs = { refs: [], designs: [], artForCheck: [] };

  for (const id of productIds) {
    const p = await productById(id);
    const [mockUrl, artUrl] = [p.image, await findPrintFile(p.title)];
    const [mock, art] = await Promise.all([mockUrl ? fetchBuf(mockUrl).then(toRef) : null, artUrl ? fetchBuf(artUrl).then((b) => sharp(b).trim().toBuffer()).then(toRef) : null]);
    if (!mock && !art) throw new Error(`"${p.title}" has no product image or print file to copy the graphic from.`);
    if (mock) out.refs.push(mock);
    if (art) out.refs.push(art);
    const title = p.title.replace(/\s+tee$/i, "");
    out.designs.push({ title, colors: known.find((k) => k.title === title)?.colors });
    out.artForCheck.push({ title, image: (art || mock)! });
  }

  for (const u of uploads) {
    const ref = await toRef(Buffer.from(u.data, "base64"));
    out.refs.push(ref);
    const title = titleFromName(u.name);
    out.designs.push({ title, colors: known.find((k) => k.title === title)?.colors });
    out.artForCheck.push({ title, image: ref });
  }

  if (!out.designs.length) throw new Error("Pick a product or upload a design first.");
  if (out.designs.length > 2) throw new Error("Up to two shirts per photo for now.");
  return out;
}

/**
 * One line per design naming the main elements and their exact colours. Stating colours in the prompt
 * stops the model drifting (e.g. a black cat coming back white). Uses Claude when ANTHROPIC_API_KEY is set.
 */
export async function describeColors(items: { title: string; image: InputImage }[]): Promise<Record<string, string>> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || !items.length) return {};
  const results = await Promise.all(
    items.map(async ({ title, image }) => {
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
                  { type: "image", source: { type: "base64", media_type: image.mimeType, data: image.data } },
                  {
                    type: "text",
                    text: "This is a t-shirt graphic. In ONE line under 45 words, list its main drawn elements with their exact colours, and quote any lettering exactly with its colour. Example: grey-lavender raccoon with white face, hot-pink cap, pink-and-white striped tie, cream mug; 'SORRY FOR THE' pink, 'WEIRD VIBES' pink gradient. Reply with the line only.",
                  },
                ],
              },
            ],
          }),
        });
        const body: any = await res.json().catch(() => null);
        const text = (body?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join(" ").trim();
        return [title, text.replace(/\s+/g, " ").slice(0, 400)] as const;
      } catch {
        return [title, ""] as const;
      }
    }),
  );
  return Object.fromEntries(results.filter(([, t]) => t));
}
