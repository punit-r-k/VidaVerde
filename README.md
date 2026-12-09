# Vida Verde Storefront

Vida Verde is an online store for sauerkraut and microgreens. Customers can order for market pickup or shipping. The business can see which items are ready, which are waiting for the next batch, and what still needs to be shipped.

**My role.** As CTO, I built the storefront, checkout, and integrations for payment, inventory, shipping, and Google Sheets. Edison Neto founded the food business.

[Visit the storefront](https://www.vvsauerkraut.com/) · [Engineering case study](https://engr-portfolio.vercel.app/projects/vida-verde)

## How an order works

1. Customers choose products and pickup or shipping. A cart can include items on hand and preorders.
2. The server reloads prices and checks the total. Stripe handles payment details. The database records the payment and allocates stock in one order workflow.
3. Restocks go to waiting paid orders in payment order. Operators use Google Sheets to see what to prepare and approve postage once shipped items are ready.

## Engineering decisions

| Decision | How it works |
|---|---|
| Record each payment once | Server checks use integer cents. The database recording transaction handles repeated payment confirmations without consuming inventory twice. |
| Serve paid preorders first | PostgreSQL tracks waiting quantities and records releases when stock arrives. |
| Separate shipping estimates from postage purchase | EasyPost supplies quotes at checkout. A later authenticated operator action approves label purchase when the order is ready. |

[Case study and verification scope](https://engr-portfolio.vercel.app/projects/vida-verde#decisions) · [Workflow and code map](SITE_WORKFLOWS_AND_COMPONENTS.md)

## Quick start

Use Node.js 20.9 or newer, npm, and test credentials for the services you exercise locally.

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Read [the environment example](.env.example) before filling in values. Open <http://localhost:3000>. The [database schema](supabase/schema.sql) is the fresh-install reference. The [operations guide](STOREFRONT_OPERATIONS.md) covers test versus live credentials, migrations, webhooks, and the Google Sheets integration.

## Build and verify

```sh
npm run lint
npm test
npm run security:repo
npm run build
```

The repository also includes focused suites for shipping, pickup, webhooks, and security. Local tests exercise accounting and rules for shipping and fulfillment. A production charge or postage purchase requires a separate live operation. [Test scripts](package.json) · [Verification guidance](AGENTS.md)

## Where to look in the code

| Path | Purpose |
|---|---|
| [app/](app) | Next.js storefront, checkout, and server routes |
| [lib/](lib) | Shared domain rules and external-service integrations |
| [supabase/](supabase) | PostgreSQL schema and migrations for orders and stock |
| [apps-script/](apps-script) | Google Sheets operations console |
| [tests/](tests) | Local regression suites |

For setup and operations, see [the storefront operations guide](STOREFRONT_OPERATIONS.md), [shipping and label operations](EASYPOST_OPERATIONS.md), and [pickup and shipping schedules](TIMING_REFERENCE.md).
