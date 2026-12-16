import { availableColors } from "@/lib/new-product";
import { isKind } from "@/lib/kinds";

// The colors the picker offers: whatever the Printify print provider has for the blank (?kind=tee|hoodie).
export async function GET(request: Request) {
  const q = new URL(request.url).searchParams;
  const k = q.get("kind");
  return Response.json(await availableColors(q.has("fresh"), isKind(k) ? k : "tee"));
}
