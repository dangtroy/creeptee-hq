"use client";

import { useEffect, useMemo, useState } from "react";

type Product = { id: string; title: string; status: string; image: string | null };
type Options = {
  ready: boolean;
  checker: boolean;
  products: Product[];
  productsError: string | null;
  scenes: { id: string; label: string; look: string }[];
  aspects: string[];
  models: { id: string; label: string }[];
};
type Upload = { name: string; data: string; preview: string };
type DesignRef = { title: string; colors?: string };
type Shot = {
  key: string;
  image?: string; // base64 JPEG
  aspect: string;
  label: string; // what made it: scene, change, or size
  status: "working" | "done" | "failed";
  error?: string;
  check?: { pass: boolean; issues: string[] } | { error: string } | "checking";
  parent?: string;
  body?: Record<string, unknown>; // the request that made it, for Try again
};

async function post<T>(url: string, body: unknown = {}): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/** Shrinks a picked file in the browser so uploads stay well under the request limit. */
function shrink(file: File, max = 1600): Promise<Upload> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#111";
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL("image/jpeg", 0.9);
      URL.revokeObjectURL(url);
      resolve({ name: file.name, data: dataUrl.split(",")[1], preview: dataUrl });
    };
    img.onerror = () => reject(new Error(`Couldn't read ${file.name}`));
    img.src = url;
  });
}

const uid = () => Math.random().toString(36).slice(2, 9);
const src = (b64: string) => `data:image/jpeg;base64,${b64}`;

