import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import type { Background, TeeColor } from "./colors";
import type { Kind } from "./kinds";

// CREEPTEE product-image standard (Sep 2026): the Comfort Colors 1717 black blank, on a charcoal
// background with the design blown up and darkened behind it. 2000x2500 (4:5), same as the catalog.
// The art on the shirt is only trimmed and resized — never recolored, shaded or blurred.
const W = 2000;
const H = 2500;

// Each product type has its blank photo (a cutout on the 2000x2500 canvas) and the print box on it.
// Tee: measured from the catalog mockups, ~790px wide (14" print), top edge ~3.5" below the collar seam.
// Hoodie: Lane Seven LS14001 ghost photo from Printify, framed close (sleeve ends just touch the edges)
// so the body and the print read bigger; the print box scales with the photo, so proportions stay true.
// Its print box is Printify's front area for this blank (14" x 9.33", 4200x2799 at 300dpi) above the
// pocket, so tall art prints shorter than on the tee, exactly as Printify will print it.
type Blank = { file: string; print: { centerX: number; top: number; maxW: number; maxH: number }; L0: number; label: number };
const BLANKS: Record<Kind, Blank> = {
  // L0 = typical fabric brightness of the black photo; label = brightness above which pixels keep their own color (neck label).
  tee: { file: "cc1717", print: { centerX: 1002, top: 650, maxW: 790, maxH: 1000 }, L0: 25, label: 70 },
  hoodie: { file: "ls14001", print: { centerX: 999, top: 1025, maxW: 776, maxH: 513 }, L0: 41, label: 999 },
};

const TEE_PRINT = BLANKS.tee.print;
const BASE = [27, 26, 24]; // charcoal
const GHOST = [75, 70, 62]; // the color full-white art reaches in the darkened backdrop
const BG_ART_SCALE = 3.3; // backdrop art width relative to the printed art width

const ASSETS = path.join(process.cwd(), "lib/assets");
const blankPath = (k: Kind) => path.join(ASSETS, `${BLANKS[k].file}-black-cutout.png`);

// ---------- shirt colors ----------

const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// Everything below can be built at a smaller scale for quick previews (0.4 = 800x1000). Each scale
// keeps its own copy of the blank, the dyed shirts and the shadow, so they're made once per server.
const once = new Map<string, Promise<unknown>>();
function memo<T>(key: string, make: () => Promise<T>): Promise<T> {
  if (!once.has(key)) {
    const p = make();
    p.catch(() => once.delete(key));
    once.set(key, p);
  }
  return once.get(key) as Promise<T>;
}

function blank(s: number, k: Kind): Promise<Buffer> {
  if (s === 1) return memo(`blank|${k}|1`, () => readFile(blankPath(k)));
  return memo(`blank|${k}|${s}`, () => sharp(blankPath(k)).resize(Math.round(W * s), Math.round(H * s)).png({ compressionLevel: 0 }).toBuffer());
}

/**
 * The blank tee in a given Comfort Colors shade. A real photo wins when one is saved as
 * lib/assets/cc1717-<color>-cutout.png (e.g. cc1717-navy-cutout.png). Otherwise the black blank is
 * re-dyed: its folds, seams and garment-dye texture become shading on the new color, and the neck
 * label keeps its own colors. Black itself is the untouched photo.
 */
export function shirtFor(color?: Pick<TeeColor, "name" | "hex"> | null, s = 1, k: Kind = "tee"): Promise<Buffer> {
  if (!color || /^black$/i.test(color.name.trim())) return blank(s, k);
  const photo = path.join(ASSETS, `${BLANKS[k].file}-${slug(color.name)}-cutout.png`);
  return memo(`shirt|${k}|${slug(color.name)}|${color.hex}|${s}`, async () => {
    if (!existsSync(photo)) return dye(color.hex, s, k);
    if (s === 1) return readFile(photo);
    return sharp(photo).resize(Math.round(W * s), Math.round(H * s)).png({ compressionLevel: 0 }).toBuffer();
  });
}

