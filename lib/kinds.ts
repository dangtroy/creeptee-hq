// Product types the New Product action can make. Each has its own Printify blank, SKU segment,
// price and mockup photo; everything else (colors, backgrounds, copy, the Shopify draft) is shared.

export type Kind = "tee" | "hoodie";
export const KINDS: Kind[] = ["tee", "hoodie"];
export const isKind = (v: unknown): v is Kind => v === "tee" || v === "hoodie";

export type KindSpec = {
  kind: Kind;
  /** Title suffix and the word used on the product: "Tee" / "Hoodie". */
  noun: string;
  /** SKU segment: CREEP-[DESIGN]-[PART]-[COLOR]-[SIZE]. */
  skuPart: string;
  /** Plain garment name for alt text: "t-shirt" / "hoodie". */
  garment: string;
  /** The blank as the copywriter describes it. */
  blank: string;
  /** Shown above the color picker. */
  blankLabel: string;
  /** Size range as the copy says it. */
  sizes: string;
  /** Shopify price, from env so it can change without a deploy. */
  price: () => string;
};

export const SPECS: Record<Kind, KindSpec> = {
  tee: {
    kind: "tee",
    noun: "Tee",
    skuPart: "TEE",
    garment: "t-shirt",
    blank: "Comfort Colors heavyweight garment-dyed tee, sizes SM to 4XL",
    blankLabel: "Comfort Colors 1717",
    sizes: "SM to 4XL",
    price: () => process.env.TEE_PRICE || "32.00",
  },
  hoodie: {
    kind: "hoodie",
    noun: "Hoodie",
    skuPart: "HOOD",
    garment: "hoodie",
    blank: "Lane Seven three-panel fleece hoodie, sizes SM to 3XL",
    blankLabel: "Lane Seven LS14001",
    sizes: "SM to 3XL",
    price: () => process.env.HOODIE_PRICE || "58.00",
  },
};

export const spec = (k: unknown): KindSpec => SPECS[isKind(k) ? k : "tee"];

/** Strips a trailing "Tee" or "Hoodie" so the same design shares one SKU key across product types. */
export const bareTitle = (title: string) => title.trim().replace(/\s+(tee|hoodie)$/i, "");
