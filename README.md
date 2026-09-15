# Vida Verde Storefront

Premium sourkrout and microgreen nourishment, built with Next.js + Supabase + Stripe.

## Quick Start

1) Install dependencies.

```bash
npm install
```

2) Create `.env.local` from `.env.example` and fill in the values.

3) Run the dev server.

```bash
npm run dev
```

### Local tests versus production credentials

All payment and shipping tests run locally. Put Stripe test keys, the EasyPost
test API key, and the secrets produced by local webhook forwarding in
`.env.local`. Never copy `.env.local` into Vercel.

Configure Vercel Production with separate live values using the same variable
names: live Stripe secret and publishable keys, the live Stripe endpoint secret,
the EasyPost production API key, and the secret assigned to the production
EasyPost webhook. Production deployments fail closed if an obvious Stripe or
EasyPost test API key is configured. Webhook secrets do not identify their mode,
so each secret must be copied from its matching local or production endpoint.

## Inventory Sync (Google Sheets)

Inventory is stored in Supabase and synced to the `Inventory` sheet via Apps Script.
Column C is a restock delta; it is cleared after a successful sync to prevent double-counting.
The same Apps Script also syncs the weekly prep, orders, shipments, email
signup, and health-check tabs used by operations.
When a positive restock releases preorder units, a permanent five-minute scanner
processes the durable release events after their consolidation cutoff. Releases
across multiple products are grouped by order so each customer receives one
consolidated market-pickup or shipping update instead of an email per product.

Apps Script file: `apps-script/inventory-sync.gs`

Script properties required:
- `API_BASE_URL` (example: `https://your-site-url`)
- `ADMIN_JWT_SECRET` (matches the server; use at least 32 cryptographically random bytes)

Optional script properties:
- `ADMIN_JWT_ISSUER` (defaults to `vidaverde-admin`)
- `ADMIN_JWT_AUDIENCE` (defaults to `vidaverde-admin-api`)
- `ADMIN_JWT_SUBJECT` (defaults to `vidaverde-inventory-sync`)
- `ADMIN_JWT_ROLES` (defaults to `ops_admin,inventory_admin`)

The Apps Script signs a fresh short-lived bearer JWT for each admin API request.
Rotate `ADMIN_JWT_SECRET` if it has ever been exposed; the retired
`ADMIN_RESTOCK_SECRET` and `x-admin-secret` fallback paths are not accepted.

Sheet columns:
- Column A: SKU (`VV1` ... `VV6`)
- Column B: Product (name or slug, optional)
- Column C: Stock input (restock delta)
- Column D: Stock Status (on_hand)
- Column E: Status (In Stock / Out of Stock)
- Column F: # of Preorders (read-only; derived from paid orders and the preorder queue)
- Column G: Expected restock date
- Column H: Total Sales

Additional sheet behavior:
- The `Prepare for this week` tab now includes preorder units released by restocks
  in the active prep window as fresh demand for the current batch.
- The `Health` tab shows pickup-date backfill status, email queue status, latest
  order activity, latest restock activity, and latest pickup reminder activity.
- The prep, orders, and shipments tabs normalize phone numbers into readable sheet
  output such as `+1 (346) 387-2454`.
- Manual edits to the preorder count column are reverted. Preorder backlog is managed
  from actual paid orders so fulfillment stays first-come-first-served.

Spreadsheet toggle for stock visibility:
- The Apps Script creates a `Settings` sheet.
- Use `Settings!B2` (`Show stock on website`) checkbox to show/hide stock pills
  such as `Only 5 left` and `Sold Out` on the storefront.

Financial distributions sheet:
- `Financial Distributions` shows the current calendar year total and current
  calendar quarter total above the monthly rows, which remain newest first.
- The header and both total rows stay frozen while scrolling. Totals use the same
  collected amounts, shipping deduction, and 15%/85% split as the monthly rows;
  test orders and orders before July 1, 2026 are excluded.
- After updating the connected spreadsheet's Apps Script from
  `apps-script/inventory-sync.gs`, run `refreshFinancialDistributionsSummary_()`
  to apply the layout. Future order syncs also refresh it automatically.

### Service financials panel

Deploy the site with `/api/admin/financials`, copy the updated
`apps-script/inventory-sync.gs` into the spreadsheet's bound Apps Script project,
and reload the workbook. Run **Vida Verde > Financials > Refresh / Continue
Financials** (or run `syncFinancials` in the script editor). **Sync All** also
refreshes financials. No new time trigger or database migration is required.

