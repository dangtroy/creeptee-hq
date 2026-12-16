# CREEPTEE HQ

Private dashboard for CREEPTEE: Shopify sales, Meta and TikTok ad performance, and Printify fulfillment in one page, plus **Actions** that do the work. Hosted on Vercel, behind a single password.

## How it works

- `app/page.tsx` renders the dashboard on the server. Each platform loads independently, so one failing or missing platform never blocks the rest.
- `lib/shopify.ts`, `lib/meta.ts`, `lib/tiktok.ts`, `lib/printify.ts` each talk to one platform's API. API keys live only in environment variables on the server; the browser never sees them.
- Results are cached for 5 minutes per server instance. The **Refresh** button skips the cache.
- `proxy.ts` sends anyone without the login cookie to `/login`.

## Actions

`/actions` lists every automation. Each one stops for your approval before it spends money or messages anyone.

### New product (`/actions/new-product`)

1. Pick the print file and type the design title. The browser uploads the file straight to Shopify (it's kept in Shopify → Files).
2. The app trims the transparent edges (the art itself is never changed), previews a mockup for each picked shirt color (`lib/mockup.ts`, blank tee in `lib/assets/`) and drafts the description, SEO, tags and alt text. You edit anything you like, including the colors and background; previews update on their own (800x1000, only the new colors are built). The full-size 2000x2500 mockups (high-quality JPEG) are built and uploaded on **Create**, alongside the Printify upload.
3. **Create** makes the Printify product first (saved, **never published**, CREEP- SKUs, one variant per picked color and size, blueprint/provider/print placement copied from the newest CREEPTEE Printify product), then the Shopify product as a **draft**: $32 (`TEE_PRICE`), SM–4XL, `CREEP-[DESIGN]-TEE-[COLOR]-[SIZE]` (BLK, WHT, NVY, RED…), 9999 stock at the catalog's location, taxonomy + Google Shopping fields copied from the newest tee, added to New Arrivals.

**Hoodies.** Each design has a Tee / Hoodie switch (the top panel sets the default for new ones). Hoodies use the Lane Seven three-panel fleece hoodie (Printify blueprint 439, provider `PRINTIFY_HOODIE_PROVIDER_ID`, default 29 Monster Digital): $58 (`HOODIE_PRICE`), SM–3XL, `CREEP-[DESIGN]-HOOD-[COLOR]-[SIZE]`, titled "[Design] Hoodie", category Hoodies, added to New Arrivals and any manual hoodie collection. The hoodie print area is 14" x 9.33", so tall art prints smaller than on a tee. Mockups use `lib/assets/ls14001-black-cutout.png`.

**Shirt colors and background.** The panel at the top sets the colors and background new designs start with (remembered in this browser); each design card can change them. Colors are the ones the Printify provider offers for the Comfort Colors 1717 blank (`/api/new-product/colors`). The first color picked is the featured image. One color keeps the Size-only layout; two or more add a Color option in Shopify with each color's own mockup on its variants. A size Printify doesn't offer in a color is left out on both sides. Shirts other than black are the black blank photo re-dyed; to use a real photo instead, save it as `lib/assets/cc1717-<color>-cutout.png` (same 2000x2500 framing, e.g. `cc1717-navy-cutout.png`). Backgrounds: the catalog's art backdrop, white, light grey, charcoal, or any color.

It refuses to create a second product with the same handle or design SKU unless you tick "Create anyway".

### Generate ads (in New products)

Each design card has **Generate ads** (before or after Create). Pick a style and the shirt color:
- **Photo styles** (dry grass, concrete patio, weathered deck, beach sand, loose straw, candlelit table): one real-looking 4:5 flat-lay photo from Google's Nano Banana (Gemini API), billed per image to the Google account behind `GEMINI_API_KEY`. The design's mockup, its print file and the real Comfort Colors neck label (`lib/assets/cc1717-neck-label.jpg`) go in as references, and the graphic's colours are spelled out in the prompt. Dark shirts go on pale ground and light shirts on darker ground. On a photo: **9:16 version** (the same photo remade for Stories, one more image), **Check art** (Claude compares the graphic with the print file), **Download**.
- **Promo layout** (free, no AI): the art large on a deep tone of its own colour, a small glowing shirt bottom-right, and an optional one-line offer. Makes 4:5 and 9:16 at once; the art is placed exactly as is.

Prompt rules live in `lib/ad-scenes.ts` (the approved daylight-realism setup); the layout and references in `lib/ad-art.ts`.

### Team Drive (in New products)

"Browse Final files" lists every PNG with "Final" in its name inside the shared **_Creeptee** Drive folder, newest first, and hides designs already in Shopify. Ticked files go into the same batch as dropped files. The design's caption doc ("legenda-...") is passed to the copywriter as context.

**Drive bridge (one-time setup).** The app reads Drive through a small Google Apps Script web app that runs as you (`drive-bridge/Code.gs`). It only lists and reads files inside _Creeptee; it never changes Drive.
1. script.google.com -> New project -> paste `drive-bridge/Code.gs`.
2. Run `setup()`, allow access, and copy the `DRIVE_BRIDGE_SECRET=...` line from the execution log.
3. Deploy -> New deployment -> Web app -> Execute as **Me**, Who has access **Anyone** -> copy the web app URL.
4. Vercel -> Environment Variables: `DRIVE_BRIDGE_URL` and `DRIVE_BRIDGE_SECRET` (Production + Preview), then redeploy.

### Ads for a product (`/actions/new-ads`)

Pick a product, review the 4:5 (feed) and 9:16 (Stories/Reels) images and the copy, tick ad sets (New Drop "Scenes" sets are pre-ticked), and it creates one **PAUSED** placement-optimized ad (`_PLC`) per ad set. Images are rebuilt from the product's saved print file when there is one, otherwise from the product image. If Meta refuses the placement setup, it falls back to a single 4:5 image ad and says so.

Needs `META_ACCESS_TOKEN` with `ads_management` (the dashboard only needs `ads_read`), the ad account in `META_AD_ACCOUNT_IDS` (first one is used), and optionally `META_PAGE_ID` (defaults to the CREEPTEE Page).

## Environment variables

See `.env.example` for the full list. A platform with missing variables shows a "not connected" note naming exactly what to add.

| Platform | Variables | Where to get them |
| --- | --- | --- |
| Login | `APP_PASSWORD` | Make one up. Long and unique. |
| Shopify | `SHOPIFY_STORE_DOMAIN` + either `SHOPIFY_ACCESS_TOKEN`, or `SHOPIFY_CLIENT_ID` and `SHOPIFY_CLIENT_SECRET` | Shopify admin → Settings → Apps → Develop apps (or the Dev Dashboard). Scopes: `read_orders`, `read_products`; for Actions also `write_products`, `write_files`, `read_files`, `write_inventory`, `read_inventory`, `read_locations`. |
| Meta Ads | `META_ACCESS_TOKEN`, `META_AD_ACCOUNT_IDS`, optional `META_PAGE_ID` | Business Settings → Users → System users → Generate token with `ads_read` and `ads_management` (plus `business_management`, `pages_show_list`, `pages_read_engagement`), and assign the ad account and the CREEPTEE Page to that system user. |
| Printify | `PRINTIFY_API_TOKEN` | Printify → Account → Connections → Generate token. |
| Drive (optional) | `DRIVE_BRIDGE_URL`, `DRIVE_BRIDGE_SECRET` | See "Drive bridge" above. |
| Copywriter (optional) | `ANTHROPIC_API_KEY`, optional `ANTHROPIC_MODEL` (default `claude-haiku-5-5`) | console.anthropic.com → API keys. Without it, New Product starts with blank copy. |
| Generate ads (optional) | `GEMINI_API_KEY`, optional `GEMINI_IMAGE_MODEL` (default `gemini-3.1-flash-image`), optional `ANTHROPIC_CHECK_MODEL` (default `claude-sonnet-5-5`) | aistudio.google.com → Get API key, with billing on. Set a monthly budget cap in Google Cloud Billing. |
| TikTok Ads | `TIKTOK_ACCESS_TOKEN`, `TIKTOK_ADVERTISER_IDS` | business-api.tiktok.com → create a developer app with Reporting permission, then authorize your ad accounts. |

## Run on your computer

```bash
npm install
cp .env.example .env.local   # then fill in values
npm run dev
```

Open http://localhost:3000.

## Deploy

Push to GitHub; Vercel builds every push to `main`. Change environment variables in Vercel → Project → Settings → Environment Variables, then redeploy.
