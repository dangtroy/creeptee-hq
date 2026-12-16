import { isBackground } from "@/lib/colors";
import { trimArt } from "@/lib/mockup";
import { availableColors, makeMockups, pickColors } from "@/lib/new-product";
import { handleFor } from "@/lib/shopify-write";

export const maxDuration = 120;

// Rebuilds a design's mockups after the colors or background change in review. Nothing is created anywhere.
export async function POST(request: Request) {
  try {
    const b = await request.json();
    const name = String(b.title || "").trim().replace(/\s+tee$/i, "") + " Tee";
    if (!/^https:\/\/cdn\.shopify\.com\//.test(String(b.artUrl || ""))) return Response.json({ error: "Missing the print file. Prepare the design again." }, { status: 400 });
    const background = isBackground(b.background) ? b.background : "art";
    const list = await availableColors();
    const colors = pickColors(b.colors, list.colors, list.defaultColor);
    if (colors.length > 12) return Response.json({ error: "Pick 12 colors or fewer per design." }, { status: 400 });

    const r = await fetch(String(b.artUrl));
    if (!r.ok) throw new Error(`Couldn't re-read the art (${r.status})`);
    const trimmed = await trimArt(Buffer.from(await r.arrayBuffer()));
    const mockups = await makeMockups(trimmed.png, handleFor(name), colors, background);
    return Response.json({ background, mockups });
  } catch (e) {
    console.error(`[new-product mockups] ${e instanceof Error ? e.message : e}`);
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
