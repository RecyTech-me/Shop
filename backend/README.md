# RecyTech Shop V2 — Backend

Node.js HTTP server powered by built-in `node:sqlite`, serving the connected storefront, `/admin`, `/association-documents`, PDF generation, Stripe Embedded Checkout, sattle.me Bitcoin payments, and queued SMTP notifications.

## Local Sandbox

From `backend/` with Node.js 24:

```bash
read -rs -p "Local admin password: " password
printf '%s' "$password" | node account.cjs
unset password
npm start
```

- Storefront: `http://127.0.0.1:4174/`
- Admin: `http://127.0.0.1:4174/admin`
- Public catalog JSON: `http://127.0.0.1:4174/api/products`

To generate a one-time customer access link locally for an order:

```bash
node account.cjs link RT-XXXXXXXX
```

## Backups & Tests

```bash
node backup.cjs
npm test
```

`backup.cjs` writes a separate verified SQLite backup (`PRAGMA integrity_check` and `PRAGMA foreign_key_check`). Never commit backups, uploaded photos, or `.env` secrets.

## Production Environment Variables

In production (`gateway.cjs` behind an HTTPS reverse proxy), secrets are injected from the server environment and private `settings.json` / `smtp.json` (`0600`):

| Variable | Purpose |
| --- | --- |
| `SHOP_DB` | Absolute path to the SQLite database (standalone `connected.cjs`) |
| `SHOP_ORIGIN` | Public HTTPS origin without trailing slash (e.g. `https://shop.recytech.me`) |
| `SHOP_PORT` | Local listen port (`4175` default) |
| `SHOP_MODE` | `test` or `live` |
| `STRIPE_SECRET_KEY` | Stripe secret key (`sk_live_...` or `sk_test_...`) |
| `STRIPE_PUBLISHABLE_KEY` | Stripe publishable key (`pk_live_...` or `pk_test_...`) for Embedded Checkout |
| `STRIPE_V2_WEBHOOK_SECRET` | Webhook secret (`whsec_...`) for `POST /api/stripe/webhook` (`checkout.session.completed`) |
| `SATTLEME_INTEGRATION_KEY` | sattle.me merchant integration key (`sattleme_ck_...`) for Bitcoin payments |
| `ASSOCIATION_DOCUMENTS_PATH` | Directory containing private association PDFs (`committee/`, `general-meeting/`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Outgoing SMTP relay (TLS / STARTTLS) |
| `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL` | SMTP credentials and sender address |

## Production Email & Documents

- **SMTP:** Superadmins can test and update SMTP settings in `/admin` → **Paramètres → Messagerie**. Saved settings are written to private `smtp.json` (`0600`) and take effect immediately.
- **Order Emails:** Confirmation and payment emails are rendered as responsive HTML + plain-text (`email-layout.cjs`) with item summaries, bank transfer details when applicable, and a direct order tracking link.
- **PDF Documents:** Invoices, delivery slips, and shipping labels are generated on demand by `paper.cjs` using bundled static DM Sans and Bricolage Grotesque fonts (`backend/fonts/`).
