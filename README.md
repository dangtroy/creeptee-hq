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
2. The app trims the transparent edges (the art itself is never changed), builds the catalog-standard mockup (`lib/mockup.ts`, blank tee in `lib/assets/`) and drafts the description, SEO, tags and alt text. You edit anything you like.
3. **Create** makes the Printify product first (saved, **never published**, CREEP- SKUs, blueprint/provider/print placement copied from the newest CREEPTEE Printify product), then the Shopify product as a **draft**: $32 (`TEE_PRICE`), SM–4XL, `CREEP-[DESIGN]-TEE-BLK-[SIZE]`, 9999 stock at the catalog's location, taxonomy + Google Shopping fields copied from the newest tee, added to New Arrivals.

It refuses to create a second product with the same handle or design SKU unless you tick "Create anyway".

### Create ad (`/actions/create-ad`)

Real-looking ad photos with Google's Nano Banana image models (Gemini API), billed per image to the Google account behind `GEMINI_API_KEY`.
1. Pick one or two products (their mockup and print file are sent as references) or upload your own design/mockup.
2. Pick a scene (dry grass, concrete, sand, deck, straw, candlelit table) and optionally add notes, a size (4:5, 9:16, 1:1, 16:9) and a model (Nano Banana 2 by default, Pro for finer detail).
3. "Make 2 options" runs two generations in parallel. On any photo: **Check art** (Claude compares the graphics and the Comfort Colors neck label against the originals), **Change something** (keeps the photo, changes one thing), **All sizes** (same photo in the other sizes), **Download**.

The prompt rules live in `lib/ad-scenes.ts` (the approved daylight-realism setup) and the real neck label reference is `lib/assets/cc1717-neck-label.jpg`.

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
| Create ad | `GEMINI_API_KEY`, optional `GEMINI_IMAGE_MODEL` (default `gemini-3.1-flash-image`), optional `ANTHROPIC_CHECK_MODEL` (default `claude-sonnet-5-5`) | aistudio.google.com → Get API key, with billing on. Set a monthly budget cap in Google Cloud Billing. |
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
