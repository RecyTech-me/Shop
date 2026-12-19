# RecyTech Shop V2 — Product detail concept

Open `product-v1-standalone.html` directly as a self-contained offline prototype (default view: Dell OptiPlex 7060). The approved catalogue prototype is preserved separately.

- Responsive product detail, catalogue navigation with clickable cards, active price-filter styling, configurable RAM options, optional video cable, quantity control, selected-variant availability and calculated totals.
- Illustrative temporary cart supports adding/removing lines and recalculating totals. No checkout, payment, fulfilment, stock reservation or database interaction. Cart is cleared on page reload.
- Example 7060 options, prices and split stock (8 GB/50 CHF/8 units; 16 GB/65 CHF/5 units) and video cable (5 CHF) are provisional mock data, not verified offers. The pack and other products use existing catalogue fixtures. Detailed specifications for other products are intentionally incomplete pending the real product data. Existing images are catalogue reference crops, not production originals.
- Logical tests using a DOM stub passed for configuration, stock, accessory, quantity, cart add/remove and hash navigation. The actual desktop and mobile browser layout is yet to be checked.
- No production changes.

- Header divider restored; entire catalogue cards are semantic links. Both prototype entry points now offer the same navigation.

Selections are retained per product in memory. The specification follows the RAM selection. The purchase button shows a total only for multiple units. Continue shopping returns to the listing. Available quantities account for current cart lines. The example bundle consumes one 8 GB OptiPlex 7060, P2417H, KB522 and mouse. This composition is for testing only.

The prototype can run offline. With a connection it requests higher-resolution images directly from shop.recytech.me using public asset URLs from the catalogue export. The original is used after decoding if it has a larger pixel area. Embedded fallbacks are capped at their native framing size. Bundle imagery upgrades when all four components load. Remote assets were not reachable in the build environment.
