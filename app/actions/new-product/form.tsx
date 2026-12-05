"use client";

import { useEffect, useRef, useState } from "react";

type Copy = { description: string; seoTitle: string; seoDescription: string; tags: string[]; alt: string };
type Prepared = {
  title: string;
  handle: string;
  design: string;
  skuExample: string;
  artUrl: string;
  artSize: { width: number; height: number };
  mockupResourceUrl: string;
  mockupPreview: string;
  copy: Copy;
  aiCopy: boolean;
  copywriter: boolean;
  clashes: { id: string; title: string }[];
  warnings: string[];
};
type Created = {
  design: string;
  printify: { id: string; url: string; template: string };
  shopify: { id: string; handle: string; admin: string };
  collections: string[];
  warnings: string[];
};

type Status = "queued" | "uploading" | "building" | "ready" | "creating" | "done" | "failed";
type Item = {
  key: string;
  file: File;
  title: string;
  status: Status;
  prep?: Prepared;
  copy?: Copy;
  tags: string;
  allowDup: boolean;
  skip: boolean;
  created?: Created;
  error?: string;
  partial?: { id: string; url: string };
  invalid?: boolean;
};

const MAX_BYTES = 20 * 1024 * 1024;
const PREPARE_AT_ONCE = 2;

/** "I_Have_Cosmic_Feelings_Final_Colors (1).png" → "I Have Cosmic Feelings" */
function titleFromFile(name: string): string {
  const base = name
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/[_\-.]+/g, " ")
    .replace(/\(\d+\)/g, " ")
    .replace(/\b(?=[0-9a-f]*\d)[0-9a-f]{6,}\b/gi, " ")
    .replace(/\b(final\s+colou?rs?|final\s+cores?|final|print\s*file|master|transparent|png|v\d+|copy|\d{3,5}\s*x\s*\d{3,5})\b/gi, " ")
    .replace(/\btee\b\s*$/i, " ")
    .replace(/\s+/g, " ")
    .trim();
  return base
    .split(" ")
    .map((w) => (w.length > 1 && w === w.toUpperCase() && /[A-Z]/.test(w) ? w.charAt(0) + w.slice(1).toLowerCase() : w))
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

async function post<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({ error: `Request failed (${res.status})` }));
  if (!res.ok) throw Object.assign(new Error(data.error || `Request failed (${res.status})`), { data });
  return data;
}

const LABEL: Record<Status, string> = {
  queued: "Waiting",
  uploading: "Uploading",
  building: "Building mockup",
  ready: "Ready",
  creating: "Creating",
  done: "Created",
  failed: "Failed",
};

