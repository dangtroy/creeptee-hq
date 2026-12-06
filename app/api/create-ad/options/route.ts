import { ASPECTS, GEMINI_MODELS, geminiReady } from "@/lib/gemini";
import { SCENES } from "@/lib/ad-scenes";
import { recentProducts } from "@/lib/shopify-write";

// What the Create ad page needs up front: products to shoot, scenes, sizes, and whether Gemini is set up.
export async function POST() {
  const products = await recentProducts().catch((e) => e as Error);
  return Response.json({
    ready: geminiReady(),
    checker: Boolean(process.env.ANTHROPIC_API_KEY),
    products: products instanceof Error ? [] : products,
    productsError: products instanceof Error ? products.message : null,
    scenes: SCENES.map(({ id, label, look }) => ({ id, label, look })),
    aspects: ASPECTS,
    models: Object.entries(GEMINI_MODELS).map(([id, m]) => ({ id, label: m.label })),
  });
}
