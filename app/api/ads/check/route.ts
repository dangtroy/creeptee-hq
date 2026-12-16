import { teeColor } from "@/lib/colors";
import { isKind } from "@/lib/kinds";
import { designRefs, neckLabelRef } from "@/lib/ad-art";

export const maxDuration = 90;

// Claude compares a generated photo with the real artwork and the real neck label, and lists anything off.
export async function POST(request: Request) {
  try {
    const key = process.env.ANTHROPIC_API_KEY;
    if (!key) return Response.json({ error: "ANTHROPIC_API_KEY isn't set, so the art check is off." }, { status: 400 });
    const b = (await request.json()) as { image: string; artUrl: string; title: string; color: { name: string; hex?: string }; kind?: string };
    if (!b.image) return Response.json({ error: "No photo to check." }, { status: 400 });
    if (!/^https:\/\/cdn\.shopify\.com\//.test(String(b.artUrl || ""))) return Response.json({ error: "Missing the print file." }, { status: 400 });
    const kind = isKind(b.kind) ? b.kind : "tee";
    const [refs, label] = await Promise.all([designRefs(b.artUrl, teeColor(String(b.color?.name || "Black"), b.color?.hex), kind), neckLabelRef()]);

    const img = (m: { mimeType: string; data: string }) => ({ type: "image", source: { type: "base64", media_type: m.mimeType, data: m.data } });
    const content = [
      { type: "text", text: "GENERATED AD PHOTO:" },
      img({ mimeType: "image/jpeg", data: b.image }),
      { type: "text", text: `ORIGINAL ARTWORK for "${String(b.title || "").slice(0, 80)}":` },
      img(refs.art),
      ...(kind === "tee" ? [{ type: "text", text: "REAL NECK LABEL:" }, img(label)] : []),
      {
        type: "text",
        text: `You are checking an AI-generated apparel ad photo before it's used. Compare the shirt graphic in the generated photo against the original artwork element by element: drawing, every colour, every word of lettering (spelling), nothing missing or added, nothing cut off by folds or the frame edge. ${kind === "tee" ? "Check a visible neck label reads 'COMFORT COLORS' (two lines) with 'L · G · G'. " : ""}Check the garment is shown from the front and nothing covers the graphic.
Reply with ONLY JSON: {"pass": true|false, "issues": ["short plain-English issue", ...]}. Ignore tiny unreadable microtext on the label. "pass" is false if the graphic differs from the artwork${kind === "tee" ? " or the label is wrong" : ""}.`,
      },
    ];
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: process.env.ANTHROPIC_CHECK_MODEL || "claude-sonnet-5-5", max_tokens: 1500, messages: [{ role: "user", content }] }),
    });
    type Reply = { content?: { type: string; text?: string }[]; error?: { message?: string } };
    const body = (await res.json().catch(() => null)) as Reply | null;
    if (!res.ok) throw new Error(`Art check ${res.status}: ${body?.error?.message || "request failed"}`);
    const text = (body?.content || []).filter((c) => c.type === "text").map((c) => c.text || "").join("\n");
    const a = text.indexOf("{");
    const z = text.lastIndexOf("}");
    if (a < 0 || z <= a) throw new Error("The art check didn't return a result. Try again.");
    const out = JSON.parse(text.slice(a, z + 1));
    return Response.json({ pass: Boolean(out.pass), issues: Array.isArray(out.issues) ? out.issues.map(String).slice(0, 8) : [] });
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
