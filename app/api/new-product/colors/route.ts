import { availableColors } from "@/lib/new-product";

// The shirt colors the picker offers: whatever the Printify print provider has for the CREEPTEE blank.
export async function GET(request: Request) {
  const fresh = new URL(request.url).searchParams.has("fresh");
  return Response.json(await availableColors(fresh));
}
