// Prompt rules for CREEPTEE ad photos, from the approved daylight-realism setup (Dec 2026):
// casual phone snapshot, hard sun, tight crop, black Comfort Colors 1717 tees flat on pale ground,
// graphics copied exactly from the attached references, the real neck label attached as a reference.
// Words like premium/studio/moody/editorial/cinematic make results look AI-made, so they're avoided.

export type Scene = { id: string; label: string; surface: string; detail: string; look: "daylight" | "night" };

export const SCENES: Scene[] = [
  { id: "grass", label: "Dry golden grass", look: "daylight", surface: "dry pale golden grass", detail: "Short dry straw-coloured grass with a few dead patches and thin stalks, bleached by the sun" },
  { id: "concrete", label: "Concrete patio", look: "daylight", surface: "a flat pale concrete patio slab", detail: "Pale sun-bleached concrete with fine aggregate texture, a hairline crack and a few faint stains" },
  { id: "sand", label: "Beach sand", look: "daylight", surface: "flat pale beach sand", detail: "Dry pale beige beach sand, lightly rippled, with a few footprints and tiny shell fragments" },
  { id: "deck", label: "Weathered deck", look: "daylight", surface: "sun-bleached grey timber decking", detail: "Weathered pale grey deck boards with visible grain, small cracks, narrow gaps between boards and a few rusty nail heads" },
  { id: "straw", label: "Loose straw", look: "daylight", surface: "loose pale straw", detail: "A thick bed of loose pale yellow straw, stalks crossing in every direction" },
  { id: "candle", label: "Candlelit wood table (night)", look: "night", surface: "a dark walnut wood table", detail: "Dark richly-grained walnut with knots; two or three lit taper candles with dripping wax at the frame corners, a few dried leaves near them, never on the shirts" },
];

export const sceneById = (id: string) => SCENES.find((s) => s.id === id);

export type DesignRef = { title: string; colors?: string };

const LABEL =
  "The shirts are Comfort Colors 1717 heavyweight garment-dyed cotton, washed black with natural soft tonal variation, thick ribbed collar. Inside each collar, visible at the back of the neck opening, is the real Comfort Colors neck label exactly as in the attached neck-label reference photo: a small upright cream/off-white woven twill label with the 'COMFORT COLORS' wordmark in bold black condensed letters on two stacked lines ('COMFORT' above 'COLORS'), a few lines of tiny black microtext below it, and the size line 'L · G · G' at the bottom. Every label in the shot is identical. Never a grey or generic label, never another brand.";

function designLines(designs: DesignRef[]): string {
  const where = designs.length === 1 ? [""] : designs.length === 2 ? ["Left shirt: ", "Right shirt: "] : designs.map((_, i) => `Shirt ${i + 1}: `);
  return designs.map((d, i) => `${where[i]}the '${d.title}' design${d.colors ? ` (${d.colors})` : ""}.`).join(" ");
}

/** A brand-new shot. `notes` is whatever the person typed to steer it. */
export function newShotPrompt(opts: { designs: DesignRef[]; scene: Scene | null; notes: string }): string {
  const n = opts.designs.length;
  const shirts = n === 1 ? "1 black t-shirt" : `${n} black t-shirts`;
  const s = opts.scene;
  const surface = s?.surface || "the surface described below";
  const light =
    s?.look === "night"
      ? "Warm low light from the candles only, real flame glow falling off into shadow at the edges, soft contact shadows under the shirts."
      : "Hard directional sunlight, genuine sharp shadows along the shirt edges and collar.";
  const many = n > 1;

  return [
    `A casual phone snapshot shot from close overhead, camera roughly one metre above the ground, looking straight down at ${shirts} laid flat on ${surface}${s?.look === "night" ? " at night" : " outdoors in hard afternoon sun"}.`,
    `TIGHT CROP: the shirt${many ? "s fill" : " fills"} almost the entire frame with only a narrow border of ground visible - the shirt${many ? "s are" : " is"} the subject, not the field. ${many ? "Laid slightly askew side by side with a clear gap between them. CRITICAL: the shirts do NOT overlap or touch at all - no sleeve or hem of one shirt lies on another. " : "Laid slightly askew. "}Laid fully FLAT and UNFOLDED, sleeves spread out, body smooth - no folding anywhere, so the whole front graphic is visible. Fully in frame, never cut off by the frame edge, collar at top.`,
    "EVERYTHING IN SHARP FOCUS FRONT TO BACK - deep depth of field, no bokeh, no background blur, no soft falloff. The ground is crisp and detailed right to every edge of the frame, exactly as a phone camera renders a flat overhead scene.",
    LABEL,
    `Reproduce each shirt's front graphic EXACTLY as shown in the attached design references (a product mockup and the print artwork for each design), unaltered: same drawing, same colours, same lettering, nothing redrawn, recoloured, simplified or added - graphics large and clearly legible. ${designLines(opts.designs)} ${many ? "All are" : "It is a"} FRONT chest print${many ? "s" : ""}, shown from the front, never from the back.`,
    `${s ? s.detail + ". " : ""}${light} Slightly off-centre handheld framing, natural unedited colour. Reads as a real photo someone took, not a product shoot.`,
    opts.notes.trim() ? `Also: ${opts.notes.trim()}. (Whatever this asks, the shirts, graphics and neck labels stay exactly as described above.)` : "",
    "No added text, letters, numbers, logos or watermark anywhere except the shirt graphics and the neck labels.",
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Change one thing about an image they liked, keeping everything else. */
export function refinePrompt(instruction: string): string {
  return [
    "The FIRST attached image is an approved photo. Recreate it exactly - same shirts, same positions, same folds, same ground, same light, same framing - and change ONLY this:",
    instruction.trim(),
    "Everything not mentioned stays identical. The shirt graphics must still match the attached design references exactly (same drawing, colours and lettering), and the neck labels must match the attached neck-label reference ('COMFORT COLORS', 'L · G · G'). Keep it looking like a real, casual phone photo. No added text, logos or watermark.",
  ].join("\n\n");
}

/** Same shot, different ad size: extend or reframe the scene rather than squashing it. */
export function resizePrompt(aspect: string): string {
  return [
    `The FIRST attached image is an approved photo. Make the same photo in a ${aspect} frame: same shirts, same graphics, same ground, same light and the same casual phone-photo look. Extend or reframe the surrounding ground naturally to fill the new shape.`,
    "Every shirt stays fully inside the frame, never cut off, and keeps its exact position relative to the other shirts. Nothing is squashed or stretched. The shirt graphics must still match the attached design references exactly, and the neck labels must match the attached neck-label reference ('COMFORT COLORS', 'L · G · G'). No added text, logos or watermark.",
  ].join("\n\n");
}
