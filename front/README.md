# RecyTech Shop V2 — Frontend

Zero-framework HTML, CSS, and vanilla JavaScript bundled by `build.cjs` into `front/dist/` (`index.{html,css,js}` and `admin.{html,css,js}`).

## Structure

- `shop/` — Public storefront views, catalog, cart, checkout, order tracking, and API adapter.
- `admin/` — Administration views, connected modules, and standalone preview adapters.
- `shared/` — Shared styles, pricing, shipping, promo, progress, and formatting utilities.
- `assets/` — WebP product imagery, SVG icons, and OFL-licensed WOFF2 fonts.
- `policy.cjs` & `serve.cjs` — Strict Content-Security-Policy and static/connected HTTP server.

## Local Preview & Tests

```sh
npm ci --ignore-scripts
node build.cjs --portable
node serve.cjs
```

Run tests from the repository root (`npm test -- browser` or `npm test -- admin`).
