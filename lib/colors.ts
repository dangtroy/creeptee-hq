// Comfort Colors 1717 shirt colors: names as Printify lists them, a swatch hex, and the 3-letter
// code used in SKUs (CREEP-[DESIGN]-TEE-[CODE]-[SIZE]). Black stays BLK so existing SKUs never change.
// The live list comes from the Printify catalog (lib/printify-write.ts); this table only fills in
// a hex or code when Printify doesn't give one.

export type TeeColor = { name: string; hex: string; code: string };

const KNOWN: Record<string, { hex: string; code: string }> = {
  black: { hex: "#1b1b1b", code: "BLK" },
  white: { hex: "#f4f4f0", code: "WHT" },
  navy: { hex: "#2e3648", code: "NVY" },
  "true navy": { hex: "#1f2a44", code: "TNV" },
  red: { hex: "#a8303a", code: "RED" },
  crimson: { hex: "#8e2b37", code: "CRM" },
  pepper: { hex: "#4f4d4a", code: "PPR" },
  graphite: { hex: "#4a4a4c", code: "GRP" },
  grey: { hex: "#8c8a86", code: "GRY" },
  granite: { hex: "#8e8d89", code: "GRN" },
  "blue jean": { hex: "#6e8296", code: "BJN" },
  chambray: { hex: "#a7bdd0", code: "CHM" },
  midnight: { hex: "#2e3442", code: "MID" },
  "blue spruce": { hex: "#3e5654", code: "BSP" },
  moss: { hex: "#6c6e4f", code: "MOS" },
  sage: { hex: "#a6ae96", code: "SGE" },
  bay: { hex: "#b8c3a9", code: "BAY" },
  hemp: { hex: "#6f6b53", code: "HMP" },
  espresso: { hex: "#4a3a32", code: "ESP" },
  brick: { hex: "#9e4b3f", code: "BRK" },
  berry: { hex: "#8b3a5a", code: "BRY" },
  watermelon: { hex: "#e0706e", code: "WML" },
  "burnt orange": { hex: "#c86e3c", code: "BOR" },
  yellow: { hex: "#f4c94e", code: "YLW" },
  butter: { hex: "#f2de9a", code: "BTR" },
  ivory: { hex: "#f3ebd9", code: "IVR" },
  seafoam: { hex: "#79a79a", code: "SFM" },
  "flo blue": { hex: "#6c7ec1", code: "FLB" },
  violet: { hex: "#7e7aa4", code: "VLT" },
  orchid: { hex: "#c9b2c8", code: "ORC" },
  // Lane Seven LS14001 hoodie colors (Black, White, Navy and Red are shared with the tee codes above).
  "heather grey": { hex: "#a9a9a7", code: "HGY" },
  "charcoal heather": { hex: "#4b4b4d", code: "CHH" },
  sandshell: { hex: "#d9cbb3", code: "SSH" },
  "oatmeal heather": { hex: "#d6cdbd", code: "OTH" },
  "sports green": { hex: "#1f4d36", code: "SGN" },
  "royal blue": { hex: "#2a4ea0", code: "RYL" },
  "pale pink": { hex: "#efc6cf", code: "PPK" },
};

const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, " ");

/** "Blue Spruce" → "BSP"; unknown names get their first letter plus the next consonants. */
function deriveCode(name: string): string {
  const words = norm(name).toUpperCase().replace(/[^A-Z ]/g, "").split(" ").filter(Boolean);
  if (!words.length) return "CLR";
  if (words.length > 1) return (words[0][0] + words[words.length - 1].replace(/[AEIOU]/g, "").slice(0, 2)).padEnd(3, "X");
  const w = words[0];
  return (w[0] + w.slice(1).replace(/[AEIOU]/g, "") + w.slice(1)).slice(0, 3).padEnd(3, "X");
}

export function teeColor(name: string, hex?: string | null): TeeColor {
  const k = KNOWN[norm(name)];
  const h = hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex.toLowerCase() : k?.hex || "#8c8a86";
  return { name: name.trim(), hex: h, code: k?.code || deriveCode(name) };
}

/** Codes are unique within one product: a clash gets a digit (GRN, GR2). */
export function uniqueCodes(colors: TeeColor[]): TeeColor[] {
  const seen = new Set<string>();
  return colors.map((c) => {
    let code = c.code;
    for (let i = 2; seen.has(code); i++) code = c.code.slice(0, 2) + i;
    seen.add(code);
    return { ...c, code };
  });
}

const titleCase = (k: string) => k.replace(/\b\w/g, (m) => m.toUpperCase());
const HOODIE_NAMES = ["black", "white", "heather grey", "charcoal heather", "red", "sandshell", "oatmeal heather", "sports green", "royal blue", "navy", "pale pink"];

/** Fallback list when Printify can't be reached, so the picker still works for previews. */
export const FALLBACK_COLORS: TeeColor[] = Object.keys(KNOWN).filter((k) => !HOODIE_NAMES.includes(k) || ["black", "white", "red", "navy"].includes(k)).map((k) => teeColor(titleCase(k)));
export const FALLBACK_HOODIE_COLORS: TeeColor[] = HOODIE_NAMES.map((k) => teeColor(titleCase(k)));

/** Mockup background: "art" is the catalog standard (charcoal with the design ghosted behind); otherwise a solid hex. */
export type Background = "art" | `#${string}`;
export const BACKGROUNDS: { value: Background; label: string }[] = [
  { value: "art", label: "Art backdrop" },
  { value: "#ffffff", label: "White" },
  { value: "#e9e8e4", label: "Light grey" },
  { value: "#1b1a18", label: "Charcoal" },
];
export const isBackground = (v: unknown): v is Background => v === "art" || (typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v));
