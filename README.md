# RecyTech Shop

Online storefront and administration panel for [RecyTech](https://recytech.me) (French UI for customers and staff), built with a zero-framework frontend and a Node.js + `node:sqlite` backend.

## Features

- **Storefront:** Product catalog, featured highlights, configurable variants and per-product/per-pack add-ons, multi-parcel Swiss Post shipping quotes, promo codes, cart, checkout, and order tracking.
- **Payments:**
  - **Stripe Embedded Checkout** (`@stripe/stripe-js`, API `2026-12-16.endive`) with verified webhook reconciliation.
  - **Bitcoin (Lightning & on-chain)** via **sattle.me** (`@sattleme/checkout`) with automatic server-side status polling.
  - **Bank transfer** and **cash on pickup** with configurable payment discounts.
- **Admin (`/admin`):** Orders, stock & serial-number tracking, packs, products & photo uploads (automatic WebP conversion), promo campaigns, manual in-person sales, after-sales (returns & warranty), PDF invoices / delivery slips / shipping labels, SMTP & HTML order emails, role-based staff accounts, and private association documents (`/association-documents`).
- **Auto-deployment:** Verified pushes to `main` are published automatically to `shop.recytech.me` by [production/v2/publish.py](production/v2/README.md).

## Local Development

Requires **Node.js 22.23+ or 24**.

```sh
npm ci --prefix front --ignore-scripts
npm ci --prefix backend --ignore-scripts
npm start
```

Open `http://127.0.0.1:4174/` (storefront) or `http://127.0.0.1:4174/admin` (admin). Local mode uses an isolated SQLite sandbox (`backend/data/sandbox.sqlite`, ignored by Git) and never calls external payment or SMTP providers. See [backend/README.md](backend/README.md) to set a local admin password.

## Testing

```sh
(cd front && npx playwright install chromium)
npm test
```

Targeted suites:

| Command | Scope |
| --- | --- |
| `npm test -- backend` | SQLite, API, Stripe/sattle.me/SMTP providers, permissions, and connected admin |
| `npm test -- browser` | Storefront across 5 viewports, CSP/security, and edge cases |
| `npm test -- admin` | Standalone admin UI regression suite |
| `npm test -- orders` | Single admin test file (`front/tests/admin/test-<name>.cjs`) |
| `npm test` | All suites in a single local build |

Avoid running multiple test commands concurrently in the same checkout because they write to `front/dist`.

## Documentation

- [Backend & Production Configuration](backend/README.md)
- [Frontend Architecture & Static Preview](front/README.md)
- [Automated Deployment](production/v2/README.md)