async function dye(hex: string, s: number, k: Kind): Promise<Buffer> {
  const { data, info, lum, soft } = await memo(`black|${k}|${s}`, async () => {
    const src = await blank(s, k);
    const { data, info } = await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const lum = await sharp(src).removeAlpha().greyscale().raw().toBuffer();
    const soft = await sharp(src).removeAlpha().greyscale().blur(Math.max(0.3, 4 * s)).raw().toBuffer();
    return { data, info, lum, soft };
  });
  const T = hexRgb(hex);
  const tl = (0.299 * T[0] + 0.587 * T[1] + 0.114 * T[2]) / 255;
  // Lighter shirts get softer shading and less of the wash texture, like the real garment-dyed blanks.
  const shadow = 0.6 - 0.35 * tl;
  const detail = 1 - 0.6 * tl;
  const base = T.map((t) => t * (1 - 0.07 * tl)); // leaves room for highlights on white
  const { L0, label } = BLANKS[k];
  const out = Buffer.from(data);
  for (let i = 0, p = 0; i < data.length; i += 4, p++) {
    if (!data[i + 3]) continue;
    const raw = lum[p];
    const keep = Math.min(1, Math.max(0, (raw - label) / 30)); // neck label
    const L = soft[p] + (raw - soft[p]) * detail;
    const d = Math.max(-0.6, Math.min(1.2, (L - L0) / L0));
    for (let c = 0; c < 3; c++) {
      const b = base[c];
      const v = d < 0 ? b * (1 + shadow * d) : b + (255 - b) * 0.3 * d;
      out[i + c] = Math.max(0, Math.min(255, Math.round(v * (1 - keep) + data[i + c] * keep)));
    }
  }
  return sharp(out, { raw: { width: info.width, height: info.height, channels: 4 } }).png({ compressionLevel: 0 }).toBuffer();
}

/** Box around every pixel that isn't (nearly) transparent, from raw RGBA. Null when nothing is visible. */
function alphaBox(data: Buffer, w: number, h: number): { left: number; top: number; width: number; height: number } | null {
  let minX = w, minY = h, maxX = -1, maxY = -1;
  for (let y = 0; y < h; y++) {
    const row = y * w * 4 + 3;
    let first = -1;
    for (let x = 0; x < w; x++) if (data[row + x * 4] > 1) { first = x; break; }
    if (first < 0) continue;
    let last = first;
    for (let x = w - 1; x > first; x--) if (data[row + x * 4] > 1) { last = x; break; }
    if (y < minY) minY = y;
    maxY = y;
    if (first < minX) minX = first;
    if (last > maxX) maxX = last;
  }
  return maxX < 0 ? null : { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/**
 * Trims transparent padding so placement depends on the visible design, not the canvas. Pixels are untouched.
 * Finds the edges by scanning the alpha channel (several times faster than libvips' trim on a 5000px master);
 * art with no transparency falls back to trimming a solid border.
 */
export async function trimArt(art: Buffer): Promise<{ png: Buffer; width: number; height: number }> {
  const meta = await sharp(art).metadata();
  if (meta.hasAlpha) {
    const { data, info } = await sharp(art).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const box = alphaBox(data, info.width, info.height) || { left: 0, top: 0, width: info.width, height: info.height };
    const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract(box).png().toBuffer();
    return { png, width: box.width, height: box.height };
  }
  const { data, info } = await sharp(art).ensureAlpha().trim({ threshold: 1 }).png().toBuffer({ resolveWithObject: true });
  return { png: data, width: info.width, height: info.height };
}

/**
 * The art for mockups only: trimmed like trimArt, but first scaled down to what a mockup can show
 * (the backdrop is the largest use, ~2600px). Much faster than trimming the 5000px master.
 * `width` is the trimmed width at the original size, for the "art is too small" warning.
 */
export async function mockupArt(art: Buffer): Promise<{ png: Buffer; width: number; height: number }> {
  const meta = await sharp(art).metadata();
  const k = Math.min(1, 2700 / (meta.width || 1), 3400 / (meta.height || 1));
  const small = sharp(art).resize({ width: Math.max(1, Math.round((meta.width || 1) * k)), kernel: "lanczos3" });
  if (!meta.hasAlpha) {
    const { data, info } = await small.ensureAlpha().trim({ threshold: 1 }).png({ compressionLevel: 0 }).toBuffer({ resolveWithObject: true });
    return { png: data, width: Math.round(info.width / k), height: Math.round(info.height / k) };
  }
  const { data, info } = await small.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const box = alphaBox(data, info.width, info.height) || { left: 0, top: 0, width: info.width, height: info.height };
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } }).extract(box).png({ compressionLevel: 0 }).toBuffer();
  return { png, width: Math.round(box.width / k), height: Math.round(box.height / k) };
}

/** Small JPEG for previews in the browser and for the copywriter. */
export async function preview(img: Buffer, width = 640): Promise<Buffer> {
  return sharp(img).resize({ width }).flatten({ background: "#1b1a18" }).jpeg({ quality: 82 }).toBuffer();
}

/** Story/Reels height: same 2000px width at 9:16. */
export const STORY_H = Math.round((W * 16) / 9);

/** Preview scale: 800x1000, about 6x less work than full size. */
export const PREVIEW_SCALE = 0.4;

