import { gql } from "./shopify";
import { bareTitle as bare, SPECS, type Kind } from "./kinds";

// Optional AI copywriter for new products. Uses the Claude API when ANTHROPIC_API_KEY is set;
// without it the form just starts from plain defaults you fill in yourself.
export type ProductCopy = {
  description: string;
  seoTitle: string;
  seoDescription: string;
  tags: string[];
  alt: string;
};


export function defaultCopy(title: string, kind: Kind = "tee"): ProductCopy {
  const t = bare(title);
  const k = SPECS[kind];
  return {
    description: "",
    seoTitle: `${t} ${k.noun} | CREEPTEE`,
    seoDescription: "",
    tags: [],
    alt: `${t} graphic on black ${k.garment} – ${t} ${k.noun} by CREEPTEE`,
  };
}

async function tagVocabulary(): Promise<string[]> {
  const tags: string[] = [];
  let after: string | null = null;
  for (let i = 0; i < 4; i++) {
    const d: any = await gql(`query($after: String) { productTags(first: 250, after: $after) { nodes pageInfo { hasNextPage endCursor } } }`, { after });
    tags.push(...d.productTags.nodes);
    if (!d.productTags.pageInfo.hasNextPage) break;
    after = d.productTags.pageInfo.endCursor;
  }
  // Housekeeping tags that should never be added by hand.
  return tags.filter((t) => !/exclude|NOREVIEWS|klaviyo|subscriber-exclusive|LIMITED-RUN|limited-edition|halloween-2026/i.test(t));
}

const BRIEF = `You write product-page copy for CREEPTEE, a horror and alternative-culture graphic tee brand built on original artwork.

Voice: the weird friend. Dry, sarcastic, self-aware, occasionally absurd, never corporate, never trying too hard. Talk as "we" to "you", like a person, not a brand. The goal is the reader thinking "that's literally me" and "I need that."
Product page rules: the design is the star. Let the art carry it; add one sharp line of personality (recognition or the joke), and keep it short. Confidence over enthusiasm. Lowest joke density of any channel: no persuasion stacking, no paragraph justifying a graphic tee. Specific beats vague ("for people who've watched the same horror movie 14 times", not "for horror fans"). Understatement is the main tool ("This one felt necessary." "Probably fine." "Nothing weird about this."). Patterns that fit: "For people who…", "You probably…", "We…", "Yeah…". Don't explain the joke on the shirt.
Never: exclamation marks, hype, "perfect for", "elevate your wardrobe", "express yourself", "embrace the darkness", "unleash", "for those who dare", Gen-Z slang ("it's giving", "bestie", "POV"), fake community ("the CREEPTEE family"), sales pressure ("you NEED this"), emoji, or AI-marketing voice that describes a brand instead of talking like one. Words like weird, cursed, unhinged, creepy only when the idea genuinely calls for them, never as filler.
Every tee is a black Comfort Colors heavyweight garment-dyed tee, sizes SM to 4XL, $32.

Examples of the house style:
- Title: What Am I Doing With My Lives Tee
  Description: A cat in a bedsheet ghost costume under the moon. Nine lives in and still no plan.
  SEO title: What Am I Doing With My Lives Ghost Cat Tee | CREEPTEE
  SEO description: A cat in a bedsheet ghost costume under the moon, nine lives deep and still asking what it's doing with them. Black Comfort Colors tee, SM to 4XL.
- Title: We Could Kill You If We Want To Tee
  Description: Two very small, very soft kittens with a very clear message. They're choosing not to. For now.
- Title: What A Time To Be Alive Tee
  Description: One cat, eyes half shut, taking in the state of everything. Says it all, really.`;

export type CollectionRule = { title: string; tags: string[]; all: boolean };

let rulesCache: { at: number; rules: CollectionRule[] } | null = null;

/** Smart collections that are filled by product tags, with the tags that put a product in each. */
export async function collectionRules(): Promise<CollectionRule[]> {
  if (rulesCache && Date.now() - rulesCache.at < 10 * 60_000) return rulesCache.rules;
  const d: any = await gql(`query { collections(first: 100) { nodes { title ruleSet { appliedDisjunctively rules { column relation condition } } } } }`, {});
  const rules: CollectionRule[] = d.collections.nodes
    .filter((c: any) => c.ruleSet?.rules?.length && c.ruleSet.rules.every((r: any) => r.column === "TAG" && r.relation === "EQUALS"))
    .map((c: any) => ({ title: c.title, tags: c.ruleSet.rules.map((r: any) => r.condition), all: !c.ruleSet.appliedDisjunctively && c.ruleSet.rules.length > 1 }));
  rulesCache = { at: Date.now(), rules };
  return rules;
}

