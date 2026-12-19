# RecyTech Shop V2 — Product and architecture brief

Status: discovery baseline, 2026-12-19. Product requirements below are confirmed unless marked proposed or open. No implementation or production deployment is authorized by this document alone.

## Objective and scope

Rebuild the entire storefront, administration and backend from a clean foundation. The existing shop is a functional reference and migration source, not a code template. The landing website remains independent. Prioritize customer UX, order self-service and reliable stock. Balance maintainability, security, performance and usability. Iterate on small validated slices; quality first, without unnecessary delay.

## Confirmed product decisions

- French-language shop; no multilingual support in current scope. Catalogue immediately visible, no large marketing hero. Branding closely follows the approved landing website, with commerce-specific layouts. Promotions are integrated discreetly.
- Prices shown as 50.00 CHF; display real available stock counts. Hide out-of-stock listings. Product comparisons deferred. Draft products can be stored without publication.
- A model has selectable configurations (e.g. RAM). Track each individual device by manufacturer service tag/serial when available, otherwise an internal identifier. Assign a specific available unit automatically when an order is placed. Generic accessories can use quantity-based inventory (proposed). Sell peripherals separately; video cables are optional add-ons; power cables are included.
- Bundles: availability derives from constituent products/configurations, not an independent stock counter (proposed). Receiving workflows, multiple stock locations and stock movement history are deferred.
- Guest checkout; secure order-access link by email; customer can revisit their order and retry/change payment method without creating a second order.
- Retain Stripe, Swiss Bitcoin Pay, bank transfer and cash for pickup. Reserve stock for one hour for online payment and seven days for bank transfer. Cash/pickup reservation rules remain open.
- Customers may edit personal/delivery details before preparation. They can cancel before preparation, including a refund workflow where already paid. Returns and warranty requests can be initiated from the order page. Refunds are executed outside the shop and recorded by authorized staff; cancellation is not proof of reimbursement.
- Shipping prices: up to 10 kg CHF 12.00; above 10 kg CHF 21.00. Automatically calculate multiple parcels for heavier orders. Maximum parcel weight, packing weights and oversize constraints remain open. Pickup arranged directly with the customer; no pickup location selector.
- Maintain existing automatic invoice and delivery document workflow; restyle with new brand. Administrators can edit email templates.
- Administration stays focused on commerce, with role-based authorization, admin-action audit trail, data export and roughly the existing dashboard metrics. Mobile usability is required but secondary to desktop; same manual sale flow on both.
- Admin authentication uses passwords only per decision. Strong password storage, secure session handling and login rate limiting remain mandatory. No public reviews UI; archive historical reviews instead of destroying data.
- Preserve all historical data, including orders, references, product IDs/slugs, images, documents and relevant settings. Never commit production data or secrets.

## Proposed technical baseline

- TypeScript + SvelteKit, server-rendered routes and progressive enhancement; one modular application rather than distributed services.
- SQLite with a new normalized relational schema, typed access/migrations (Drizzle proposed), integer minor currency units and transactional stock allocation. Reconsider a database server only for demonstrated operational requirements.
- Shared brand tokens, Bricolage Grotesque and DM Sans, restrained cream/green palette. Reference: approved RecyTech Brand Book v1.0 and recytech.me. Use actual photos and approved logo assets. Accessibility and responsive design are part of acceptance.
- Separate domain modules for catalogue, stock, cart, orders, payment attempts, fulfilment, after-sales, documents, mail and administration; do not create layers without a concrete responsibility.
- Preserve the landing page API contract: GET /api/products, GET /wp-json/wc/v3/products, existing field names/types/public image URLs, permalink behavior and suitable CORS/cache semantics. Verify using contract tests.
- Build tests around invariants instead of recreating legacy implementation details. Vitest and Playwright proposed. No real payment providers or live customer data in local development.

## Domain invariants

- A physical unit cannot be allocated to two active orders. Available stock is derived from unit state or generic quantity; never maintain independently editable duplicate counts.
- A bundle reserves its individual components in the same atomic transaction as the order. Failed allocation leaves no partial reservation.
- Orders, payment attempts and fulfilment states are independent. One order may have multiple payment attempts; retries must not double-charge or consume stock twice. Cancel/reconcile prior payment attempts before permitting an incompatible new attempt. Unknown provider outcomes require reconciliation, not blind release.
- Prices and purchased configurations are snapshotted at order creation. Server recalculates totals, delivery and changes. Shipping changes affecting paid totals require an explicit reconciliation workflow.
- Customer order access uses a scoped, revocable secure mechanism delivered by email; never rely on order number alone. Sensitive actions revalidate authorization.
- A paid cancellation opens a refund-required state until the external refund is confirmed. Do not automatically make a returned physical device available until its return is verified.
- Audit admin mutations with actor, timestamp, object and action; avoid storing credentials or unnecessary personal data in logs.

## Migration and release

Implement migration against a backup copy, preserve source identifiers and legacy order links where feasible, verify counts and monetary totals, identify conflicting or missing asset identifiers without inventing data, reconcile physical stock before release, and preserve original archive. No production database access, migration or deployment during initial iterations. Current `main` and `dev` are not modified. Work locally and on `v2`; visual approval precedes implementation of each public UI slice. Do not manually dispatch the inherited deploy workflow from v2.

## Iteration 1

1. Confirm technical stack and local tooling.
2. Establish independent v2 source tree; brand tokens, shared shell, navigation, and a catalogue with realistic test fixtures.
3. Propose desktop and mobile catalogue composition for visual approval: category navigation, search, sorting/filtering, card image, name, price, real stock count, discrete promotion presentation, clear empty states.
4. Implement the product listing only after visual direction is approved; add responsive and catalogue contract tests.
5. Move to product detail, cart, checkout, then order portal and back-office in separate iterations.

## Open decisions (resolve at the relevant iteration)

- Order edit cutoff and authorization rules for paid orders, delivery price adjustments, and reissuing documents.
- Reservation expiry for cash pickup and handling late bank transfers.
- Maximum parcel weight and packing algorithm; whether 10 kg is inclusive (proposed yes), parcel dimensions/oversize limitations, and actual packaging weights.
- Which historical links and credentials can be migrated safely without preserving unsafe behavior.
- Exact catalogue layout, filtering criteria and category ordering; first visual decision.
