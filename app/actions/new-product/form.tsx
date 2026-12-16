"use client";

import { useEffect, useRef, useState } from "react";
import { BACKGROUNDS, type TeeColor } from "@/lib/colors";
import { KINDS, SPECS, type Kind } from "@/lib/kinds";
import AdMaker from "./ads";

type Mockup = { color: TeeColor; preview: string };
type Palette = { colors: TeeColor[]; defaultColor: string; live: boolean; error?: string };
type Look = { colors: string[]; background: string };
const lookKey = (l: Look) => `${l.colors.map((c) => c.toLowerCase()).join(",")}|${l.background}`;
const DEFAULTS_KEY = "np-look";
const KIND_KEY = "np-kind";
const DRIVE_KEY = "np-drive";
/** The colors most designs use go first, so the collapsed picker shows them. */
const FIRST = ["black", "white", "navy", "red"];
const SHOWN = 4;

type Copy = { description: string; seoTitle: string; seoDescription: string; tags: string[]; alt: string };
type Prepared = {
  title: string;
  kind: Kind;
  price: string;
  handle: string;
  design: string;
  skuExample: string;
  artUrl: string;
  artSize: { width: number; height: number };
  background: string;
  mockups: Mockup[];
  copy: Copy;
  aiCopy: boolean;
  copywriter: boolean;
  clashes: { id: string; title: string }[];
  collectionRules: { title: string; tags: string[]; all: boolean }[];
  warnings: string[];
};
type Created = {
  design: string;
  printify: { id: string; url: string; template: string };
  shopify: { id: string; handle: string; admin: string };
  colors: string[];
  collections: string[];
  warnings: string[];
};

type Status = "queued" | "uploading" | "building" | "ready" | "creating" | "done" | "failed";
type DriveFinal = { id: string; name: string; folder: string; size: number; modified: string; captionId: string | null; url: string; key: string; made: "file" | "name" | null; match?: string | null };

/** Which tag-driven collections the current tags land in (T-Shirts and New Arrivals always apply). */
function landsIn(tagText: string, rules: Prepared["collectionRules"], kind: Kind): string[] {
  const have = new Set(tagText.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean));
  const hit = rules.filter((r) => (r.all ? r.tags.every((t) => have.has(t.toLowerCase())) : r.tags.some((t) => have.has(t.toLowerCase())))).map((r) => r.title);
  return kind === "tee" ? ["New Arrivals", "T-Shirts", ...hit.filter((t) => t !== "T-Shirts")] : ["New Arrivals", "Hoodies", ...hit.filter((t) => t !== "T-Shirts")];
}
type Item = {
  key: string;
  file?: File;
  drive?: DriveFinal;
  source: string;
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
  kind: Kind;
  /** Shirt colors and background picked in review. `built` holds previews made on `builtBg` (may include colors since unpicked). */
  look: Look;
  built?: Mockup[];
  builtBg?: string;
  view?: string;
  rebuilding?: boolean;
  showColors?: boolean;
  /** "Generate ads" panel open. */
  ads?: boolean;
};

