import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Background, TeeColor } from "./colors";

// CREEPTEE product-image standard (Sep 2026): the Comfort Colors 1717 black blank, on a charcoal
// background with the design blown up and darkened behind it. 2000x2500 (4:5), same as the catalog.
// The art on the shirt is only trimmed and resized — never recolored, shaded or blurred.
const W = 2000;
const H = 2500;

// Print box on the shirt, measured from the current catalog mockups: ~790px wide (14" print),
// top edge ~3.5" below the collar seam, centered on the shirt's body axis.
const PRINT = { centerX: 1002, top: 650, maxW: 790, maxH: 1000 };

const BASE = [27, 26, 24]; // charcoal
const GHOST = [75, 70, 62]; // the color full-white art reaches in the darkened backdrop
const BG_ART_SCALE = 3.3; // backdrop art width relative to the printed art width

const ASSETS = path.join(process.cwd(), "lib/assets");
const SHIRT = path.join(ASSETS, "cc1717-black-cutout.png");

// ---------- shirt colors ----------

const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const shirts = new Map<string, Promise<Buffer>>();
let blackBase: Promise<{ data: Buffer; info: { width: number; height: number }; lum: Buffer; soft: Buffer }> | null = null;

/**
 * The blank tee in a given Comfort Colors shade. A real photo wins when one is saved as
 * lib/assets/cc1717-<color>-cutout.png (e.g. cc1717-navy-cutout.png). Otherwise the black blank is
 * re-dyed: its folds, seams and garment-dye texture become shading on the new color, and the neck
 * label keeps its own colors. Black itself is the untouched photo.
 */
export function shirtFor(color?: Pick<TeeColor, "name" | "hex"> | null): Promise<Buffer> {
  if (!color || /^black$/i.test(color.name.trim())) return readFile(SHIRT);
  const key = `${slug(color.name)}|${color.hex}`;
  if (!shirts.has(key)) {
    const photo = path.join(ASSETS, `cc1717-${slug(color.name)}-cutout.png`);
    shirts.set(key, existsSync(photo) ? readFile(photo) : dye(color.hex));
  }
  return shirts.get(key)!;
}

async function dye(hex: string): Promise<Buffer> {
  blackBase ||= (async () => {
    const { data, info } = await sharp(SHIRT).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const lum = await sharp(SHIRT).removeAlpha().greyscale().raw().toBuffer();
    const soft = await sharp(SHIRT).removeAlpha().greyscale().blur(4).raw().toBuffer();
    return { data, info, lum, soft };
  })();
  const { data, info, lum, soft } = await blackBase;
  const T = hexRgb(hex);
  const tl = (0.299 * T[0] + 0.587 * T[1] + 0.114 * T[2]) / 255;
  // Lighter shirts get softer shading and less of the wash texture, like the real garment-dyed blanks.
  const shadow = 0.6 - 0.35 * tl;
  const detail = 1 - 0.6 * tl;
  const base = T.map((t) => t * (1 - 0.07 * tl)); // leaves room for highlights on white
  const L0 = 25; // the black blank's typical fabric brightness
  const out = Buffer.from(data);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    if (!data[i + 3]) continue;
    const raw = lum[p];
    const keep = Math.min(1, Math.max(0, (raw - 70) / 30)); // neck label
    const L = soft[p] + (raw - soft[p]) * detail;
    const d = Math.max(-0.6, Math.min(1.2, (L - L0) / L0));
    for (let c = 0; c < 3; c++) {
      const b = base[c];
      const v = d < 0 ? b * (1 + shadow * d) : b + (255 - b) * 0.3 * d;
      out[i + c] = Math.max(0, Math.min(255, Math.round(v * (1 - keep) + data[i + c] * keep)));
    }
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png().toBuffer();
}

/** Trims transparent padding so placement depends on the visible design, not the canvas. Pixels are untouched. */
export async function trimArt(art: Buffer): Promise<{ png: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(art).ensureAlpha().trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true });
  return { png: data, width: info.width, height: info.height };
}

/** Small JPEG for previews in the browser and for the copywriter. */
export async function preview(img: Buffer, width = 640): Promise<Buffer> {
  return sharp(img).resize({ width }).flatten({ background: "#1b1a18" }).jpeg({ quality: 82 }).toBuffer();
}

/** Story/Reels height: same 2000px width at 9:16. */
export const STORY_H = Math.round((W * 16) / 9);

/**
 * Builds the product mockup from already-trimmed art (see trimArt). `canvasH` makes a taller canvas
 * (e.g. STORY_H for 9:16 ads) with the same shirt, centered, and the backdrop filling the extra space.
 * `color` picks the shirt (default black) and `background` the backdrop (default: the art backdrop).
 */
export async function buildMockup(trimmed: Buffer, canvasH = H, opts: { color?: TeeColor; background?: Background } = {}): Promise<Buffer> {
  const [one] = await buildMockups(trimmed, [opts.color || null], opts.background, canvasH);
  return one;
}

