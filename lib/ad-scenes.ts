// Prompt rules for CREEPTEE ad photos, from the approved daylight-realism setup (Dec 2026):
// casual phone snapshot, hard sun, tight crop, one Comfort Colors 1717 tee flat on the ground,
// the graphic copied exactly from the attached references, the real neck label attached as a reference.
// Words like premium/studio/moody/editorial/cinematic make results look AI-made, so they're avoided.
// Dark shirts go on pale ground and light shirts on darker ground, so the shirt always separates.

export type Scene = {
  id: string;
  label: string;
  look: "daylight" | "night";
  surface: string;
  detail: string;
  /** Ground for light shirts (white, ivory, butter…), when the pale version would swallow them. */
  dark?: { surface: string; detail: string };
};

export const SCENES: Scene[] = [
  {
    id: "grass",
    label: "Dry grass",
    look: "daylight",
    surface: "dry pale golden grass",
    detail: "Short dry straw-coloured grass with a few dead patches and thin stalks, bleached by the sun",
    dark: { surface: "short sunlit lawn grass", detail: "Short uneven green-and-gold lawn grass with a few dry brown patches and clover" },
  },
  {
    id: "concrete",
    label: "Concrete patio",
    look: "daylight",
    surface: "a flat pale concrete patio slab",
    detail: "Pale sun-bleached concrete with fine aggregate texture, a hairline crack and a few faint stains",
    dark: { surface: "a flat dark grey asphalt surface", detail: "Sun-warmed dark grey asphalt with coarse grit texture and a faded paint fleck or two" },
  },
  {
    id: "deck",
    label: "Weathered deck",
    look: "daylight",
    surface: "sun-bleached grey timber decking",
    detail: "Weathered pale grey deck boards with visible grain, small cracks, narrow gaps between boards and a few rusty nail heads",
    dark: { surface: "dark weathered brown timber decking", detail: "Old oiled brown deck boards with visible grain, small cracks, narrow gaps between boards and a few rusty nail heads" },
  },
  {
    id: "sand",
    label: "Beach sand",
    look: "daylight",
    surface: "flat pale beach sand",
    detail: "Dry pale beige beach sand, lightly rippled, with a few footprints and tiny shell fragments",
    dark: { surface: "flat damp beach sand", detail: "Damp darker golden-brown beach sand, lightly rippled, with a few footprints and tiny shell fragments" },
  },
  {
    id: "straw",
    label: "Loose straw",
    look: "daylight",
    surface: "loose pale straw",
    detail: "A thick bed of loose pale yellow straw, stalks crossing in every direction",
  },
  {
    id: "candle",
    label: "Candlelit table (night)",
    look: "night",
    surface: "a dark walnut wood table",
    detail: "Dark richly-grained walnut with knots; two or three lit taper candles with dripping wax at the frame corners, a few dried leaves near them, never on the shirt",
  },
];

export const sceneById = (id: string) => SCENES.find((s) => s.id === id);

/** Light shirts (white, ivory, butter, chambray…) need darker ground to stand out. */
export function isLightShirt(hex: string): boolean {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) || 0);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.55;
}

export type Shirt = { name: string; hex: string; kind?: "tee" | "hoodie" };

const isHoodie = (shirt: Shirt) => shirt.kind === "hoodie";
const noun = (shirt: Shirt) => (isHoodie(shirt) ? "hoodie" : "t-shirt");

const fabric = (shirt: Shirt) =>
  /^black$/i.test(shirt.name)
    ? "washed black with natural soft tonal variation"
    : `garment-dyed ${shirt.name.toLowerCase()} with natural soft tonal variation, the same colour as the attached mockup`;