const MAX_BYTES = 20 * 1024 * 1024;
const PREPARE_AT_ONCE = 4;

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
  building: "Building preview",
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
  const [palettes, setPalettes] = useState<Record<Kind, Palette | null>>({ tee: null, hoodie: null });
  const [kind, setKindState] = useState<Kind>("tee");
  const kindRef = useRef<Kind>("tee");
  const setKind = (k: Kind) => {
    kindRef.current = k;
    setKindState(k);
    try {
      localStorage.setItem(KIND_KEY, k);
    } catch {}
  };
  const [look, setLookState] = useState<Look>({ colors: ["Black"], background: "art" });
  const lookRef = useRef(look);
  const setLook = (l: Look) => {
    lookRef.current = l;
    setLookState(l);
    try {
      localStorage.setItem(DEFAULTS_KEY, JSON.stringify(l));
    } catch {}
  };
  useEffect(() => {
    // Last-used colors and background come back with the color list, so the picker never flickers.
    const restore = () => {
      try {
        const saved = JSON.parse(localStorage.getItem(DEFAULTS_KEY) || "null");
        const k = localStorage.getItem(KIND_KEY);
        if (k === "tee" || k === "hoodie") {
          kindRef.current = k;
          setKindState(k);
        }
        if (saved?.colors?.length && saved.background) {
          lookRef.current = saved;
          setLookState(saved);
        }
      } catch {}
    };
    Promise.all(
      KINDS.map((k) =>
        fetch(`/api/new-product/colors?kind=${k}`)
          .then((r) => r.json())
          .then((p: Palette) => setPalettes((all) => ({ ...all, [k]: p })))
          .catch(() => setPalettes((all) => ({ ...all, [k]: { colors: [], defaultColor: "Black", live: false, error: "Couldn't load colors" } }))),
      ),
    ).finally(restore);
  }, []);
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
      patch(item.key, { status: item.drive || item.prep ? "building" : "uploading", error: undefined });
      let resourceUrl = "";
      if (!item.drive && !item.prep) {
        const file = item.file!;
        const target = await post<{ url: string; resourceUrl: string; parameters: { name: string; value: string }[] }>("/api/new-product/stage", {
          filename: file.name,
          mimeType: file.type,
          size: file.size,
        });
        const form = new FormData();
        target.parameters.forEach((p) => form.append(p.name, p.value));
        form.append("file", file);
        const up = await fetch(target.url, { method: "POST", body: form });
        if (!up.ok) throw new Error(`Upload failed (${up.status})`);
        resourceUrl = target.resourceUrl;
      }

      patch(item.key, { status: "building" });
      const title = itemsRef.current.find((i) => i.key === item.key)?.title || item.title;
      const cur = itemsRef.current.find((i) => i.key === item.key) || item;
      const p = await post<Prepared>("/api/new-product/prepare", {
        ...(cur.prep ? { artUrl: cur.prep.artUrl } : item.drive ? { driveFileId: item.drive.id, captionId: item.drive.captionId } : { resourceUrl }),
        title,
        colors: cur.look.colors,
        background: cur.look.background,
        kind: cur.kind,
      });
      setCopywriter(p.copywriter);
      const now = itemsRef.current.find((i) => i.key === item.key);
      patch(item.key, {
        status: "ready",
        prep: p,
        title: p.title.replace(/\s+(Tee|Hoodie)$/i, ""),
        copy: p.copy,
        tags: p.copy.tags.join(", "),
        built: p.mockups,
        builtBg: p.background,
        view: p.mockups[0]?.color.name,
      });
      // Picks changed while it was building: preview the difference.
      if (now && now.kind !== p.kind) setTimeout(() => prepareOne(itemsRef.current.find((i) => i.key === item.key) || now), 0);
      else if (now && lookKey(now.look) !== lookKey({ colors: p.mockups.map((m) => m.color.name), background: p.background })) setTimeout(() => refresh(item.key), 0);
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

  // Previews refresh on their own a moment after the colors or background change. Only colors without a
  // preview on the current background are built, so adding one color costs one small image.
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  const seq = useRef(new Map<string, number>());
  function setItemLook(key: string, l: Look) {
    patch(key, { look: l });
    clearTimeout(timers.current.get(key));
    timers.current.set(key, setTimeout(() => refresh(key), 350));
  }

  async function refresh(key: string) {
    const it = itemsRef.current.find((i) => i.key === key);
    if (!it?.prep) return;
    const sameBg = it.builtBg === it.look.background;
    const have = new Set(sameBg ? (it.built || []).map((m) => m.color.name.toLowerCase()) : []);
    const need = it.look.colors.filter((c) => !have.has(c.toLowerCase()));
    if (!need.length) return;
    const n = (seq.current.get(key) || 0) + 1;
    seq.current.set(key, n);
    patch(key, { rebuilding: true, error: undefined });
    try {
      const r = await post<{ background: string; mockups: Mockup[] }>("/api/new-product/mockups", { artUrl: it.prep.artUrl, colors: need, background: it.look.background, kind: it.kind });
      if (seq.current.get(key) !== n) return;
      const cur = itemsRef.current.find((i) => i.key === key);
      const keep = cur && cur.builtBg === r.background ? cur.built || [] : [];
      const built = [...keep.filter((m) => !r.mockups.some((x) => x.color.name === m.color.name)), ...r.mockups];
      patch(key, { rebuilding: false, built, builtBg: r.background });
      if (cur && lookKey(cur.look) !== lookKey(it.look)) refresh(key);
    } catch (e) {
      if (seq.current.get(key) === n) patch(key, { rebuilding: false, error: e instanceof Error ? e.message : String(e) });
    }
  }

  function switchKind(key: string, k: Kind) {
    const it = itemsRef.current.find((i) => i.key === key);
    if (!it || it.kind === k) return;
    const pal = palettes[k];
    const have = new Set((pal?.colors || []).map((c) => c.name.toLowerCase()));
    const colors = pal ? it.look.colors.filter((c) => have.has(c.toLowerCase())) : it.look.colors;
    const next = { ...it, kind: k, look: { ...it.look, colors: colors.length ? colors : [pal?.defaultColor || "Black"] }, built: undefined, builtBg: undefined, view: undefined };
    patch(key, next);
    if (it.prep && it.status !== "building") prepareOne(next);
  }

  function applyLookToAll() {
    const l = lookRef.current;
    const keys = itemsRef.current.filter((i) => i.status === "ready" || i.status === "failed").map((i) => i.key);
    setItems((list) => {
      const next = list.map((i) => (keys.includes(i.key) ? { ...i, look: { ...l } } : i));
      itemsRef.current = next;
      return next;
    });
    setTimeout(() => keys.forEach((k) => refresh(k)), 0);
  }

  function addFiles(files: FileList | File[]) {
    const fresh: Item[] = [];
    const bad: Item[] = [];
    for (const file of Array.from(files)) {
      const base: Item = { key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2, 7)}`, file, source: file.name, title: titleFromFile(file.name), status: "queued", tags: "", allowDup: false, skip: false, look: { ...lookRef.current }, kind: kindRef.current };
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

  function addDrive(files: DriveFinal[]) {
    const fresh: Item[] = files.map((d) => ({
      key: `drive-${d.id}-${Math.random().toString(36).slice(2, 7)}`,
      drive: d,
      source: `Drive · ${d.folder || "_Creeptee"}`,
      title: titleFromFile(d.name),
      status: "queued",
      tags: "",
      allowDup: false,
      skip: false,
      look: { ...lookRef.current },
      kind: kindRef.current,
    }));
    setItems((list) => {
      const next = [...list, ...fresh];
      itemsRef.current = next;
      return next;
    });
    prepareAll(fresh);
  }

  async function createAll() {
    setRunning(true);
    const todo = itemsRef.current.filter(canCreate);
    for (const item of todo) {
      const cur = itemsRef.current.find((i) => i.key === item.key)!;
      if (!cur.prep || !cur.copy) continue;
      patch(cur.key, { status: "creating", error: undefined, partial: undefined });
      try {
        const r = await post<Created>("/api/new-product/create", {
          title: cur.title,
          artUrl: cur.prep.artUrl,
          colors: cur.look.colors,
          background: cur.look.background,
          ...cur.copy,
          tags: cur.tags.split(",").map((t) => t.trim()).filter(Boolean),
          allowDuplicate: cur.allowDup,
          kind: cur.kind,
          driveFileId: cur.drive?.id,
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
  const readyCount = items.filter(canCreate).length;
  const busy = items.some((i) => i.status === "uploading" || i.status === "building" || i.status === "queued");
  const colorsOf = (names: string[], k: Kind) => names.map((n) => palettes[k]?.colors.find((c) => c.name === n) || { name: n, hex: "#8c8a86", code: "" });
  const palette = palettes[kind];

  return (
    <>
      <div className="np-top">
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
          <span>The 5000px &ldquo;Final&rdquo; PNGs, transparent, up to 20 MB each. Titles come from the file names.</span>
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

        <section className="panel np-look">
          <div className="ph">
            <h2>New designs</h2>
            <KindToggle value={kind} onChange={setKind} />
            <span className="meta">{palette?.live ? `${SPECS[kind].blankLabel} · from Printify` : palette ? "Printify not reachable · preview list" : "Loading colors…"}</span>
          </div>
          <LookPicker palette={palette} look={look} onChange={setLook} />
          <span className="note">
            Each design can change these.
            {items.some((i) => i.prep) && (
              <>
                {" "}
                <button className="np-link" onClick={applyLookToAll} disabled={running}>
                  Apply to every design
                </button>
              </>
            )}
          </span>
        </section>
      </div>

      <DrivePicker onAdd={addDrive} queued={new Set(items.filter((i) => i.drive && i.status !== "failed").map((i) => i.drive!.id))} />

      {items.length > 0 && (
        <section className="panel">
          <div className="ph np-head">
            <h2>
              {items.length} design{items.length === 1 ? "" : "s"}
            </h2>
            <span className="meta">
              {Object.entries(counts)
                .map(([s, n]) => `${n} ${LABEL[s as Status].toLowerCase()}`)
                .join(" · ")}
            </span>
            <div className="controls np-head-actions">
              <button className="btn" onClick={() => setItems((l) => l.filter((i) => i.status !== "done"))} disabled={running || !counts.done}>
                Clear created
              </button>
              <button className="btn primary" onClick={createAll} disabled={running || busy || !readyCount}>
                {running ? "Creating…" : busy ? "Building previews…" : `Create ${readyCount} product${readyCount === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
          <p className="note">
            Each one becomes a Printify product (saved, not published) and a Shopify draft. Full-size mockups are made when you create.
            {copywriter === false && " Descriptions and tags start blank (no copywriter key)."}
          </p>

          <div className="np-batch">
            {items.map((it) => {
              const clash = it.prep?.clashes.length ? it.prep.clashes.map((c) => c.title).join(", ") : null;
              const editable = it.status === "ready" || it.status === "failed";
              const ready = it.status === "ready" && Boolean(it.copy);
              // Previews for the picked colors on the picked background, in pick order.
              const current = it.builtBg === it.look.background ? it.look.colors.map((n) => it.built?.find((m) => m.color.name.toLowerCase() === n.toLowerCase())).filter((m): m is Mockup => Boolean(m)) : [];
              const shown = current.find((m) => m.color.name === it.view) || current[0] || it.built?.[0];
              const waiting = it.rebuilding || current.length < it.look.colors.length;
              return (
                <article key={it.key} className={`np-card ${it.status}${it.skip ? " skipped" : ""}`}>
                  <div className="np-thumbcol">
                    <div className={`np-thumb${it.prep && waiting ? " dim" : ""}`}>
                      {shown ? (
                        // eslint-disable-next-line @next/next/no-img-element -- generated preview
                        <img src={shown.preview} alt={`${it.copy?.alt || it.title} (${shown.color.name})`} />
                      ) : (
                        <span>{LABEL[it.status]}…</span>
                      )}
                    </div>
                    {current.length > 1 && (
                      <div className="np-dots" role="group" aria-label="Show mockup for color">
                        {current.map((m) => (
                          <button
                            key={m.color.name}
                            className={`np-sw sm${m.color.name === shown?.color.name ? " on" : ""}`}
                            style={{ background: m.color.hex }}
                            title={m.color.name}
                            aria-label={`Show ${m.color.name}`}
                            aria-pressed={m.color.name === shown?.color.name}
                            onClick={() => patch(it.key, { view: m.color.name })}
                          />
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="np-body">
                    <input aria-label="Title" value={it.title} disabled={!editable || running} onChange={(e) => patch(it.key, { title: e.target.value })} />
                    <div className="np-look-row">
                      <KindToggle value={it.kind} onChange={(k) => switchKind(it.key, k)} disabled={!editable || running || it.status === "building"} />
                      <span className="np-sub">
                        {it.kind === "tee" ? it.title.trim() : `${it.title.trim()} ${SPECS[it.kind].noun}`}
                        {it.prep ? ` · $${it.prep.price.replace(/\.00$/, "")}, ${SPECS[it.kind].sizes.replace(" to ", "–")}` : ""} · {it.source}
                      </span>
                    </div>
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
                    {it.prep && (it.status === "ready" || it.status === "done") && !running && (
                      <button className="np-link" onClick={() => patch(it.key, { ads: !it.ads })} aria-expanded={Boolean(it.ads)}>
                        {it.ads ? "Hide ads" : "Generate ads"}
                      </button>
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
                    {it.created && it.created.colors.length > 1 && <span className="np-sub">{it.created.colors.join(", ")}</span>}
                    {it.created?.warnings.map((w) => (
                      <p key={w} className="err">
                        {w}
                      </p>
                    ))}
                    {it.status === "failed" && !it.invalid && !running && (
                      <button className="np-link" onClick={() => (it.prep ? patch(it.key, { status: "ready", error: undefined, partial: undefined }) : prepareOne(it))}>
                        {it.prep ? "Retry" : "Try again"}
                      </button>
                    )}
                    {it.invalid && (
                      <button className="np-link" onClick={() => setItems((l) => l.filter((i) => i.key !== it.key))}>
                        Remove
                      </button>
                    )}
                  </div>

                  {ready && (
                    <>
                      <div className="np-col">
                        <span className="lbl">Colors &amp; background</span>
                        <button className="np-chips" onClick={() => patch(it.key, { showColors: !it.showColors })} disabled={running} aria-expanded={Boolean(it.showColors)}>
                          {colorsOf(it.look.colors, it.kind).map((c) => (
                            <i key={c.name} className="np-sw sm" style={{ background: c.hex }} title={c.name} />
                          ))}
                          <span>
                            {it.look.colors.length === 1 ? it.look.colors[0] : `${it.look.colors.length} colors`} · {bgLabel(it.look.background)}
                          </span>
                        </button>
                        <span className="np-sub">{it.rebuilding ? "Updating previews…" : it.showColors ? "Previews update as you pick" : "Click to change"}</span>
                      </div>

                      <div className="np-col">
                        <span className="lbl">Tags</span>
                        <textarea aria-label="Tags" className="np-tags" rows={2} placeholder="Tags, comma separated" value={it.tags} disabled={running} onChange={(e) => patch(it.key, { tags: e.target.value })} />
                        <span className="np-sub np-lands">Lands in: {landsIn(it.tags, it.prep?.collectionRules || [], it.kind).join(", ")}</span>
                        <div className="np-look-row">
                          <button className="np-link" onClick={() => setOpen(open === it.key ? null : it.key)} disabled={running}>
                            {open === it.key ? "Hide copy" : it.copy!.description ? "Edit copy & SEO" : "Add copy"}
                          </button>
                          <label className="np-check np-skip">
                            <input type="checkbox" checked={it.skip} onChange={(e) => patch(it.key, { skip: e.target.checked })} disabled={running} /> Skip
                          </label>
                        </div>
                      </div>

                      {it.showColors && (
                        <div className="np-span">
                          <LookPicker palette={palettes[it.kind]} look={it.look} onChange={(l) => setItemLook(it.key, l)} compact />
                        </div>
                      )}
                      {open === it.key && (
                        <div className="np-span np-copy">
                          <label>
                            <span className="lbl">SEO title</span>
                            <input value={it.copy!.seoTitle} onChange={(e) => patch(it.key, { copy: { ...it.copy!, seoTitle: e.target.value } })} />
                          </label>
                          <label>
                            <span className="lbl">Image alt text</span>
                            <input value={it.copy!.alt} onChange={(e) => patch(it.key, { copy: { ...it.copy!, alt: e.target.value } })} />
                          </label>
                          <label>
                            <span className="lbl">Description</span>
                            <textarea rows={3} value={it.copy!.description} onChange={(e) => patch(it.key, { copy: { ...it.copy!, description: e.target.value } })} />
                          </label>
                          <label>
                            <span className="lbl">SEO description</span>
                            <textarea rows={3} value={it.copy!.seoDescription} onChange={(e) => patch(it.key, { copy: { ...it.copy!, seoDescription: e.target.value } })} />
                          </label>
                        </div>
                      )}
                    </>
                  )}
                  {it.ads && it.prep && (
                    <div className="np-span">
                      <AdMaker artUrl={it.prep.artUrl} title={it.title} kind={it.kind} colors={colorsOf(it.created?.colors || it.look.colors, it.kind)} />
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
}

function canCreate(i: Item): boolean {
  return i.status === "ready" && !i.skip && (!i.prep?.clashes.length || i.allowDup) && i.look.colors.length > 0;
}

function bgLabel(bg: string): string {
  return BACKGROUNDS.find((b) => b.value === bg)?.label || bg;
}

function KindToggle({ value, onChange, disabled }: { value: Kind; onChange: (k: Kind) => void; disabled?: boolean }) {
  return (
    <div className="np-seg" role="radiogroup" aria-label="Product type">
      {KINDS.map((k) => (
        <button key={k} role="radio" aria-checked={value === k} className={value === k ? "on" : ""} onClick={() => onChange(k)} disabled={disabled}>
          {SPECS[k].noun}
        </button>
      ))}
    </div>
  );
}

/** Garment colors (multi-select, first pick = featured image) and the mockup background. */
function LookPicker({ palette, look, onChange, compact }: { palette: Palette | null; look: Look; onChange: (l: Look) => void; compact?: boolean }) {
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const rank = (n: string) => (FIRST.indexOf(n.toLowerCase()) + 1 || 99);
  const colors = [...(palette?.colors || [])].sort((a, b) => rank(a.name) - rank(b.name));
  const picked = new Set(look.colors.map((c) => c.toLowerCase()));
  // Collapsed: the first four plus anything already picked. "+N" opens the rest.
  const shown = all ? (q ? colors.filter((c) => c.name.toLowerCase().includes(q.toLowerCase())) : colors) : colors.filter((c, i) => i < SHOWN || picked.has(c.name.toLowerCase()));
  const more = colors.length - shown.length;
  const toggle = (name: string) => {
    const on = picked.has(name.toLowerCase());
    const next = on ? look.colors.filter((c) => c.toLowerCase() !== name.toLowerCase()) : [...look.colors, name];
    if (next.length) onChange({ ...look, colors: next });
  };
  const custom = !BACKGROUNDS.some((b) => b.value === look.background);
  return (
    <div className={`np-picker${compact ? " compact" : ""}`}>
      <div className="np-swatches" role="group" aria-label="Shirt colors">
        {all && colors.length > 16 && <input className="np-q" aria-label="Find a color" placeholder="Find" value={q} onChange={(e) => setQ(e.target.value)} />}
        {!palette && <span className="note">Loading…</span>}
        {shown.map((c) => {
          const on = picked.has(c.name.toLowerCase());
          return (
            <button
              key={c.name}
              className={`np-sw${on ? " on" : ""}`}
              style={{ background: c.hex }}
              title={c.name}
              aria-label={c.name}
              aria-pressed={on}
              onClick={() => toggle(c.name)}
            />
          );
        })}
        {!all && more > 0 && (
          <button className="np-more" onClick={() => setAll(true)} aria-label={`Show ${more} more colors`} title="More colors">
            +{more}
          </button>
        )}
        {all && colors.length > SHOWN && (
          <button className="np-more" onClick={() => (setAll(false), setQ(""))} aria-label="Show fewer colors">
            Less
          </button>
        )}
      </div>
      <div className="np-look-row">
        <span className="np-sub np-picked">{look.colors.join(", ")}</span>
        <select aria-label="Mockup background" value={custom ? "custom" : look.background} onChange={(e) => onChange({ ...look, background: e.target.value === "custom" ? "#d9d4cc" : e.target.value })}>
          {BACKGROUNDS.map((b) => (
            <option key={b.value} value={b.value}>
              {b.label}
            </option>
          ))}
          <option value="custom">Custom color</option>
        </select>
        {custom && <input type="color" aria-label="Background color" value={look.background} onChange={(e) => onChange({ ...look, background: e.target.value })} />}
      </div>
    </div>
  );
}

function DrivePicker({ onAdd, queued }: { onAdd: (files: DriveFinal[]) => void; queued: Set<string> }) {
  const [state, setState] = useState<"idle" | "loading" | "open" | "setup" | "error">("idle");
  const [files, setFiles] = useState<DriveFinal[]>([]);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [hideExisting, setHideExisting] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState(false);
  const [wantOpen, setWantOpen] = useState(false);
  const have = useRef(false);

  // The list loads in the background when the page opens (and the last one shows at once),
  // so Browse opens without waiting on Drive.
  async function fetchList(fresh: boolean) {
    setUpdating(true);
    setError(null);
    try {
      const r = await post<{ ready: boolean; files: DriveFinal[]; error?: string }>("/api/drive/list", { fresh });
      if (!r.ready) return setState("setup");
      have.current = true;
      setFiles(r.files);
      try {
        localStorage.setItem(DRIVE_KEY, JSON.stringify(r.files));
      } catch {}
      setState((s) => (s === "loading" ? "open" : s));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setState((s) => (s === "loading" || !have.current ? "error" : s));
    } finally {
      setUpdating(false);
    }
  }
  useEffect(() => {
    queueMicrotask(() => {
      try {
        const saved = JSON.parse(localStorage.getItem(DRIVE_KEY) || "null");
        if (Array.isArray(saved) && saved.length && !have.current) {
          have.current = true;
          setFiles(saved);
        }
      } catch {}
      fetchList(false);
    });
  }, []);
  function load() {
    setWantOpen(true);
    if (have.current) setState("open");
    else setState("loading");
  }
  const hiddenCount = hideExisting ? files.filter((f) => f.made).length : 0;

  const shown = files.filter(
    (f) => (!hideExisting || !f.made) && (!q || `${f.name} ${f.folder}`.toLowerCase().includes(q.toLowerCase())),
  );
  const add = () => {
    onAdd(files.filter((f) => picked.has(f.id)));
    setPicked(new Set());
  };

  if (state !== "open" || !wantOpen) {
    return (
      <section className="panel np-drive">
        <div className="ph">
          <h2>Team Drive</h2>
          <button className="btn" onClick={load} disabled={state === "loading" && wantOpen}>
            {state === "loading" && wantOpen ? "Looking in _Creeptee…" : "Browse Final files"}
          </button>
        </div>
        {state === "setup" && <p className="off">The Drive bridge isn&apos;t connected yet. See &ldquo;Drive bridge&rdquo; in the README (one-time, about 3 minutes).</p>}
        {error && wantOpen && <p className="err">{error}</p>}
      </section>
    );
  }

  return (
    <section className="panel np-drive">
      <div className="ph">
        <h2>Team Drive</h2>
        <span className="meta">
          {files.length} Final file{files.length === 1 ? "" : "s"} in _Creeptee{hiddenCount ? ` · ${hiddenCount} already in Shopify hidden` : ""}
          {updating ? " · updating…" : ""}
        </span>
      </div>
      <div className="controls np-drive-bar">
        <input aria-label="Search Drive files" placeholder="Search designs" value={q} onChange={(e) => setQ(e.target.value)} />
        <label className="np-check">
          <input type="checkbox" checked={hideExisting} onChange={(e) => setHideExisting(e.target.checked)} /> Hide ones already in Shopify
        </label>
      </div>
      <div className="np-drive-list">
        {shown.length === 0 && <p className="note">Nothing here{hideExisting ? " that isn't already in Shopify" : ""}.</p>}
        {shown.map((f) => {
          const exists = f.made;
          const isQueued = queued.has(f.id);
          return (
            <label key={f.id} className={`np-drive-row${isQueued ? " queued" : ""}`}>
              <input
                type="checkbox"
                disabled={isQueued}
                checked={picked.has(f.id) || isQueued}
                onChange={(e) => {
                  const next = new Set(picked);
                  if (e.target.checked) next.add(f.id);
                  else next.delete(f.id);
                  setPicked(next);
                }}
              />
              <span className="np-drive-name">
                <b>{titleFromFile(f.name)}</b>
                <span>
                  {f.folder || "_Creeptee"} · {f.name} · {(f.size / 1048576).toFixed(1)} MB · {new Date(f.modified).toLocaleDateString()}
                </span>
              </span>
              {isQueued ? (
                <span className="pill">In batch</span>
              ) : exists === "file" ? (
                <span className="pill ok">Made</span>
              ) : exists === "name" ? (
                <span className="pill" title={f.match ? `In Shopify as "${f.match}"` : "A Shopify product has the same name"}>In Shopify</span>
              ) : null}
              <a href={f.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="np-link">
                Open
              </a>
            </label>
          );
        })}
      </div>
      {error && <p className="err">{error}</p>}
      <div className="controls np-actions">
        <button className="btn primary" onClick={add} disabled={!picked.size}>
          Add {picked.size || ""} to batch
        </button>
        <button className="btn" onClick={() => fetchList(true)} disabled={updating}>
          {updating ? "Refreshing…" : "Refresh"}
        </button>
      </div>
    </section>
  );
}