- **Financials** contains current balances, service connection status, totals by
  service/mode/currency, and a filterable transaction report with charges, payments,
  refunds, transfers, fees, wallet movements, wallet balances, and provider IDs.
- Set the yellow **B3** and **D3** cells to the inclusive start/end dates you want
  (`YYYY-MM-DD`, UTC). The initial range is the current month. To import all
  history, use the date the accounts opened as the start. There is no July 2026
  distribution cutoff on service financials.
- EasyPost supplies its **Payment Log report**, including postage, label,
  tracking, insurance, carrier-adjustment and convenience-fee breakdowns. The
  wallet snapshot shows the recharge threshold, recharge amount, and low/negative
  balance status. Wallet billing requires the production EasyPost key already
  configured **on the server**; a local test key displays an explicit unavailable
  status and never reads live billing.
- Stripe supplies available/pending balances and its complete balance-transaction
  feed for the selected dates: customer charges, processing fees, refunds,
  disputes/adjustments, payouts, and transfers. Its configured key needs read access
  to the account, balance and balance transactions. Test and production data,
  accounts, and currencies remain separate. Provider API keys stay on the server.
- **Service Expenses** is the editable invoice register for Vercel, Supabase,
  email/Google Workspace, domains, direct carrier bills, and other services whose
  billing credentials are not connected. Enter a date, service, `USD`, type
  (`Charge`, `Refund`, `Wallet funding`, `Wallet withdrawal`), positive dollar
  amount, status (`Due`, `Paid`, `Void`), and unique invoice/receipt ID. Description,
  payment source and receipt URL are optional. Update the existing invoice's status
  when paid; use a separate receipt ID for a refund. Do not enter transactions
  already supplied by EasyPost or Stripe. Manual entries are never overwritten.
- Wallet loads and bank payouts are transfers, not service expenses. Fee
  breakdowns are already part of their parent transactions. Pending/failed EasyPost
  payments are excluded from settled totals; credited but not bank-settled funding
  is flagged. Stripe pending transactions affect its pending balance. Unclassified
  adjustments stay visible and require review before treating them as expenses.
- Imports use windows of at most 31 days and resume across refreshes. If the panel
  says **Partial import**, run **Refresh / Continue Financials** again after EasyPost
  prepares the report. A refresh handles at most eight import requests and checks a
  45-second work budget between requests. A completed refresh starts a new snapshot
  on the next run; matching EasyPost reports may be reused for five minutes.
- The hidden **Financial Data** tab retains normalized history, keyed by service,
  account, mode and transaction ID. Replayed pages update that transaction rather
  than duplicate it. Do not edit this tab. The archive stops at 50,000 records with
  an error; archive the workbook before continuing at that size. A report download
  over 8 MiB needs a shorter date window. No row limit silently truncates history.
- Totals are provisional until every connected feed completes the selected window.
  Unavailable services show unknown balances; retained history is marked stale.
  Current wallet balances are timestamped snapshots, not historical closing
  balances. EasyPost's original sub-cent amount is retained beside rounded cents
  for reconciliation. Use the service's invoice as the final billing authority.

Financial reporting is restricted to `admin` / `ops_admin`. GET requests only read
data. The POST action creates an EasyPost CSV report with report email disabled;
it cannot fund a wallet, buy a label, issue a refund, or charge a payment method.
The default Google Sheets `ops_admin` role already has access. Shared workbook
editors can see its financial history and invoice register.

Before putting an updated script into operational use, verify it in a workbook
copy: reload the menu, import one short date range, continue a pending report,
repeat the import to check that IDs do not duplicate, filter the ledger, add/pay a
sample manual invoice, and verify that a failed refresh preserves prior history.

Email signup sheet:
- A dedicated `Email List` sheet is created automatically during sync.
- Active subscribers appear in `Signed Up At`, `Email`, `Source`, and `Remove`.
- A blank spacer column separates them from `Unsubscribed At`, `Email`, `Reason`,
  and `Add Back` for suppressed addresses.
- Select any number of `Remove` and `Add Back` checkboxes, then use the green
  `Confirm Changes` control to apply the whole batch together.
- Both lists appear on the same `Email List` sheet, and suppressed rows are
  shaded red so they are easy to distinguish.