function label(shirt: Shirt) {
  if (isHoodie(shirt))
    return `The garment is a Lane Seven LS14001 heavyweight fleece pullover hoodie, ${/^black$/i.test(shirt.name) ? "solid black" : `${shirt.name.toLowerCase()}, the same colour as the attached mockup`}, three-panel hood laid flat above the collar, ribbed cuffs and waistband, no kangaroo-pocket graphic. No visible brand label, no drawstring logos.`;
  return `The shirt is a Comfort Colors 1717 heavyweight garment-dyed cotton tee, ${fabric(shirt)}, thick ribbed collar. Inside the collar, visible at the back of the neck opening, is the real Comfort Colors neck label exactly as in the attached neck-label reference photo: a small upright cream/off-white woven twill label with the 'COMFORT COLORS' wordmark in bold black condensed letters on two stacked lines ('COMFORT' above 'COLORS'), a few lines of tiny black microtext below it, and the size line 'L · G · G' at the bottom. Never a grey or generic label, never another brand.`;
}

/** A brand-new shot of one shirt. `colors` names the graphic's elements and their colours; `notes` steers it. */
export function newShotPrompt(opts: { title: string; colors?: string; shirt: Shirt; scene: Scene; notes?: string }): string {
  const s = opts.scene;
  const ground = isLightShirt(opts.shirt.hex) && s.dark ? s.dark : { surface: s.surface, detail: s.detail };
  const shirtWord = `${/^black$/i.test(opts.shirt.name) ? "black" : opts.shirt.name.toLowerCase()} ${noun(opts.shirt)}`;
  const light =
    s.look === "night"
      ? "Warm low light from the candles only, real flame glow falling off into shadow at the edges, soft contact shadows under the shirt."
      : "Hard directional sunlight, genuine sharp shadows along the shirt edges and collar.";

  return [
    `A casual phone snapshot shot from close overhead, camera roughly one metre above the ground, looking straight down at 1 ${shirtWord} laid flat on ${ground.surface}${s.look === "night" ? " at night" : " outdoors in hard afternoon sun"}.`,
    `TIGHT CROP: the ${noun(opts.shirt)} fills almost the entire frame with only a narrow border of ground visible - it is the subject, not the field. Laid slightly askew. Laid fully FLAT and UNFOLDED, sleeves spread out, body smooth - no folding anywhere, so the whole front graphic is visible. Fully in frame, never cut off by the frame edge, ${isHoodie(opts.shirt) ? "hood" : "collar"} at top.`,
    "EVERYTHING IN SHARP FOCUS FRONT TO BACK - deep depth of field, no bokeh, no background blur, no soft falloff. The ground is crisp and detailed right to every edge of the frame, exactly as a phone camera renders a flat overhead scene.",
    label(opts.shirt),
    `Reproduce the ${noun(opts.shirt)}'s front graphic EXACTLY as shown in the attached design references (a product mockup and the print artwork), unaltered: same drawing, same colours, same lettering, nothing redrawn, recoloured, simplified or added - graphic large and clearly legible. It is the '${opts.title}' design${opts.colors ? ` (${opts.colors})` : ""}. It is a FRONT chest print, shown from the front, never from the back.`,
    `${ground.detail}. ${light} Slightly off-centre handheld framing, natural unedited colour. Reads as a real photo someone took, not a product shoot.`,
    opts.notes?.trim() ? `Also: ${opts.notes.trim()}. (Whatever this asks, the shirt, graphic and neck label stay exactly as described above.)` : "",
    `No added text, letters, numbers, logos or watermark anywhere except the ${noun(opts.shirt)} graphic${isHoodie(opts.shirt) ? "" : " and the neck label"}.`,
  ]
    .filter(Boolean)
    .join("\n\n");
}

/** Same shot, different ad size: extend or reframe the scene rather than squashing it. */
export function resizePrompt(aspect: string, hoodie = false): string {
  return [
    `The FIRST attached image is an approved photo. Make the same photo in a ${aspect} frame: same shirt, same graphic, same ground, same light and the same casual phone-photo look. Extend or reframe the surrounding ground naturally to fill the new shape.`,
    `The ${hoodie ? "hoodie" : "shirt"} stays fully inside the frame, never cut off. Nothing is squashed or stretched. The graphic must still match the attached design references exactly${hoodie ? "" : ", and the neck label must match the attached neck-label reference ('COMFORT COLORS', 'L · G · G')"}. No added text, logos or watermark.`,
  ].join("\n\n");
}
