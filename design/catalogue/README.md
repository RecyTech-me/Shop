# Catalogue concept 01 — Open catalogue (revision 3)

Draft for visual approval only; this is not the Shop V2 application.

- `catalogue-v1-standalone.html`: offline responsive HTML concept, with embedded fonts, logo and product images. Search, categories, price filters and sorting operate on fixed demo data. Product pages and cart are interactive. Order tracking is a placeholder.
- `desktop.png` (1440 × 1080), `mobile.png` (390 × 1000) and `footer.png`: independent graphic compositions for visual review, not browser screenshots. They approximate the HTML layout.
- Revision 2: logo/cart-only header, no subtitle or campaign strip; Christmas pack as first product in the default catalogue ordering and a dedicated Packs category, pale green accents, yellow offer badge, normal product detail entry. Navigation links and slogan moved to footer. Price controls explicitly use a light color scheme and high-contrast input text.
- Product names, prices and stock are fixture values, not live data. The pack is a demonstration at 80.00 CHF with an illustrative 2 units. Its photo combines the existing mock component photos. Product imagery and stock must be replaced with verified assets/data for implementation.
- Typography, logo and palette are from the RecyTech Brand Book. Four columns on desktop, two on mobile, horizontally scrollable categories, visible prices and stock, no review block or large hero.
- JavaScript search, filters, categories and sorting tested against a DOM stub. Actual browser appearance/input interaction could not be verified in the sandbox.
- No order submission, migration or deployment.

- Sort control: custom light menu instead of the native select; keyboard navigation, Escape, selection and reset tested against a DOM stub.

- Footer revision: page-level sticky footer via flex layout, no separate reassurance banner; contact, useful links and commitments grouped in three responsive sections.

- Focus rings now use brand green, the filter reset is an outlined button, and footer commitments include small line icons.

- Catalogue and product prototypes now share the same navigable content. Entire cards are semantic links, including photo, name, price, and arrow. Catalogue file opens on listing; product file opens on example.

Revision 3 aligns card prices and stock, centers photos using measured framing boxes, and reserves 44 px touch targets on mobile. Only models with multiple available base prices show “Dès”. Reset in the price panel keeps search, sorting and category. Returning from a product restores the previous scroll position. Images that were already cropped at source remain incomplete.

Run `node test-storefront.cjs` in this directory with the adjacent product folder present. It uses a simulated DOM for both offline entry points. The mobile illustration and font measurements are separate visual checks, not browser tests.

A stable scrollbar gutter prevents page-width changes when the price panel expands. Page navigation uses a 170 ms fade and 5 px vertical entrance on the main region only, disabled with reduced motion.

The prototype can run offline. With a connection it requests higher-resolution images directly from shop.recytech.me using public asset URLs from the catalogue export. The original is used after decoding if it has a larger pixel area. Embedded fallbacks are capped at their native framing size. Bundle imagery upgrades when all four components load. Remote assets were not reachable in the build environment.