- A separate pending-email panel on the same sheet shows every queued service
  email, including recipients who are not marketing subscribers. `Email For`
  explains the message purpose, while `Status` and `Pending For` explain whether
  it is sending, consolidating pre-order updates, awaiting an automatic retry,
  or needs manual attention.
- Submitting the website signup form again is treated as renewed consent: the
  address leaves `Do Not Market` and returns to the active `Email List`.
- The Apps Script checks replies to `vvsauerkraut@gmail.com` every five minutes;
  a reply whose first non-empty line is `STOP` (case-insensitive) is unsubscribed automatically.

## Supabase Schema

Schema + seed data live in `supabase/schema.sql` for fresh rebuilds.
Incremental production changes live in `supabase/migrations/` and should be run
in filename order.
It defines tables for `products`, `inventory`, `orders`, `order_items`,
`preorder_queue`, `preorder_release_events`, `shipments`, `shipment_parcels`,
`shipment_quotes`, `checkout_shipping_quotes`, `email_jobs`, and analytics data.

Preorder-specific data model:
- `preorder_queue` stores the remaining preorder backlog by order and SKU.
- `preorder_release_events` stores each quantity released by incoming stock so prep
  generation and preorder-ready customer emails can react to newly available units.
- New paid orders stamp `orders`, `order_items`, and `preorder_queue` with the Stripe
  payment success time so restocks can fulfill preorders in true order sequence.
- Ready market pickup orders store `orders.pickup_date`, so prep sheets and
  reminder emails can ask directly for the target pickup date instead of
  recalculating old cutoff rules every time.

RPC functions:
- `record_paid_order` (Stripe webhook)
- `transition_stripe_order_state` (atomic refund, dispute, and cancellation cleanup)
- `get_admin_prep_data` (grouped weekly prep and pickup verification data)
- `apply_restock` (restock delta plus preorder release event creation)
- `set_expected_restock_date`
- `consume_api_rate_limit` (distributed API throttling)

## Stripe Payments

Stripe PaymentIntents are created in `app/api/order/route.js` only after the customer submits payment.
The storefront uses Stripe’s Payment Element, so payment details are
collected by Stripe and never stored by this app.
Stripe webhooks are handled in `app/api/stripe/webhook/route.js`.
Configure your Stripe webhook endpoint to listen to `payment_intent.succeeded`,
`payment_intent.canceled`, `charge.refunded`, `charge.dispute.created`, and
`charge.dispute.closed`.
Only PaymentIntents marked with this app's exact checkout flow metadata are
recorded. Active disputes pause fulfillment without discarding preorder or
unpurchased shipping work. Won disputes restore paid fulfillment; lost disputes
and full refunds retire outstanding work. Partial refunds preserve fulfillment
for operator review, and already-purchased labels remain available for audit.

For shipping orders, customers choose Shipping or Expedited Shipping. Shipping selects
the fastest EasyPost rate estimated at 3–5 business days. If that preferred window has
no eligible rate, a faster estimate may be used, but a slower one may not. Expedited
selects the fastest eligible 1–3-business-day rate. The faster-rate fallback filters
the response already received and does not make another EasyPost request.
The server adds exact packaging cost to the selected postage and rounds the combined
charge up to the nearest dollar; caps and implicit discounts are forbidden. The
customer enters their name and shipping address, then explicitly clicks
**Calculate shipping** (or **Update shipping** after a
change). Only the selected service and one deterministic local parcel plan are rated.
The result is cached in Supabase for 45 minutes under an HMAC-SHA-256 fingerprint;
the browser receives only an opaque quote token. Identical unexpired requests are
cache hits and make no EasyPost calls. Checkout validates and attaches that token to
the PaymentIntent and never rates again. Payment finalization, Stripe webhooks,
preorder processing, and scheduled shipment refreshes only synchronize shipment
records; they never purchase labels. An operator releases up to ten selected rows
from **Shipping -> Release Selected Shipments** in the connected Google Sheet. The
action reuses an unexpired checkout quote without rating, or lets an authenticated
operator explicitly preview and confirm replacement postage when necessary. It then
purchases each order independently. Every label purchase, including a retry or
replacement, requires the operator to approve the displayed postage costs. The
purchase API requires both `quote_id` and `purchase_approved: true`; a quote ID alone
cannot buy labels. Update `apps-script/inventory-sync.gs` in the connected Sheet
alongside this API change; older scripts will be rejected without buying postage.
The customer's name is used for the EasyPost recipient, and changing it requires a
new shipping calculation. Legacy unpurchased quotes with generic or missing names
require a replacement preview and approval. Existing purchased labels retain their
original EasyPost recipient details. Preorder shipments cannot be released until
every preorder item is ready. Carrier handoff is estimated for the
next configured shipping day. With the current schedule, orders completed strictly
before 7:00 AM Central on Saturday are estimated to be handed to the carrier that
Saturday; orders completed at or after 7:00 AM use the next shipping cycle. Delivery
timing is calculated from that estimated carrier-handoff date. The customer-facing
confirmation email does not require tracking. Customer-facing shipment-tracking
emails and optional advanced tracking are disabled. The carrier-generated tracking
number bundled with each purchased label remains stored internally for operations
and refunds; no standalone EasyPost Tracker object is created.

