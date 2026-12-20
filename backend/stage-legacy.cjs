// Offline rehearsal only. Never open the live database or the V2 sandbox.
const { DatabaseSync } = require('node:sqlite')
const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { categories } = require('../front/shared/fixtures.js')

function stage(source, { staff = false, resume = false } = {}) {
  const file = fs.realpathSync(source)
  const old = new DatabaseSync(file, { readOnly: true, allowExtension: false })
  let db, dir
  try {
    old.exec('PRAGMA trusted_schema=OFF; BEGIN')
    assert.equal(old.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    assert.equal(old.prepare('PRAGMA foreign_key_check').all().length, 0)
    dir = fs.mkdtempSync(path.join(path.dirname(file), 'rehearsal-'))
    db = new DatabaseSync(path.join(dir, 'stage.sqlite'))
    db.exec('PRAGMA foreign_keys=ON; BEGIN IMMEDIATE')
    db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'))
    db.exec(`
      CREATE TABLE legacy_stock(product INTEGER PRIMARY KEY REFERENCES products,
        inventory INTEGER, published INTEGER, category TEXT, categories_json TEXT,
        image_url TEXT, gallery TEXT, options TEXT, configurations TEXT, info TEXT) STRICT;
      CREATE TABLE legacy_variants(variant INTEGER PRIMARY KEY REFERENCES variants,
        quantity INTEGER, tags TEXT) STRICT;
      CREATE TABLE legacy_orders(id INTEGER PRIMARY KEY, ref TEXT UNIQUE NOT NULL,
        old_ref TEXT, status TEXT, provider TEXT, amount INTEGER, currency TEXT, created TEXT) STRICT;
      CREATE TABLE legacy_lines(sale INTEGER REFERENCES legacy_orders, position INTEGER,
        source_product INTEGER, product INTEGER REFERENCES products, name TEXT, options TEXT,
        quantity INTEGER, unit INTEGER, amount INTEGER, PRIMARY KEY(sale,position)) STRICT;
    `)
    const names = new Map([
      ['Laptop', 'Ordinateurs portables'],
      ['Ordinateur fixe', 'Ordinateurs fixes'],
      ['Écran', 'Écrans'],
      ['Périphérique', 'Périphériques'],
      ['Vidéoprojecteur', 'Vidéoprojecteurs'],
    ])
    const products = old.prepare('SELECT * FROM products ORDER BY id').all()
    const ids = new Set(products.map((p) => p.id))
    const insert = (table, ...values) =>
      db.prepare(`INSERT INTO ${table} VALUES(${values.map(() => '?').join(',')})`).run(...values)
    for (const p of products) {
      const category = categories.findIndex(([label]) => label === names.get(p.category))
      assert(
        category > 0 && p.currency === 'CHF' && p.product_kind === 'product',
        'Produit non pris en charge : ' + p.id,
      )
      insert('products', p.id, p.slug, p.name, category, p.short_description, p.description, 0, 0)
      insert(
        'legacy_stock',
        p.id,
        p.inventory,
        p.published,
        p.category,
        p.categories_json,
        p.image_url,
        p.image_gallery_json,
        p.option_groups_json,
        p.valid_configurations_json,
        p.info_rows_json,
      )
      const configs = JSON.parse(p.valid_configurations_json)
      // A cable is a checkout option, never a second pool of screens.
      const cable =
        configs.length &&
        configs.every((v) => v.selections.length === 1 && v.selections[0].name === 'Câble vidéo')
      const variants =
        cable || !configs.length
          ? [{ selections: [], quantity: p.inventory, service_tags: [] }]
          : configs
      for (const [i, v] of variants.entries()) {
        const label = v.selections.map((s) => s.name + ' : ' + s.value).join(' · ')
        const { lastInsertRowid } = insert(
          'variants',
          null,
          p.id,
          label ? 'legacy-' + (i + 1) : 'base',
          label || 'Configuration standard',
          v.price_cents ?? p.price_cents,
          0,
        )
        insert('legacy_variants', lastInsertRowid, v.quantity, JSON.stringify(v.service_tags))
      }
    }
    for (const o of old.prepare('SELECT * FROM orders ORDER BY id').iterate()) {
      assert.equal(o.currency, 'CHF')
      insert(
        'legacy_orders',
        o.id,
        o.order_number,
        o.legacy_order_number,
        o.status,
        o.provider,
        o.amount_cents,
        o.currency,
        o.created_at,
      )
      for (const [i, l] of JSON.parse(o.items_json).entries()) {
        insert(
          'legacy_lines',
          o.id,
          i,
          l.product_id ?? null,
          ids.has(l.product_id) ? l.product_id : null,
          l.name ?? null,
          JSON.stringify(l.selected_options ?? null),
          l.quantity,
          l.unit_price_cents,
          l.line_total_cents,
        )
      }
    }
    require('./legacy-details.cjs').details(old, db, path.dirname(file), insert)
    const counts = db
      .prepare(
        `SELECT count(*) orders, sum(amount) cents,
      (SELECT count(*) FROM legacy_lines) lines FROM legacy_orders`,
      )
      .get()
    assert.deepEqual(
      counts,
      old
        .prepare(
          'SELECT count(*) orders,sum(amount_cents) cents,coalesce(sum(json_array_length(items_json)),0) lines FROM orders',
        )
        .get(),
    )
    assert.equal(db.prepare('SELECT count(*) n FROM products').get().n, products.length)
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0)
    assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok')
    db.exec('COMMIT')
    if (staff || resume) {
      db.close()
      db = null
      const target = require('./db.cjs').database(path.join(dir, 'stage.sqlite'))
      try {
        if (staff) require('./identities.cjs').importStaff(target, file)
        if (resume) require('./resume-stock.cjs').resumeStock(target)
      } finally {
        target.close()
      }
    }
    return { dir, products: products.length, ...counts }
  } catch (error) {
    if (db) db.close()
    db = null
    if (dir) fs.rmSync(dir, { recursive: true, force: true })
    throw error
  } finally {
    db?.close()
    old.close()
  }
}
if (require.main === module) {
  process.umask(0o077)
  console.log(
    stage(process.argv[2], {
      staff: process.argv.includes('--staff'),
      resume: process.argv.includes('--resume-stock'),
    }),
  )
}
module.exports = { stage }
