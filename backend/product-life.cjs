const { check, digest } = require('./db.cjs')
const exists = (db, name) => db.one('SELECT 1 FROM sqlite_master WHERE name=?', name)

function annotate(db, items) {
  const variants = new Map()
  for (const p of items.values()) for (const v of p.variants) variants.set(v.id, p)
  for (const c of db.all('SELECT * FROM components ORDER BY pack,part'))
    (variants.get(c.pack).parts ??= []).push({ part: c.part, qty: c.qty })
  if (exists(db, 'archived_options'))
    for (const { variant } of db.all('SELECT variant FROM archived_options'))
      variants.get(variant).variants.find((v) => v.id === variant).archived = true
  if (exists(db, 'archived_products'))
    for (const { product } of db.all('SELECT product FROM archived_products'))
      items.get(product).archived = true
  if (exists(db, 'featured_products'))
    for (const { product } of db.all('SELECT product FROM featured_products'))
      if (items.has(product)) items.get(product).featured = true
  if (exists(db, 'product_addons'))
    for (const { product, addons } of db.all('SELECT product,addons FROM product_addons'))
      if (items.has(product)) items.get(product).addons = JSON.parse(addons)
  if (exists(db, 'product_photos'))
    for (const photo of db.all('SELECT * FROM product_photos ORDER BY position'))
      (items.get(photo.product).gallery ??= []).push({
        position: photo.position,
        key: digest(photo.url),
      })
}

function compose(db, id, parts) {
  check(
    Array.isArray(parts) && parts.length > 0 && parts.length <= 50,
    'Choisissez les composants du pack.',
  )
  const pack = db.one('SELECT id FROM variants WHERE product=?', id).id
  const used = new Set()
  db.run('DELETE FROM components WHERE pack=?', pack)
  for (const c of parts) {
    check(
      Number.isSafeInteger(c?.part) &&
        Number.isSafeInteger(c.qty) &&
        c.qty >= 1 &&
        c.qty <= 99 &&
        db.one(
          'SELECT 1 FROM variants v JOIN products p ON p.id=v.product WHERE v.id=? AND NOT p.pack',
          c.part,
        ),
      'Composant invalide.',
    )
    const pool =
      exists(db, 'shared_stock') &&
      db.one('SELECT pool FROM shared_stock WHERE variant=?', c.part)?.pool
    check(!used.has(pool || c.part), 'Stock déjà utilisé dans le pack.')
    used.add(pool || c.part)
    db.run('INSERT INTO components(pack,part,qty) VALUES(?,?,?)', pack, c.part, c.qty)
  }
}

function gallery(db, id, positions) {
  check(Array.isArray(positions))
  const rows = new Map(
    db
      .all('SELECT * FROM product_photos WHERE product=? ORDER BY position', id)
      .map((r) => [r.position, r.url]),
  )
  if (JSON.stringify(positions) === JSON.stringify([...rows.keys()])) return
  check(
    new Set(positions).size === positions.length && positions.every((n) => rows.has(n)),
    'Galerie invalide.',
  )
  db.run('DELETE FROM product_photos WHERE product=?', id)
  positions.forEach((key, i) =>
    db.run('INSERT INTO product_photos VALUES(?,?,?)', id, i, rows.get(key)),
  )
}