Deploy `20260901120000_manual_shipment_release_tracking_email.sql`,
`20260901130000_easypost_quote_cache_budget.sql`, and
`20260902120000_atomic_easypost_quote_budgets.sql` before deploying the application,
then update and reopen the Apps Script spreadsheet so the new Shipping menu is loaded.

Required environment variables:
- `NEXT_PUBLIC_SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY`
- `STRIPE_SECRET_KEY`
- `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY`
- `STRIPE_WEBHOOK_SECRET`
- `EASYPOST_API_KEY` (use a production key before purchasing real labels)
- `EASYPOST_WEBHOOK_SECRET`
- `SHIPPING_QUOTE_HMAC_SECRET` (at least 32 random bytes; never expose it publicly)
- `EASYPOST_LIVE_QUOTES_ENABLED=true`
- `EASYPOST_MONTHLY_OVERAGE_LIMIT_CENTS`
- `EASYPOST_DAILY_RATING_LIMIT`
- `EASYPOST_DAILY_ADDRESS_VERIFICATION_LIMIT`
- `EASYPOST_RATING_OVERAGE_UNIT_CENTS`
- `EASYPOST_ADDRESS_VERIFICATION_OVERAGE_UNIT_CENTS`
- `EASYPOST_FROM_NAME`
- `EASYPOST_FROM_STREET1`
- `EASYPOST_FROM_CITY`
- `EASYPOST_FROM_STATE`
- `EASYPOST_FROM_ZIP`
- `EASYPOST_FROM_COUNTRY`
- `EASYPOST_FROM_PHONE`
- `EASYPOST_FROM_EMAIL`
- `SITE_URL`
- `NEXT_PUBLIC_SHIPPING_DAYS` is a comma-separated weekday list and is the single
  source for every shipping cycle (currently `Saturday`; future example:
  `Wednesday,Saturday`)
- `NEXT_PUBLIC_SHIPPING_CUTOFF_TIME` is the shared strict cutoff in 24-hour
  `HH:mm` format (currently `07:00`; orders at exactly this time roll forward)
- `NEXT_PUBLIC_SHIPPING_TIME_ZONE` is the IANA timezone used by every shipping
  calculation and displayed cutoff (currently `America/Chicago`)

The five EasyPost daily/monthly limit and unit-cost values must be explicit
non-negative integers in production. Startup fails if any is missing or malformed;
test and development builds use deterministic local defaults.

EasyPost account-owner checklist (manual dashboard/support work only):

- Confirm the Free Access / Wallet Carriers plan.
- Cancel **Account Settings -> Billing -> Advanced Tracking**.
- Disable automatic EasyPost Guard insurance unless it is intentionally wanted.
- Reconnect or replace the failing ACH account, then verify auto-reload settings.
- Avoid credit-card funding because it carries a convenience fee.
- Ask EasyPost Support for courtesy credits for the $48.02 Rating Overage and
  $18.66 Address Verification Overage.
- Ask whether EasyPost can place a hard overage ceiling on the account.

