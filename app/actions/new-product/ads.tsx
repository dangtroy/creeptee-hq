"use client";

import { useEffect, useState } from "react";
import type { TeeColor } from "@/lib/colors";
import type { Kind } from "@/lib/kinds";
import s from "./ads.module.css";

// "Generate ads" for one design in New products: real-looking photos from Google's Nano Banana
// (Gemini API, billed per image) or the no-AI promo layout, to review, remake and download.

type Info = { ready: boolean; scenes: { id: string; label: string }[]; models: { id: string; label: string }[] };
type Aspect = "4:5" | "9:16";
type Result = {
  id: string;
  style: string;
  label: string;
  color: string;
  aspect: Aspect;
  image?: string; // base64 JPEG
  state: "working" | "done" | "failed";
  error?: string;
  check?: { state: "working" | "done" | "failed"; pass?: boolean; issues?: string[]; error?: string };
};

const PROMO = "promo";
let seq = 0;
const newId = () => `ad${++seq}`;
let infoCache: Promise<Info> | null = null;
const loadInfo = () =>
  (infoCache ||= fetch("/api/ads/generate")
    .then((r) => r.json())
    .catch(() => {
      infoCache = null;
      return { ready: false, scenes: [], models: [] };
    }));

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Draws the promo's one offer line lower-left, small and letterspaced, with a thin rule above. */
async function withOffer(b64: string, text: string): Promise<string> {
  const src = `data:image/jpeg;base64,${b64}`;
  if (!text.trim()) return src;
  const img = new Image();
  img.src = src;
  await img.decode();
  const c = document.createElement("canvas");
  c.width = img.naturalWidth;
  c.height = img.naturalHeight;
  const ctx = c.getContext("2d")!;
  ctx.drawImage(img, 0, 0);
  const w = c.width;
  const x = Math.round(w * 0.065);
  const y = Math.round(c.height - w * 0.085);
  const size = Math.round(w * 0.03);
  ctx.fillStyle = "#f2efe8";
  ctx.font = `600 ${size}px ui-monospace, Consolas, "Courier New", monospace`;
  (ctx as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = `${Math.round(size * 0.18)}px`;
  ctx.textBaseline = "alphabetic";
  const line = text.trim().toUpperCase().slice(0, 32);
  ctx.fillText(line, x, y);
  ctx.fillRect(x, y - size - Math.round(size * 0.9), Math.round(w * 0.08), Math.max(2, Math.round(w * 0.002)));
  return c.toDataURL("image/jpeg", 0.92);
}

export default function AdMaker({ artUrl, title, colors, kind }: { artUrl: string; title: string; colors: TeeColor[]; kind: Kind }) {
  const [info, setInfo] = useState<Info | null>(null);
  const [style, setStyle] = useState("grass");
  const [model, setModel] = useState("fast");
  const [color, setColor] = useState(colors[0]?.name || "Black");
  const [notes, setNotes] = useState("");
  const [offer, setOffer] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [colorNotes, setColorNotes] = useState("");
  const [shown, setShown] = useState<Record<string, string>>({});

  useEffect(() => {
    loadInfo().then((i) => {
      setInfo(i);
      if (!i.ready) setStyle(PROMO);
    });
  }, []);

  // Promo images get the offer line drawn on in the browser; photos are shown as they came back.
  useEffect(() => {
    let alive = true;
    Promise.all(results.filter((r) => r.image).map(async (r) => [r.id, r.style === PROMO ? await withOffer(r.image!, offer) : `data:image/jpeg;base64,${r.image}`] as const)).then((pairs) => {
      if (alive) setShown(Object.fromEntries(pairs));
    });
    return () => {
      alive = false;
    };
  }, [results, offer]);

  const upd = (id: string, p: Partial<Result> | ((r: Result) => Partial<Result>)) =>
    setResults((list) => list.map((r) => (r.id === id ? { ...r, ...(typeof p === "function" ? p(r) : p) } : r)));

  const shirt = colors.find((c) => c.name === color) || colors[0] || { name: "Black", hex: "#1b1b1b", code: "BLK" };
  const styleLabel = (id: string) => (id === PROMO ? "Promo" : info?.scenes.find((x) => x.id === id)?.label || id);

  async function run(r: Result, extra: { base?: string } = {}) {
    try {
      const out = await post<{ image: string; colors: string }>("/api/ads/generate", {
        artUrl,
        title,
        color: { name: shirt.name, hex: shirt.hex },
        kind,
        style: r.style,
        aspect: r.aspect,
        model,
        notes: extra.base ? "" : notes,
        colors: colorNotes || undefined,
        ...extra,
      });
      if (out.colors && !colorNotes) setColorNotes(out.colors);
      upd(r.id, { state: "done", image: out.image });
    } catch (e) {
      upd(r.id, { state: "failed", error: e instanceof Error ? e.message : String(e) });
    }
  }

  function make() {
    const aspects: Aspect[] = style === PROMO ? ["4:5", "9:16"] : ["4:5"];
    const fresh = aspects.map<Result>((aspect) => ({ id: newId(), style, label: styleLabel(style), color: shirt.name, aspect, state: "working" }));
    setResults((l) => [...fresh, ...l]);
    fresh.forEach((r) => run(r));
  }

  function story(from: Result) {
    const r: Result = { id: newId(), style: from.style, label: from.label, color: from.color, aspect: "9:16", state: "working" };
    setResults((l) => {
      const at = l.findIndex((x) => x.id === from.id);
      return [...l.slice(0, at + 1), r, ...l.slice(at + 1)];
    });
    run(r, { base: from.image });
  }

  async function check(r: Result) {
    upd(r.id, { check: { state: "working" } });
    try {
      const out = await post<{ pass: boolean; issues: string[] }>("/api/ads/check", { image: r.image, artUrl, title, kind, color: { name: shirt.name, hex: shirt.hex } });
      upd(r.id, { check: { state: "done", ...out } });
    } catch (e) {
      upd(r.id, { check: { state: "failed", error: e instanceof Error ? e.message : String(e) } });
    }
  }

  const working = results.filter((r) => r.state === "working").length;
  const ai = style !== PROMO;

  return (
    <div className={s.box}>
      <div className={s.controls}>
        <label className={s.field}>
          <span className="lbl">Style</span>
          <select value={style} onChange={(e) => setStyle(e.target.value)}>
            {info?.ready && info.scenes.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            <option value={PROMO}>Promo layout (exact art, free)</option>
          </select>
        </label>
        {colors.length > 1 && (
          <label className={s.field}>
            <span className="lbl">{kind === "hoodie" ? "Hoodie" : "Shirt"}</span>
            <select value={shirt.name} onChange={(e) => setColor(e.target.value)}>
              {colors.map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
            </select>
          </label>
        )}
        {ai ? (
          <>
            <label className={s.field}>
              <span className="lbl">Model</span>
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                {info?.models.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            </label>
            <label className={`${s.field} ${s.grow}`}>
              <span className="lbl">Notes (optional)</span>
              <input value={notes} placeholder="e.g. a few fallen leaves near the hem" onChange={(e) => setNotes(e.target.value)} />
            </label>
          </>
        ) : (
          <label className={`${s.field} ${s.grow}`}>
            <span className="lbl">Offer line (optional)</span>
            <input value={offer} maxLength={32} placeholder="e.g. NEW DROP" onChange={(e) => setOffer(e.target.value)} />
          </label>
        )}
        <button className="btn primary" onClick={make} disabled={!info}>
          {ai ? "Make 4:5 photo" : "Make 4:5 + 9:16"}
        </button>
      </div>
      <p className="note">
        {info && !info.ready
          ? "Photos need GEMINI_API_KEY in Vercel for this deployment. The promo layout works without it."
          : ai
            ? `Each photo or 9:16 remake is one paid Gemini image. ${working ? `${working} working…` : ""}`
            : "The art is placed as-is, no AI."}
      </p>

      {results.length > 0 && (
        <div className={s.grid}>
          {results.map((r) => (
            <figure key={r.id} className={`${s.card} ${r.aspect === "9:16" ? s.tall : ""}`}>
              <div className={s.img}>
                {r.state === "done" && shown[r.id] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- generated image
                  <img src={shown[r.id]} alt={`${title} ad, ${r.label}, ${r.aspect}`} />
                ) : (
                  <span>{r.state === "failed" ? "Failed" : "Making…"}</span>
                )}
              </div>
              <figcaption>
                <span className="np-sub">
                  {r.label} · {r.aspect}
                  {colors.length > 1 ? ` · ${r.color}` : ""}
                </span>
                {r.error && <span className={s.err}>{r.error}</span>}
                {r.state === "done" && (
                  <span className={s.acts}>
                    <a className="np-link" href={shown[r.id]} download={`${slug(title)}-${r.style}-${r.aspect.replace(":", "x")}.jpg`}>
                      Download
                    </a>
                    {r.style !== PROMO && r.aspect === "4:5" && (
                      <button className="np-link" onClick={() => story(r)}>
                        9:16 version
                      </button>
                    )}
                    {r.style !== PROMO && (
                      <button className="np-link" onClick={() => check(r)} disabled={r.check?.state === "working"}>
                        {r.check?.state === "working" ? "Checking…" : "Check art"}
                      </button>
                    )}
                  </span>
                )}
                {r.check?.state === "done" && (
                  <span className={r.check.pass ? s.ok : s.err}>{r.check.pass ? "Art matches" : r.check.issues?.join(" · ") || "Doesn't match"}</span>
                )}
                {r.check?.state === "failed" && <span className={s.err}>{r.check.error}</span>}
                <button className="np-link" onClick={() => setResults((l) => l.filter((x) => x.id !== r.id))}>
                  Remove
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
    </div>
  );
}