function lifecycle(db, actor, input) {
  const p = require('./products.cjs')
    .productList(db)
    .find((p) => p.id === input.id)
  check(p && p.revision === input.revision, 'Fiche modifiée. Actualisez.', 409)
  db.run(
    'CREATE TABLE IF NOT EXISTS archived_products(product INTEGER PRIMARY KEY REFERENCES products) STRICT',
  )
  const linked = (id) =>
    db.one(
      'SELECT 1 FROM units WHERE variant=? UNION ALL SELECT 1 FROM lines WHERE variant=? UNION ALL SELECT 1 FROM components WHERE part=?',
      id,
      id,
      id,
    ) ||
    (exists(db, 'shared_stock') &&
      db.one('SELECT 1 FROM shared_stock WHERE variant=? OR pool=?', id, id)) ||
    (exists(db, 'rental_slots') &&
      db.one('SELECT 1 FROM rental_slots s JOIN units u ON u.id=s.unit WHERE u.variant=?', id))
  const rentedVariant = (id) =>
    (exists(db, 'rental_modes') &&
      db.one(
        "SELECT 1 FROM rental_modes m JOIN units u ON u.id=m.unit WHERE u.variant=? AND m.mode<>'sale'",
        id,
      )) ||
    (exists(db, 'rental_slots') &&
      db.one(
        "SELECT 1 FROM rental_slots s JOIN units u ON u.id=s.unit WHERE u.variant=? AND s.state<>'done'",
        id,
      ))
  if (['archive-option', 'restore-option'].includes(input.action)) {
    const v = p.variants.find((x) => x.id === input.variant)
    check(v && !p.pack)
    db.run(
      'CREATE TABLE IF NOT EXISTS archived_options(variant INTEGER PRIMARY KEY REFERENCES variants) STRICT',
    )
    if (input.action === 'archive-option') {
      check(
        !v.archived &&
          p.variants.filter((x) => !x.archived).length > 1 &&
          !db.one('SELECT 1 FROM components WHERE part=?', v.id) &&
          !db.one('SELECT 1 FROM available WHERE variant=?', v.id) &&
          !rentedVariant(v.id) &&
          !(
            exists(db, 'shared_stock') &&
            db.one('SELECT 1 FROM shared_stock WHERE variant=? OR pool=?', v.id, v.id)
          ),
        'Gardez une configuration active et déplacez d’abord le stock, les locations ou les composants.',
      )
      db.run('INSERT INTO archived_options VALUES(?)', v.id)
    } else check(db.run('DELETE FROM archived_options WHERE variant=?', v.id).changes)
  } else if (input.action === 'archive') {
    check(
      !p.archived && !p.variants.some((v) => db.one('SELECT 1 FROM components WHERE part=?', v.id)),
      'Ce produit est utilisé dans un pack.',
    )
    check(
      !exists(db, 'rental_slots') ||
        !db.one(
          "SELECT 1 FROM rental_slots s JOIN units u ON u.id=s.unit JOIN variants v ON v.id=u.variant WHERE v.product=? AND s.state<>'done'",
          p.id,
        ),
      'Des exemplaires de ce produit sont actuellement réservés ou en location.',
      409,
    )
    db.run('UPDATE products SET published=0 WHERE id=?', p.id)
    db.run('INSERT INTO archived_products VALUES(?)', p.id)
  } else if (input.action === 'restore') {
    check(db.run('DELETE FROM archived_products WHERE product=?', p.id).changes)
  } else {
    check(
      !p.published &&
        !(
          exists(db, 'legacy_records') &&
          db.one("SELECT 1 FROM legacy_records WHERE kind='products' AND id=?", String(p.id))
        ),
      'Seuls les brouillons sans historique sont supprimables.',
    )
    if (input.action === 'delete-option') {
      check(
        p.variants.some((v) => v.id !== input.variant && !v.archived) &&
          p.variants.some((v) => v.id === input.variant) &&
          !linked(input.variant),
        'Configuration utilisée.',
      )
      if (exists(db, 'archived_options'))
        db.run('DELETE FROM archived_options WHERE variant=?', input.variant)
      db.run('DELETE FROM variants WHERE id=?', input.variant)
    } else {
      check(
        input.action === 'delete' && p.variants.every((v) => !linked(v.id)),
        'Historique ou stock existant. Archivez la fiche.',
      )
      db.run('DELETE FROM components WHERE pack IN (SELECT id FROM variants WHERE product=?)', p.id)
      for (const table of [
        'product_photos',
        'archived_products',
        'featured_products',
        'product_addons',
        'product_specs',
        'product_tags',
      ])
        if (exists(db, table)) db.run('DELETE FROM ' + table + ' WHERE product=?', p.id)
      if (exists(db, 'archived_options'))
        db.run(
          'DELETE FROM archived_options WHERE variant IN (SELECT id FROM variants WHERE product=?)',
          p.id,
        )
      db.run('DELETE FROM variants WHERE product=?', p.id)
      db.run('DELETE FROM products WHERE id=?', p.id)
    }
  }
  db.event(actor, input.action, p.slug)
}
module.exports = { annotate, compose, gallery, lifecycle }
