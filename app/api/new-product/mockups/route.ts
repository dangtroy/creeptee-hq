import { isBackground } from "@/lib/colors";
import { artFor, availableColors, pickColors, previewMockups } from "@/lib/new-product";

export const maxDuration = 60;

// Previews a design's mockups after the colors or background change in review. Nothing is created or uploaded.
export async function POST(request: Request) {
  try {
    const b = await request.json();
    if (!/^https:\/\/cdn\.shopify\.com\//.test(String(b.artUrl || ""))) return Response.json({ error: "Missing the print file. Prepare the design again." }, { status: 400 });
    const background = isBackground(b.background) ? b.background : "art";
    const list = await availableColors();
    const colors = pickColors(b.colors, list.colors, list.defaultColor);
    if (colors.length > 12) return Response.json({ error: "Pick 12 colors or fewer per design." }, { status: 400 });
    const art = await artFor(String(b.artUrl));
    return Response.json({ background, mockups: await previewMockups(art.png, colors, background) });
  } catch (e) {
    console.error(`[new-product mockups] ${e instanceof Error ? e.message : e}`);
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