export type MockupOpts = { scale?: number; format?: "png" | "jpeg"; kind?: Kind };

/**
 * Builds the product mockup from already-trimmed art (see trimArt). `canvasH` makes a taller canvas
 * (e.g. STORY_H for 9:16 ads) with the same shirt, centered, and the backdrop filling the extra space.
 * `color` picks the shirt (default black) and `background` the backdrop (default: the art backdrop).
 */
export async function buildMockup(trimmed: Buffer, canvasH = H, opts: { color?: TeeColor; background?: Background } = {}): Promise<Buffer> {
  const [one] = await buildMockups(trimmed, [opts.color || null], opts.background, canvasH);
  return one;
}

/**
 * One mockup per shirt color, sharing the printed art and the backdrop. The art is only resized.
 * `scale` below 1 makes a smaller copy for previews; `format` "jpeg" is a high-quality JPEG
 * (4:4:4, q92), which encodes and uploads several times faster than a PNG of the same image.
 */
export async function buildMockups(trimmed: Buffer, colors: (TeeColor | null)[], background: Background = "art", canvasH = H, opts: MockupOpts = {}): Promise<Buffer[]> {
  const s = opts.scale || 1;
  const k = opts.kind || "tee";
  const PRINT = BLANKS[k].print;
  const w = Math.round(W * s);
  const h = Math.round(canvasH * s);
  const dy = Math.round((h - Math.round(H * s)) / 2);
  const meta = await sharp(trimmed).metadata();
  const aw = meta.width || 1;
  const ah = meta.height || 1;

  const scale = Math.min((PRINT.maxW * s) / aw, (PRINT.maxH * s) / ah);
  const pw = Math.max(1, Math.round(aw * scale));
  const ph = Math.max(1, Math.round(ah * scale));
  const [printed, backdrop, shadow] = await Promise.all([
    sharp(trimmed).resize(pw, ph, { kernel: "lanczos3" }).png({ compressionLevel: 0 }).toBuffer(),
    // The backdrop is sized from the tee's print box for every product type, so it looks the same behind a hoodie.
    background === "art" ? buildBackdrop(trimmed, Math.round(aw * Math.min((TEE_PRINT.maxW * s) / aw, (TEE_PRINT.maxH * s) / ah) * BG_ART_SCALE), w, h) : Promise.resolve(solid(background, w, h)),
    // On a plain background a soft shadow keeps a light shirt from melting into it (white tee on white).
    background === "art" ? Promise.resolve(null) : shirtShadow(s, k),
  ]);

  return Promise.all(
    colors.map(async (color) => {
      const img = sharp(backdrop, { raw: { width: w, height: h, channels: 3 } }).composite([
        ...(shadow ? [{ input: shadow, left: 0, top: dy }] : []),
        { input: await shirtFor(color, s, k), left: 0, top: dy },
        { input: printed, left: Math.round(PRINT.centerX * s - pw / 2), top: Math.round(PRINT.top * s) + dy },
      ]);
      return opts.format === "jpeg" ? img.jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer() : img.png({ compressionLevel: 6 }).toBuffer();
    }),
  );
}

function shirtShadow(s: number, k: Kind): Promise<Buffer> {
  return memo(`shadow|${k}|${s}`, async () => {
    const w = Math.round(W * s);
    const h = Math.round(H * s);
    const alpha = await sharp(await blank(s, k)).ensureAlpha().extractChannel(3).raw().toBuffer();
    // Shirt silhouette at 22%, nudged down a little, then softened.
    const off = Math.max(1, Math.round(14 * s));
    const shifted = Buffer.alloc(w * h);
    for (let i = 0; i < w * (h - off); i++) shifted[i + w * off] = Math.round(alpha[i] * 0.22);
    const mask = await sharp(shifted, { raw: { width: w, height: h, channels: 1 } }).blur(Math.max(0.3, 16 * s)).extractChannel(0).raw().toBuffer();
    const black = Buffer.alloc(w * h * 3);
    return sharp(black, { raw: { width: w, height: h, channels: 3 } }).joinChannel(mask, { raw: { width: w, height: h, channels: 1 } }).png({ compressionLevel: 0 }).toBuffer();
  });
}

function solid(hex: string, w: number, h: number): Buffer {
  const [r, g, b] = hexRgb(hex);
  const out = Buffer.alloc(w * h * 3);
  for (let o = 0; o < out.length; o += 3) {
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
  }
  return out;
}

// Charcoal canvas with the art enlarged, centered, and pushed down to a dim warm grey.
async function buildBackdrop(art: Buffer, width: number, W: number, H: number): Promise<Buffer> {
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