/** One mockup per shirt color, sharing the printed art and the backdrop. The art is only resized. */
export async function buildMockups(trimmed: Buffer, colors: (TeeColor | null)[], background: Background = "art", canvasH = H): Promise<Buffer[]> {
  const dy = Math.round((canvasH - H) / 2);
  const meta = await sharp(trimmed).metadata();
  const aw = meta.width || 1;
  const ah = meta.height || 1;

  const scale = Math.min(PRINT.maxW / aw, PRINT.maxH / ah);
  const pw = Math.round(aw * scale);
  const ph = Math.round(ah * scale);
  const printed = await sharp(trimmed).resize(pw, ph, { kernel: "lanczos3" }).png().toBuffer();

  const backdrop = background === "art" ? await buildBackdrop(trimmed, Math.round(pw * BG_ART_SCALE), canvasH) : solid(background, canvasH);

  // On a plain background a soft shadow keeps a light shirt from melting into it (white tee on white).
  const shadow = background === "art" ? [] : [{ input: await shirtShadow(), left: 0, top: dy }];

  return Promise.all(
    colors.map(async (color) =>
      sharp(backdrop, { raw: { width: W, height: canvasH, channels: 3 } })
        .composite([
          ...shadow,
          { input: await shirtFor(color), left: 0, top: dy },
          { input: printed, left: Math.round(PRINT.centerX - pw / 2), top: PRINT.top + dy },
        ])
        .png({ compressionLevel: 9 })
        .toBuffer(),
    ),
  );
}

let shadowPng: Promise<Buffer> | null = null;
function shirtShadow(): Promise<Buffer> {
  shadowPng ||= (async () => {
    const alpha = await sharp(SHIRT).ensureAlpha().extractChannel(3).raw().toBuffer();
    // Shirt silhouette at 22%, nudged 14px down, then softened.
    const shifted = Buffer.alloc(W * H);
    for (let i = 0; i < W * (H - 14); i++) shifted[i + W * 14] = Math.round(alpha[i] * 0.22);
    const mask = await sharp(shifted, { raw: { width: W, height: H, channels: 1 } }).blur(16).extractChannel(0).raw().toBuffer();
    const black = Buffer.alloc(W * H * 3);
    return sharp(black, { raw: { width: W, height: H, channels: 3 } }).joinChannel(mask, { raw: { width: W, height: H, channels: 1 } }).png().toBuffer();
  })();
  return shadowPng;
}

function solid(hex: string, H: number): Buffer {
  const [r, g, b] = hexRgb(hex);
  const out = Buffer.alloc(W * H * 3);
  for (let o = 0; o < out.length; o += 3) {
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
  }
  return out;
}

// Charcoal canvas with the art enlarged, centered, and pushed down to a dim warm grey.
async function buildBackdrop(art: Buffer, width: number, H: number): Promise<Buffer> {
  const { data, info } = await sharp(art).resize({ width, kernel: "lanczos3" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const out = Buffer.alloc(W * H * 3);
  const ox = Math.round((W - info.width) / 2);
  const oy = Math.round((H - info.height) / 2);

  for (let y = 0; y < H; y++) {
    // Soft vignette so the edges sit a touch darker than the middle.
    const vy = (y - H / 2) / (H / 2);
    for (let x = 0; x < W; x++) {
      const vx = (x - W / 2) / (W / 2);
      const vig = 1 - 0.1 * Math.min(1, (vx * vx + vy * vy) / 2);
      let k = 0;
      const sx = x - ox;
      const sy = y - oy;
      if (sx >= 0 && sy >= 0 && sx < info.width && sy < info.height) {
        const i = (sy * info.width + sx) * 4;
        const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
        k = (data[i + 3] / 255) * lum;
      }
      const o = (y * W + x) * 3;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round((BASE[c] + (GHOST[c] - BASE[c]) * k) * vig);
    }
  }
  return out;
}

/**
 * 9:16 version of an existing 4:5 product image when there's no print file to rebuild from:
 * the image sits centered, untouched, on a blurred and darkened copy of itself.
 */
export async function storyFromImage(img: Buffer): Promise<Buffer> {
  const inner = await sharp(img).resize({ width: W, height: H, fit: "cover" }).png().toBuffer();
  const bg = await sharp(img).resize({ width: W, height: STORY_H, fit: "cover" }).blur(40).modulate({ brightness: 0.45 }).png().toBuffer();
  return sharp(bg).composite([{ input: inner, left: 0, top: Math.round((STORY_H - H) / 2) }]).png().toBuffer();
}

/** Both ad sizes for a product: rebuilt from the print file when we have it, else from the product image. */
export async function adImages(opts: { printFileUrl: string | null; productImageUrl: string | null }): Promise<{ feed: Buffer; story: Buffer; source: "print file" | "product image" }> {
  const fetchBuf = async (u: string) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error(`Couldn't download ${u.split("?")[0].split("/").pop()} (${r.status})`);
    return Buffer.from(await r.arrayBuffer());
  };
  if (opts.printFileUrl) {
    const art = await trimArt(await fetchBuf(opts.printFileUrl));
    const [feed, story] = await Promise.all([buildMockup(art.png), buildMockup(art.png, STORY_H)]);
    return { feed, story, source: "print file" };
  }
  if (!opts.productImageUrl) throw new Error("This product has no image and no saved print file to build ads from.");
  const img = await fetchBuf(opts.productImageUrl);
  const feed = await sharp(img).resize({ width: W, height: H, fit: "cover" }).png().toBuffer();
  return { feed, story: await storyFromImage(img), source: "product image" };
}