Optional for customer order confirmation and preorder-ready emails:
- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_SECURE`
- `SMTP_USER`
- `SMTP_PASS`
- `ORDER_EMAIL_FROM`
- `ORDER_EMAIL_REPLY_TO`
- `ORDER_EMAIL_BCC`
- `ORDER_EMAIL_BANNER_URL`
- `EMAIL_JOB_RETRY_DELAY_MS` controls SMTP retry spacing after an immediate
  confirmation delivery attempt fails

The verified-payment request sends the customer confirmation email immediately
after a paid order is recorded, before shipment and label automation runs.
To avoid duplicate sends on normal webhook retries, the database now tracks
`orders.customer_confirmation_email_sent_at`. Apply the updated
`supabase/schema.sql` in Supabase before relying on this in production.
The default banner image is bundled at `public/email/order-confirmation-banner.png`.
Confirmations are written to a durable job first, then leased and sent immediately
in the verified-payment request. `POST /api/admin/email-jobs` and the Apps Script
`processEmailQueue` trigger remain as recovery paths for temporary SMTP or
dependency failures. The Customer Emails menu also provides a manual retry for
terminal failed jobs.

Preorder-ready emails are sent separately from `lib/preorderReadyEmail.js` by a
permanent five-minute worker. The database cutoff consolidates releases for five
minutes before a worker can claim them. Market-pickup emails include the current
pickup date details and calendar attachment; shipping emails include the shipping
method, ship-to address, and tracking/delivery follow-up language. Shipping
orders also have their shipment rows synced when preorder release emails are
processed.

Friday pickup reminder emails are sent from `lib/pickupReminderEmail.js` through
`POST /api/admin/pickup-reminders`. They reuse the same banner image as the order
confirmation email and rely on reminder markers stored in:
- `orders.pickup_reminder_email_sent_at`
- `preorder_release_events.pickup_reminder_email_sent_at`

The Google Apps Script includes `setupFridayReminderTrigger()` to schedule this
admin action for Fridays at 12pm America/Chicago.

## API Security

Admin APIs under `app/api/admin/*` now require `Authorization: Bearer <jwt>`.
Tokens are validated on every request and must:
- be signed with `ADMIN_JWT_SECRET` using `HS256`
- include the configured issuer and audience
- include `exp`, `iat`, and `sub` claims
- include role claims (`admin`, `ops_admin`, or `inventory_admin`) depending on the route

Role enforcement:
- `orders`, `shipments`, `prep`, `health`, `pickup-reminders`, and `email-jobs`
  require `admin` or `ops_admin`
- `inventory` and `restock` require `admin` or `inventory_admin`

## CORS

API CORS is enforced centrally in `proxy.js`.
Only origins listed in the environment are allowed:
- `CORS_ALLOWED_ORIGINS`
- `CORS_ALLOWED_ORIGINS_DEVELOPMENT`
- `CORS_ALLOWED_ORIGINS_STAGING`
- `CORS_ALLOWED_ORIGINS_PRODUCTION`

Additional CORS controls:
- `CORS_ALLOWED_HEADERS`
- `CORS_ALLOWED_METHODS`
- `CORS_ALLOW_CREDENTIALS`

Do not use `*` for authenticated admin routes.

## Rate Limiting

Rate limiting is enforced on every API route.
If Supabase is available and the updated `supabase/schema.sql` has been applied,
limits are stored in Postgres via `consume_api_rate_limit` so they continue to work
across multiple app instances. If that RPC is missing, the app falls back to an
in-memory limiter until the schema is deployed.

Environment override pattern:
- `RATE_LIMIT_<ROUTE_KEY>_WINDOW_MS`
- `RATE_LIMIT_<ROUTE_KEY>_IP_MAX`
- `RATE_LIMIT_<ROUTE_KEY>_USER_MAX`

Examples:
- `RATE_LIMIT_ORDER_CREATE_IP_MAX=6`
- `RATE_LIMIT_ANALYTICS_CREATE_IP_MAX=180`
- `RATE_LIMIT_ADMIN_ORDERS_GET_USER_MAX=90`
- `RATE_LIMIT_ADMIN_SHIPMENTS_GET_IP_MAX=120`

## Analytics Reporting

First-party analytics events are stored in Supabase through `POST /api/analytics`.
Run the local reporting script to generate a sanitized summary for Codex or manual review:

```bash
npm run analytics:report -- --range=7d
npm run analytics:report -- --range=30d --format=json
```

The report outputs aggregates, funnels, friction points, and recommended actions only.
It does not print service-role keys, raw event rows, or raw PII.

## Customize

- Update copy in `app/page.jsx` and `app/about/page.jsx`.
- Adjust styling in `app/globals.css`.
- Edit product catalog in the Supabase `products` table.