export default function CreateAdForm() {
  const [opts, setOpts] = useState<Options | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [uploads, setUploads] = useState<Upload[]>([]);
  const [search, setSearch] = useState("");
  const [sceneId, setSceneId] = useState("grass");
  const [notes, setNotes] = useState("");
  const [aspect, setAspect] = useState("4:5");
  const [model, setModel] = useState("fast");
  const [designs, setDesigns] = useState<DesignRef[]>([]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [changeFor, setChangeFor] = useState<string | null>(null);
  const [change, setChange] = useState("");
  const [formErr, setFormErr] = useState<string | null>(null);

  useEffect(() => {
    post<Options>("/api/create-ad/options").then(setOpts).catch((e) => setLoadErr(e.message));
  }, []);

  const chosenCount = picked.length + uploads.length;
  const products = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (opts?.products || []).filter((p) => !q || p.title.toLowerCase().includes(q));
  }, [opts, search]);
  const working = shots.some((s) => s.status === "working");
  const selection = () => ({ products: picked, uploads: uploads.map(({ name, data }) => ({ name, data })), designs, model });

  function patch(key: string, p: Partial<Shot>) {
    setShots((all) => all.map((s) => (s.key === key ? { ...s, ...p } : s)));
  }

  async function run(body: Record<string, unknown>, shot: Shot, retry = false) {
    if (retry) patch(shot.key, { status: "working", error: undefined });
    else setShots((all) => [{ ...shot, body }, ...all]);
    try {
      const r = await post<{ image: string; designs: DesignRef[] }>("/api/create-ad/generate", { ...selection(), ...body });
      if (r.designs?.some((d) => d.colors)) setDesigns(r.designs);
      patch(shot.key, { status: "done", image: r.image });
    } catch (e) {
      patch(shot.key, { status: "failed", error: e instanceof Error ? e.message : String(e) });
    }
  }

  function generate() {
    setFormErr(null);
    if (!chosenCount) return setFormErr("Pick a product or upload a design first.");
    const scene = opts?.scenes.find((s) => s.id === sceneId)?.label || "Custom";
    for (let i = 0; i < 2; i++) run({ mode: "new", sceneId, notes, aspect }, { key: uid(), aspect, label: `${scene}${notes.trim() ? " + notes" : ""}`, status: "working" });
  }

  function refine(base: Shot) {
    if (!change.trim() || !base.image) return;
    run({ mode: "refine", base: base.image, instruction: change, aspect: base.aspect }, { key: uid(), aspect: base.aspect, label: `Changed: ${change.trim()}`, status: "working", parent: base.key });
    setChange("");
    setChangeFor(null);
  }

  function allSizes(base: Shot) {
    if (!base.image || !opts) return;
    for (const a of opts.aspects.filter((x) => x !== base.aspect)) {
      run({ mode: "resize", base: base.image, aspect: a }, { key: uid(), aspect: a, label: "Same photo, new size", status: "working", parent: base.key });
    }
  }

  async function check(s: Shot) {
    if (!s.image) return;
    patch(s.key, { check: "checking" });
    try {
      const r = await post<{ pass: boolean; issues: string[] }>("/api/create-ad/check", { image: s.image, products: picked, uploads: uploads.map(({ name, data }) => ({ name, data })) });
      patch(s.key, { check: r });
    } catch (e) {
      patch(s.key, { check: { error: e instanceof Error ? e.message : String(e) } });
    }
  }

  async function addFiles(files: FileList | null) {
    if (!files) return;
    const room = 2 - chosenCount;
    const list = [...files].filter((f) => /^image\//.test(f.type)).slice(0, Math.max(0, room));
    try {
      const done = await Promise.all(list.map((f) => shrink(f)));
      setUploads((u) => [...u, ...done]);
      setDesigns([]);
    } catch (e) {
      setFormErr(e instanceof Error ? e.message : String(e));
    }
  }

  function toggle(id: string) {
    setDesigns([]);
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : chosenCount >= 2 ? p : [...p, id]));
  }

  if (loadErr) return <p className="err">{loadErr}</p>;
  if (!opts) return <p className="note">Loading products…</p>;

  return (
    <>
      {!opts.ready && (
        <section className="panel">
          <p className="err">Google isn&apos;t connected yet. Add <code>GEMINI_API_KEY</code> in Vercel (Production + Preview), then redeploy.</p>
        </section>
      )}

      <section className="panel np-fields">
        <div className="ph">
          <h2>1. Shirts</h2>
          <span className="meta">{chosenCount}/2 picked</span>
        </div>
        <div className="ca-chosen">
          {picked.map((id) => {
            const p = opts.products.find((x) => x.id === id);
            return (
              <button key={id} className="ca-chip" onClick={() => toggle(id)} title="Remove">
                {p?.title || id} ✕
              </button>
            );
          })}
          {uploads.map((u, i) => (
            <button key={u.name + i} className="ca-chip" onClick={() => { setUploads(uploads.filter((_, j) => j !== i)); setDesigns([]); }} title="Remove">
              {u.name} ✕
            </button>
          ))}
          {!chosenCount && <span className="note">Pick one or two products, or upload your own design or mockup.</span>}
        </div>
        <input className="ca-search" placeholder="Search products" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search products" />
        {opts.productsError && <p className="err">{opts.productsError}</p>}
        <div className="ca-products">
          {products.map((p) => (
            <button key={p.id} className={`ca-product${picked.includes(p.id) ? " on" : ""}`} onClick={() => toggle(p.id)} disabled={!picked.includes(p.id) && chosenCount >= 2}>
              {/* eslint-disable-next-line @next/next/no-img-element -- Shopify CDN thumbnail */}
              {p.image ? <img src={`${p.image}${p.image.includes("?") ? "&" : "?"}width=240`} alt="" /> : <span className="ca-noimg" />}
              <span>{p.title}</span>
            </button>
          ))}
        </div>
        <label className="ca-upload">
          <input type="file" accept="image/png,image/jpeg,image/webp" multiple onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }} disabled={chosenCount >= 2} />
          <span>Upload a design or mockup instead (PNG or JPG)</span>
        </label>
      </section>

      <section className="panel np-fields">
        <div className="ph">
          <h2>2. Scene</h2>
        </div>
        <div className="ca-pills">
          {opts.scenes.map((s) => (
            <button key={s.id} className={`ca-pill${sceneId === s.id ? " on" : ""}`} onClick={() => setSceneId(s.id)}>
              {s.label}
            </button>
          ))}
        </div>
        <label className="lbl" htmlFor="ca-notes">
          Anything else (optional)
        </label>
        <textarea id="ca-notes" rows={2} placeholder="e.g. a half-drunk iced coffee at the top corner, late afternoon shadows" value={notes} onChange={(e) => setNotes(e.target.value)} />
        <div className="ca-row">
          <div className="np-fields">
            <span className="lbl">Size</span>
            <div className="ca-pills">
              {opts.aspects.map((a) => (
                <button key={a} className={`ca-pill${aspect === a ? " on" : ""}`} onClick={() => setAspect(a)}>
                  {a}
                </button>
              ))}
            </div>
          </div>
          <div className="np-fields">
            <label className="lbl" htmlFor="ca-model">
              Model
            </label>
            <select id="ca-model" value={model} onChange={(e) => setModel(e.target.value)}>
              {opts.models.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {formErr && <p className="err">{formErr}</p>}
        <div>
          <button className="btn primary" onClick={generate} disabled={!opts.ready || !chosenCount}>
            Make 2 options
          </button>
        </div>
        <p className="note">Each photo takes 20–60 seconds and is billed by Google to the key in Vercel. Graphics are copied from the product mockup and print file, but always check them before posting.</p>
      </section>

      {shots.length > 0 && (
        <section className="panel">
          <div className="ph">
            <h2>Photos</h2>
            <span className="meta">{working ? "Working…" : `${shots.filter((s) => s.status === "done").length} ready`}</span>
          </div>
          <div className="ca-shots">
            {shots.map((s) => (
              <figure key={s.key} className="ca-shot">
                <div className="ca-img" style={{ aspectRatio: s.aspect.replace(":", " / ") }}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- generated photo */}
                  {s.image ? <img src={src(s.image)} alt={s.label} /> : <span className={s.status === "failed" ? "err" : "note"}>{s.status === "failed" ? s.error : "Making it…"}</span>}
                </div>
                <figcaption>
                  <span className="lbl">
                    {s.aspect} · {s.label}
                  </span>
                  {s.status === "failed" && s.body && (
                    <div className="ca-actions">
                      <button className="btn" onClick={() => run(s.body!, s, true)}>
                        Try again
                      </button>
                    </div>
                  )}
                  {s.check === "checking" && <span className="note">Checking the art…</span>}
                  {s.check && s.check !== "checking" && "error" in s.check && <span className="err">{s.check.error}</span>}
                  {s.check && s.check !== "checking" && "pass" in s.check && (
                    <span className={s.check.pass ? "ca-ok" : "err"}>
                      {s.check.pass ? "Art and labels match." : "Off: "}
                      {!s.check.pass && s.check.issues.join(" · ")}
                    </span>
                  )}
                  {s.status === "done" && s.image && (
                    <div className="ca-actions">
                      <a className="btn" href={src(s.image)} download={`creeptee-${s.aspect.replace(":", "x")}-${s.key}.jpg`}>
                        Download
                      </a>
                      {opts.checker && (
                        <button className="btn" onClick={() => check(s)} disabled={s.check === "checking"}>
                          Check art
                        </button>
                      )}
                      <button className="btn" onClick={() => setChangeFor(changeFor === s.key ? null : s.key)}>
                        Change something
                      </button>
                      <button className="btn" onClick={() => allSizes(s)}>
                        All sizes
                      </button>
                    </div>
                  )}
                  {changeFor === s.key && (
                    <div className="ca-change">
                      <input autoFocus placeholder="e.g. move the right shirt down a bit, fix the label" value={change} onChange={(e) => setChange(e.target.value)} onKeyDown={(e) => e.key === "Enter" && refine(s)} aria-label="What to change" />
                      <button className="btn primary" onClick={() => refine(s)} disabled={!change.trim()}>
                        Apply
                      </button>
                    </div>
                  )}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>
      )}
    </>
  );
}
