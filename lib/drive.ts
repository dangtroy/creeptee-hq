import { getJson } from "./core";

// Client for the Drive bridge (drive-bridge/Code.gs, a Google Apps Script web app running as Troy).
export type DriveFinal = { id: string; name: string; folder: string; size: number; modified: string; captionId: string | null; url: string };

export const driveReady = () => Boolean(process.env.DRIVE_BRIDGE_URL && process.env.DRIVE_BRIDGE_SECRET);

async function call(params: Record<string, string>) {
  if (!driveReady()) throw new Error("The Drive bridge isn't set up yet (DRIVE_BRIDGE_URL and DRIVE_BRIDGE_SECRET in Vercel).");
  const qs = new URLSearchParams({ ...params, secret: process.env.DRIVE_BRIDGE_SECRET! });
  const body = await getJson(`${process.env.DRIVE_BRIDGE_URL}?${qs}`, { redirect: "follow" }, "Drive");
  if (body?.error) throw new Error(`Drive: ${body.error}`);
  return body;
}

export async function listFinals(): Promise<DriveFinal[]> {
  return (await call({ action: "list" })).files || [];
}

export async function downloadFile(id: string): Promise<{ name: string; mimeType: string; bytes: Buffer }> {
  const r = await call({ action: "file", id });
  return { name: r.name, mimeType: r.mimeType, bytes: Buffer.from(r.base64, "base64") };
}

export async function captionText(id: string): Promise<string> {
  return String((await call({ action: "caption", id })).text || "").trim();
}