export default function NewProductForm() {
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState(false);
  const [running, setRunning] = useState(false);
  const [copywriter, setCopywriter] = useState<boolean | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemsRef = useRef<Item[]>([]);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const patch = (key: string, p: Partial<Item>) =>
    setItems((list) => {
      const next = list.map((i) => (i.key === key ? { ...i, ...p } : i));
      itemsRef.current = next;
      return next;
    });

  async function prepareOne(item: Item) {
    try {
      patch(item.key, { status: "uploading", error: undefined });
      const target = await post<{ url: string; resourceUrl: string; parameters: { name: string; value: string }[] }>("/api/new-product/stage", {
        filename: item.file.name,
        mimeType: item.file.type,
        size: item.file.size,
      });
      const form = new FormData();
      target.parameters.forEach((p) => form.append(p.name, p.value));
      form.append("file", item.file);
      const up = await fetch(target.url, { method: "POST", body: form });
      if (!up.ok) throw new Error(`Upload failed (${up.status})`);

      patch(item.key, { status: "building" });
      const title = itemsRef.current.find((i) => i.key === item.key)?.title || item.title;
      const p = await post<Prepared>("/api/new-product/prepare", { resourceUrl: target.resourceUrl, title });
      setCopywriter(p.copywriter);
      patch(item.key, { status: "ready", prep: p, title: p.title.replace(/\s+Tee$/i, ""), copy: p.copy, tags: p.copy.tags.join(", ") });
    } catch (e) {
      patch(item.key, { status: "failed", error: e instanceof Error ? e.message : String(e) });
    }
  }

  async function prepareAll(list: Item[]) {
    const queue = [...list];
    const worker = async () => {
      for (let next = queue.shift(); next; next = queue.shift()) await prepareOne(next);
    };
    await Promise.all(Array.from({ length: Math.min(PREPARE_AT_ONCE, queue.length) }, worker));
  }

  function addFiles(files: FileList | File[]) {
    const fresh: Item[] = [];
    const bad: Item[] = [];
    for (const file of Array.from(files)) {
      const base: Item = { key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`, file, title: titleFromFile(file.name), status: "queued", tags: "", allowDup: false, skip: false };
      if (!/^image\/(png|jpeg|webp)$/.test(file.type)) bad.push({ ...base, status: "failed", invalid: true, error: "Not a PNG, JPG or WebP." });
      else if (file.size > MAX_BYTES) bad.push({ ...base, status: "failed", invalid: true, error: "Over 20 MB, Shopify's limit. Export the PNG a little smaller." });
      else fresh.push(base);
    }
    setItems((list) => {
      const next = [...list, ...fresh, ...bad];
      itemsRef.current = next;
      return next;
    });
    if (fresh.length) prepareAll(fresh);
  }

  async function createAll() {
    setRunning(true);
    const todo = itemsRef.current.filter((i) => i.status === "ready" && !i.skip && (!i.prep?.clashes.length || i.allowDup));
    for (const item of todo) {
      const cur = itemsRef.current.find((i) => i.key === item.key)!;
      if (!cur.prep || !cur.copy) continue;
      patch(cur.key, { status: "creating", error: undefined, partial: undefined });
      try {
        const r = await post<Created>("/api/new-product/create", {
          title: cur.title,
          artUrl: cur.prep.artUrl,
          mockupResourceUrl: cur.prep.mockupResourceUrl,
          ...cur.copy,
          tags: cur.tags.split(",").map((t) => t.trim()).filter(Boolean),
          allowDuplicate: cur.allowDup,
        });
        patch(cur.key, { status: "done", created: r });
      } catch (e) {
        const pf = (e as { data?: { printify?: { id: string; url: string } } }).data?.printify;
        // A product that already exists stays "ready" so it can be renamed or ticked "Create anyway" and retried.
        const dup = /Already in Shopify/.test(e instanceof Error ? e.message : "");
        patch(cur.key, { status: dup ? "ready" : "failed", error: e instanceof Error ? e.message : String(e), partial: pf });
      }
    }
    setRunning(false);
  }

  const counts = items.reduce<Record<string, number>>((c, i) => ((c[i.status] = (c[i.status] || 0) + 1), c), {});
  const readyCount = items.filter((i) => i.status === "ready" && !i.skip && (!i.prep?.clashes.length || i.allowDup)).length;
  const busy = items.some((i) => i.status === "uploading" || i.status === "building" || i.status === "queued");

  return (
    <>
      <div
        className={`panel np-drop${drag ? " on" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          addFiles(e.dataTransfer.files);
        }}
        onClick={() => inputRef.current?.click()}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && inputRef.current?.click()}
      >
        <b>Drop print files here</b>
        <span>The 5000px &ldquo;Final&rdquo; PNGs, transparent background, up to 20 MB each. Titles come from the file names; you can edit them before anything is created.</span>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files) addFiles(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {items.length > 0 && (
        <section className="panel">
          <div className="ph">
            <h2>
              {items.length} design{items.length === 1 ? "" : "s"}
            </h2>
            <span className="meta">
              {Object.entries(counts)
                .map(([s, n]) => `${n} ${LABEL[s as Status].toLowerCase()}`)
                .join(" · ")}
            </span>
          </div>
          {copywriter === false && <p className="note">Descriptions and tags start blank (no copywriter key). Fill them in now, or later in Shopify.</p>}

          <div className="np-batch">
            {items.map((it) => {
              const clash = it.prep?.clashes.length ? it.prep.clashes.map((c) => c.title).join(", ") : null;
              const editable = it.status === "ready" || it.status === "failed";
              return (
                <article key={it.key} className={`np-card ${it.status}${it.skip ? " skipped" : ""}`}>
                  <div className="np-thumb">
                    {it.prep ? (
                      // eslint-disable-next-line @next/next/no-img-element -- generated preview
                      <img src={it.prep.mockupPreview} alt={it.copy?.alt || it.title} />
                    ) : (
                      <span>{LABEL[it.status]}…</span>
                    )}
                  </div>
                  <div className="np-body">
                    <input aria-label="Title" value={it.title} disabled={!editable || running} onChange={(e) => patch(it.key, { title: e.target.value })} />
                    <span className="np-sub">
                      {it.title.trim()} Tee · {it.file.name}
                    </span>
                    <span className={`pill ${it.status === "done" ? "ok" : it.status === "failed" ? "bad" : ""}`}>{it.skip ? "Skipped" : LABEL[it.status]}</span>

                    {clash && it.status === "ready" && (
                      <label className="np-check err">
                        <input type="checkbox" checked={it.allowDup} onChange={(e) => patch(it.key, { allowDup: e.target.checked })} /> Already in Shopify ({clash}). Create anyway
                      </label>
                    )}
                    {it.prep?.warnings.map((w) => (
                      <p key={w} className="off">
                        {w}
                      </p>
                    ))}
                    {it.error && <p className="err">{it.error}</p>}
                    {it.partial && (
                      <p className="err">
                        The Printify product was made before the error.{" "}
                        <a href={it.partial.url} target="_blank" rel="noreferrer">
                          Open it
                        </a>{" "}
                        and delete it before retrying.
                      </p>
                    )}

                    {it.created && (
                      <div className="controls">
                        <a className="btn" href={it.created.shopify.admin} target="_blank" rel="noreferrer">
                          Shopify draft
                        </a>
                        <a className="btn" href={it.created.printify.url} target="_blank" rel="noreferrer">
                          Printify
                        </a>
                      </div>
                    )}
                    {it.created?.warnings.map((w) => (
                      <p key={w} className="err">
                        {w}
                      </p>
                    ))}

                    {it.status === "ready" && it.copy && (
                      <>
                        <button className="np-link" onClick={() => setOpen(open === it.key ? null : it.key)} disabled={running}>
                          {open === it.key ? "Hide copy" : it.copy.description ? "Edit copy" : "Add copy"}
                        </button>
                        {open === it.key && (
                          <div className="np-fields">
                            <label className="lbl">Description</label>
                            <textarea rows={3} value={it.copy.description} onChange={(e) => patch(it.key, { copy: { ...it.copy!, description: e.target.value } })} />
                            <label className="lbl">Tags, comma separated</label>
                            <input value={it.tags} onChange={(e) => patch(it.key, { tags: e.target.value })} />
                            <label className="lbl">SEO description</label>
                            <textarea rows={2} value={it.copy.seoDescription} onChange={(e) => patch(it.key, { copy: { ...it.copy!, seoDescription: e.target.value } })} />
                          </div>
                        )}
                        <label className="np-check">
                          <input type="checkbox" checked={it.skip} onChange={(e) => patch(it.key, { skip: e.target.checked })} disabled={running} /> Skip this one
                        </label>
                      </>
                    )}
                    {it.status === "failed" && !it.invalid && !running && (
                      <button
                        className="np-link"
                        onClick={() => (it.prep ? patch(it.key, { status: "ready", error: undefined, partial: undefined }) : prepareOne(it))}
                      >
                        {it.prep ? "Retry" : "Try again"}
                      </button>
                    )}
                    {it.invalid && (
                      <button className="np-link" onClick={() => setItems((l) => l.filter((i) => i.key !== it.key))}>
                        Remove
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>

          <div className="controls np-actions">
            <button className="btn primary" onClick={createAll} disabled={running || busy || !readyCount}>
              {running ? "Creating…" : busy ? "Building mockups…" : `Create ${readyCount} product${readyCount === 1 ? "" : "s"}`}
            </button>
            <button className="btn" onClick={() => setItems((l) => l.filter((i) => i.status !== "done"))} disabled={running || !counts.done}>
              Clear created
            </button>
            <span className="note">Each one becomes a Printify product (saved, not published) and a Shopify draft at $29, SM–4XL.</span>
          </div>
        </section>
      )}
    </>
  );
}