/** Which tag-driven collections a set of tags lands in. */
export function landsIn(tags: string[], rules: CollectionRule[]): string[] {
  const have = new Set(tags.map((t) => t.toLowerCase()));
  return rules.filter((r) => (r.all ? r.tags.every((t) => have.has(t.toLowerCase())) : r.tags.some((t) => have.has(t.toLowerCase())))).map((r) => r.title);
}

const PREFIXES = /^(subject|theme|style|occasion):[a-z0-9-]+$/;

export async function writeCopy(title: string, artJpeg: Buffer, notes = "", kind: Kind = "tee"): Promise<ProductCopy | null> {
  const k = SPECS[kind];
  const short = k.blank.replace(/, sizes .*$/, "");
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  const [vocab, rules] = await Promise.all([tagVocabulary(), collectionRules()]);
  const collectionMap = rules.map((r) => `- ${r.title}: ${r.all ? "all of" : "any of"} ${r.tags.join(", ")}`).join("\n");

  const ask = `${BRIEF}

${kind === "tee" ? "" : `THIS PRODUCT IS A ${k.noun.toUpperCase()}, not a tee: a black ${k.blank}, $${k.price().replace(/\.00$/, "")}. Write "${k.noun}" wherever the examples say "Tee".\n\n`}Look at the attached artwork for the ${k.garment} titled "${title}". Describe only what is actually in the art.${notes ? `\n\nThe designer's social caption for this design, for tone and context only (don't copy it, ignore its hashtags):\n"""${notes.slice(0, 1500)}"""` : ""}

TAGS. Tags decide which store collections the tee appears in. These collections are filled automatically by tag:
${collectionMap}
Tag the tee so it lands in every collection it genuinely belongs to, and none it doesn't. Follow the store's tag system:
- 1 "style:" tag (how the art is drawn), at least 1 "subject:" tag per main thing drawn, 1–3 "theme:" tags (the joke or mood), 1 "occasion:" tag (use occasion:everyday unless it is clearly seasonal).
- Plus 2–5 plain tags shoppers search (e.g. cat, cats, ghost, halloween). Use the plain tag "halloween" only for clearly Halloween designs.
- Prefer tags from this existing list (exact spelling): ${JSON.stringify(vocab)}
- Only if nothing on the list fits a main subject, you may add up to 2 new tags in the same lowercase prefix:kebab-case form.

Reply with ONLY a JSON object, no prose and no code fences, with these keys:
- "description": 1–2 short sentences in the house style: first says plainly what the art shows, second is the one line of personality. Under 30 words total.
- "seoTitle": under 60 characters, ends with " | CREEPTEE", adds a plain search term (e.g. "Ghost Cat ${k.noun}").
- "seoDescription": 130–155 characters, what the art shows plus "Black ${short}, ${k.sizes}."
- "tags": array of tags as described above.
- "alt": alt text, "<what the art shows> graphic on black ${k.garment} – ${bare(title)} ${k.noun} by CREEPTEE"`;

  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
      // Roomy on purpose: a short budget can be used up before the JSON is written.
      max_tokens: 4000,
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: "image/jpeg", data: artJpeg.toString("base64") } },
            { type: "text", text: ask },
          ],
        },
      ],
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw new Error(`Copywriter ${res.status}: ${body?.error?.message || "request failed"}`);
  const text: string = (body?.content || []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n");
  const a = text.indexOf("{");
  const b = text.lastIndexOf("}");
  if (a < 0 || b <= a) throw new Error(`Copywriter returned no JSON (stop: ${body?.stop_reason || "?"}, model: ${body?.model || "?"}): ${text.slice(0, 160) || JSON.stringify(body?.content || body).slice(0, 160)}`);
  const out = JSON.parse(text.slice(a, b + 1));
  const known = new Map(vocab.map((t) => [t.toLowerCase(), t]));
  let added = 0;
  const tags: string[] = [];
  for (const raw of Array.isArray(out.tags) ? out.tags.map((t: unknown) => String(t).trim()) : []) {
    const hit = known.get(raw.toLowerCase());
    if (hit) tags.push(hit);
    else if (PREFIXES.test(raw) && added < 2) {
      tags.push(raw);
      added++;
    }
  }
  const fallback = defaultCopy(title, kind);
  return {
    description: String(out.description || ""),
    seoTitle: String(out.seoTitle || fallback.seoTitle),
    seoDescription: String(out.seoDescription || ""),
    tags: [...new Set(tags)],
    alt: String(out.alt || fallback.alt),
  };
}
