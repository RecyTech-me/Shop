const { check } = require('./db.cjs')
const { configurationAxes } = require('../front/shop/configuration.js')
const { quoteDelivery } = require('../front/shared/shipping.js')
const { categories, products: samples } = require('../front/shared/fixtures.js')
const day = (ms) => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(ms)
// Only expose the legacy public specification rows. Other fields include private staff notes.
function attachSpecs(db, products) {
  legacySpecs(db, products)
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='product_specs'"))
    for (const row of db.all(
      'SELECT p.slug,s.specs FROM product_specs s JOIN products p ON p.id=s.product',
    )) {
      const product = products.get(row.slug)
      if (product) product.specs = JSON.parse(row.specs)
    }
}

function legacySpecs(db, products) {
  if (!db.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='legacy_records'")) return
  const rows = db.all(`SELECT p.slug, json_extract(r.data,'$.info_rows_json') AS specs
    FROM products p JOIN legacy_records r ON r.kind='products' AND r.id=CAST(p.id AS TEXT)
`)
  for (const row of rows) {
    const product = products.get(row.slug)
    if (!product || !row.specs) continue
    let entries
    try {
      entries = JSON.parse(row.specs)
    } catch {
      continue
    }
    if (!Array.isArray(entries)) continue
    const specs = new Map()
    for (const entry of entries) {
      if (typeof entry?.label !== 'string' || typeof entry.value !== 'string') continue
      const label = entry.label.trim(),
        value = entry.value.trim()
      // The active variant supplies the weight, including any optional cable.
      if (label && value && !/^poids$/i.test(label) && !specs.has(label)) specs.set(label, value)
    }
    product.specs = [...specs]
  }
}

function catalog(db, withSpecs = false) {
  const active = db.one("SELECT 1 FROM sqlite_master WHERE name='archived_options'")
    ? ' AND NOT EXISTS(SELECT 1 FROM archived_options WHERE variant=v.id)'
    : ''
  const rows = db.all(`SELECT p.*,v.id vid,v.code,v.cents,v.grams,v.label config,
 (SELECT count(*) FROM available WHERE variant=v.id) stock
 FROM products p JOIN variants v ON v.product=p.id WHERE p.published${active} ORDER BY p.id,v.id`)
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='shared_stock'")) {
    const pools = new Map(db.all('SELECT * FROM shared_stock').map((x) => [x.variant, x.pool]))
    const counts = new Map(rows.map((v) => [v.vid, v.stock]))
    const cables = new Set(db.all('SELECT product FROM cable_options').map((x) => x.product))
    for (const v of rows) {
      v.pool = pools.get(v.vid)
      v.cableVariant = cables.has(v.id)
      if (v.pool) v.stock = counts.get(v.pool)
    }
  }
  const variants = new Map(rows.map((v) => [v.vid, v]))
  const products = new Map()
  for (const v of rows) {
    if (!products.has(v.slug)) products.set(v.slug, { ...v, variants: [] })
    products.get(v.slug).variants.push(v)
    v.parts = []
  }
  for (const { pack, part, qty } of db.all('SELECT * FROM components')) {
    if (!variants.has(pack)) continue
    const model = variants.get(pack),
      item = variants.get(part)
    if (!item || item.pack) {
      model.invalid = true
      continue
    }
    model.parts.push({ item, qty })
  }
  for (const v of rows)
    if (v.pack)
      v.stock =
        v.invalid || !v.parts.length
          ? 0
          : Math.min(...v.parts.map(({ item, qty }) => Math.floor(item.stock / qty)))
  for (const [slug, p] of products)
    if (p.pack && p.variants.some((v) => v.invalid || !v.parts.length)) products.delete(slug)
  if (db.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_photos'"))
    for (const row of db.all(`SELECT p.slug, f.product, f.position FROM product_photos f
      JOIN products p ON p.id=f.product JOIN legacy_media m ON f.url=m.url
      WHERE p.published AND m.sha256 IS NOT NULL ORDER BY f.position`)) {
      const item = products.get(row.slug)
      if (item) (item.photos ??= []).push('/api/photos/' + row.product + '/' + row.position)
    }
  // The migrated pool only records the total, not the count of each condition/battery combination.
  for (const product of products.values()) {
    if (
      product.variants.some((v) => v.pool && !v.cableVariant) &&
      configurationAxes(product.variants.map((v) => ({ name: v.config })))
    ) {
      for (const v of product.variants) if (v.pool && !v.cableVariant) v.orderLimit = 1
    }
  }
  if (withSpecs) attachSpecs(db, products)
  const addonRows = db.one("SELECT 1 FROM sqlite_master WHERE name='product_addons'")
    ? new Map(
        db
          .all('SELECT product,addons FROM product_addons')
          .map((x) => [x.product, JSON.parse(x.addons)]),
      )
    : new Map()
  const withOptions = db.one("SELECT 1 FROM sqlite_master WHERE name='product_options'")
    ? new Set(db.all('SELECT product FROM product_options').map((x) => x.product))
    : new Set()
  for (const product of products.values()) {
    if (withOptions.has(product.id) && product.variants.length > 1) {
      const stocked = product.variants.filter((v) => v.stock > 0)
      if (stocked.length) product.variants = stocked
    }
    if (addonRows.has(product.id)) product.addons = addonRows.get(product.id)
    else if (
      !product.pack &&
      !product.variants[0]?.cableVariant &&
      [3, 5].includes(product.category)
    )
      product.addons = [{ label: 'Câble vidéo', cents: 500 }]
    else product.addons = []
  }
  const featured = db.one("SELECT 1 FROM sqlite_master WHERE name='featured_products'")
    ? new Set(db.all('SELECT product FROM featured_products').map((x) => x.product))
    : new Set()
  for (const product of products.values()) product.featured = featured.has(product.id)
  if (!featured.size) return products
  return new Map(
    [...products.entries()].sort(([, a], [, b]) => Number(b.featured) - Number(a.featured)),
  )
}

function landing(db, origin) {
  return [...catalog(db, true).values()].map((p) => {
    const available = p.variants.filter((v) => v.stock > 0)
    const prices = (available.length ? available : p.variants).map((v) => v.cents)
    const min = (Math.min(...prices) / 100).toFixed(2),
      max = (Math.max(...prices) / 100).toFixed(2)
    const stock = p.variants.reduce((n, v) => n + (v.pool && v.pool !== v.vid ? 0 : v.stock), 0)
    const category = categories[p.category][0]
    return {
      id: p.id,
      slug: p.slug,
      type: p.pack ? 'pack' : 'product',
      name: p.name,
      short_description: p.label,
      description: p.description,
      specs: p.specs || [],
      price: min,
      regular_price: min,
      price_html: min === max ? '' : 'Dès ' + min + ' CHF',
      price_range: min === max ? null : { min_price: min, max_price: max },
      currency: 'CHF',
      categories: [
        { id: category, name: category, slug: category.toLowerCase().replaceAll(' ', '-') },
      ],
      bundle_items: p.variants[0].parts.map(({ item, qty }) => ({
        product_id: item.id,
        slug: item.slug,
        name: item.name,
        quantity: qty,
        selected_options: item.code === 'base' ? [] : [item.config],
      })),
      featured: !!p.featured,
      stock_quantity: stock,
      stock_status: stock ? 'instock' : 'outofstock',
      status: 'publish',
      permalink: origin + '/products/' + p.slug,
      images: p.photos
        ? p.photos.map((url, position) => ({
            id: p.id + '-' + position,
            src: origin + url,
            alt: p.name,
            position,
          }))
        : [
            {
              id: p.id + '-0',
              src:
                origin +
                '/assets/' +
                (samples.some((row) => row[6] === p.slug) ? p.slug + '.webp' : 'logo-footer.svg'),
              alt: p.name,
              position: 0,
            },
          ],
    }
  })
}

function promotion(db, code, lines) {
  if (!code) return 0
  const row = db.one('SELECT rules FROM promotions WHERE code=?', code)
  check(row, 'Code inconnu.')
  const c = JSON.parse(row.rules),
    date = day(db.now())
  const uses = db.one('SELECT count(*) n FROM orders WHERE promo=? AND cancelled=0', code).n
  check(
    c.enabled &&
      (!c.limit || uses + (c.uses ?? 0) < c.limit) &&
      (!c.start || date >= c.start) &&
      (!c.end || date <= c.end),
    'Code indisponible.',
    409,
  )
  const eligible = lines
    .filter(
      ({ v }) =>
        !c.exclude.includes(v.slug) &&
        (['all', 'except'].includes(c.scope) ||
          c.include.includes(c.scope === 'categories' ? String(v.category) : v.slug)),
    )
    .reduce((sum, l) => sum + l.amount, 0)
  check(eligible > 0 && eligible >= c.minimum, 'Code non applicable.')
  return c.kind === 'fixed'
    ? Math.min(eligible, c.amount)
    : Math.round((eligible * c.amount) / 10000)
}

function totals(subtotal, discount, fee, method, pickup, rules = {}) {
  check(
    ['cash', 'card', 'transfer', 'bitcoin'].includes(method) &&
      (method !== 'cash' || pickup) &&
      rules[method] !== false,
    'Mode de paiement indisponible.',
  )
  const net = subtotal - discount
  const saving = ['cash', 'bitcoin'].includes(method)
    ? Math.round((net * Math.round((rules[method + 'Rate'] ?? 10) * 100)) / 10000)
    : 0
  return { subtotal, discount, fee, saving, total: net - saving + fee }
}

function quote(db, input) {
  check(
    Array.isArray(input.lines) &&
      input.lines.length >= 1 &&
      input.lines.length <= 100 &&
      typeof input.pickup === 'boolean',
  )
  const products = catalog(db),
    used = new Map(),
    perVariant = new Map(),
    keys = new Set()
  const lines = input.lines.map((l) => {
    check(
      l &&
        Number.isSafeInteger(l.quantity) &&
        l.quantity >= 1 &&
        l.quantity <= 999 &&
        (l.accessory === undefined || typeof l.accessory === 'boolean') &&
        (l.addons === undefined || Array.isArray(l.addons)),
    )
    const product = products.get(l.product)
    const v = product?.variants.find((v) => v.code === l.variant)
    check(v && v.stock >= l.quantity, 'Article indisponible.', 409)
    let selectedAddons = []
    let addon = 0
    if (Array.isArray(l.addons)) {
      const allowed = new Map((product.addons || []).map((a) => [a.label.toLowerCase(), a]))
      const picked = new Set()
      for (const raw of l.addons) {
        check(
          typeof raw === 'string' && raw.trim().length > 0 && raw.length <= 80,
          'Option indisponible.',
        )
        const key = raw.trim().toLowerCase()
        check(allowed.has(key) && !picked.has(key), 'Option indisponible.')
        picked.add(key)
        selectedAddons.push(allowed.get(key))
      }
      addon = selectedAddons.reduce((sum, a) => sum + a.cents, 0) * l.quantity
    } else if (l.accessory) {
      check(!v.cableVariant && [3, 5].includes(v.category), 'Option indisponible.')
      selectedAddons = [{ label: 'Câble vidéo', cents: 500 }]
      addon = 500
    }
    const addonKey = selectedAddons
      .map((a) => a.label.toLowerCase())
      .sort()
      .join('|')
    const key = v.vid + '-' + addonKey
    check(!keys.has(key), 'Regroupez les lignes identiques.')
    keys.add(key)
    const hasCable = selectedAddons.some((a) => /c[aâ]ble/i.test(a.label))
    const parts = v.pack ? v.parts : [{ item: v, qty: 1 }]
    const weights = []
    for (const { item, qty } of parts) {
      if (item.orderLimit) {
        const count = (perVariant.get(item.vid) || 0) + qty * l.quantity
        check(
          count <= item.orderLimit,
          'Un seul exemplaire par configuration pour ce produit.',
          409,
        )
        perVariant.set(item.vid, count)
      }
      const n = (used.get(item.pool ?? item.vid) || 0) + qty * l.quantity
      check(n <= item.stock, 'Stock insuffisant pour cette combinaison.', 409)
      used.set(item.pool ?? item.vid, n)
      weights.push(...Array(qty).fill(item.grams))
    }
    return {
      v,
      quantity: l.quantity,
      accessory: hasCable,
      addons: selectedAddons,
      addon,
      amount: v.cents * l.quantity + addon,
      parts,
      weights,
    }
  })
  const rules = require('./shop-rules.cjs').rules(db)
  const shipping = input.pickup
    ? { parcels: [], fee: 0 }
    : quoteDelivery(lines, { ...rules, cable: 150 })
  check(shipping, 'Poids à vérifier.')
  const subtotal = lines.reduce((n, l) => n + l.amount, 0)
  check(input.code == null || (typeof input.code === 'string' && input.code.length <= 100))
  const code = input.code?.trim().toUpperCase() || null
  const discount = promotion(db, code, lines)
  return {
    lines,
    code,
    parcels: shipping.parcels.map((grams, index) => ({
      grams,
      ...(index >= shipping.estimatedFrom && { estimated: true }),
    })),
    ...totals(
      subtotal,
      discount,
      Math.round(shipping.fee * 100),
      input.method,
      input.pickup,
      rules,
    ),
  }
}
module.exports = { attachSpecs, catalog, landing, quote, totals, day }
