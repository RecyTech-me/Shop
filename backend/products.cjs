const { check, digest } = require('./db.cjs')
const { text } = require('./orders.cjs')
const { categories } = require('../front/shared/fixtures.js')

function productList(db) {
  const items = new Map()
  for (const row of db.all('SELECT * FROM products WHERE id!=-1 ORDER BY id DESC'))
    items.set(row.id, { ...row, variants: [] })
  for (const v of db.all('SELECT * FROM variants WHERE id!=-1 ORDER BY id'))
    items.get(v.product).variants.push(v)
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='catalog_tags'"))
    for (const { product, tag } of db.all('SELECT product,tag FROM product_tags ORDER BY tag'))
      (items.get(product).tags ??= []).push(tag)
  require('./product-life.cjs').annotate(db, items)
  require('./catalog.cjs').attachSpecs(
    db,
    new Map([...items.values()].map((item) => [item.slug, item])),
  )
  const { loadOptions } = require('./options.cjs')
  return [...items.values()].map((item) => {
    const withOptions = {
      ...item,
      options: item.pack ? [] : loadOptions(db, item.id, item.variants),
      baseCents: item.variants[0]?.cents ?? 0,
    }
    return { ...withOptions, revision: digest(JSON.stringify(withOptions)) }
  })
}

// Called inside the admin transaction. Never remove or reassign a variant referenced by orders.
function saveProduct(db, actor, input) {
  const current = input.id == null ? null : productList(db).find((p) => p.id === input.id)
  check(current !== undefined, 'Produit introuvable.', 404)
  if (current)
    check(current.revision === input.revision, 'Fiche modifiée ailleurs. Actualisez.', 409)
  const pack = current ? !!current.pack : input.category === categories.length - 1
  check(!current?.archived || !input.published, 'Restaurez la fiche avant publication.')
  const name = text(input.name, 120)
  const label = text(input.label, 320)
  const description = text(input.description, 3000)
  const { variants, published, grams } = input
  check(typeof published === 'boolean')
  check(
    pack ? grams === 0 : Number.isInteger(grams) && grams >= 0 && grams <= 29000,
    'Poids hors limites (0 à 29 000 g).',
  )
  const existing = current?.variants || []
  const simplified = variants === undefined && input.baseCents !== undefined
  let rows = []
  if (simplified) {
    check(
      Number.isSafeInteger(input.baseCents) && input.baseCents > 0 && input.baseCents <= 9999900,
      'Prix invalide.',
    )
  } else {
    check(
      Array.isArray(variants) &&
        variants.length >= Math.max(1, existing.length) &&
        variants.length <= (pack ? 1 : 50),
      'Configurations invalides.',
    )
    const codes = new Set()
    const labels = new Set()
    rows = variants.map((v, index) => {
      check(
        v && Number.isSafeInteger(v.cents) && v.cents > 0 && v.cents <= 9999900,
        'Prix invalide.',
      )
      const code = text(v.code, 40)
      const label = text(v.label, 100)
      check(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code) &&
          (!existing[index] || existing[index].code === code),
        'Code de configuration invalide.',
      )
      check(!codes.has(code) && !labels.has(label.toLowerCase()), 'Configuration en double.')
      codes.add(code)
      labels.add(label.toLowerCase())
      const weight = v.grams ?? grams
      check(
        pack ? weight === 0 : Number.isInteger(weight) && weight >= 0 && weight <= 29000,
        'Poids de configuration invalide.',
      )
      return { code, label, cents: v.cents, grams: weight }
    })
  }
  let id = current?.id
  if (current) {
    db.run(
      'UPDATE products SET name=?,label=?,description=?,published=? WHERE id=?',
      name,
      label,
      description,
      Number(published),
      id,
    )
  } else {
    const slug = text(input.slug, 80)
    check(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) && !Object.hasOwn(Object.prototype, slug),
      'Adresse invalide. Utilisez des lettres minuscules, chiffres et tirets.',
    )
    check(
      Number.isInteger(input.category) && input.category > 0 && input.category < categories.length,
    )
    check(!db.one('SELECT 1 FROM products WHERE slug=?', slug), 'Adresse déjà utilisée.', 409)
    id = db.run(
      'INSERT INTO products(slug,name,label,description,category,pack,published) VALUES(?,?,?,?,?,?,?)',
      slug,
      name,
      label,
      description,
      input.category,
      Number(pack),
      Number(published),
    ).lastInsertRowid
  }
  if (simplified) {
    if (!existing.length) {
      db.run(
        'INSERT INTO variants(product,code,label,cents,grams) VALUES(?,?,?,?,?)',
        id,
        'base',
        'Configuration standard',
        input.baseCents,
        grams,
      )
    } else {
      const prevBase = existing[0].cents
      for (const v of existing) {
        const nextCents = existing.length === 1 || v.cents === prevBase ? input.baseCents : v.cents
        db.run('UPDATE variants SET cents=?,grams=? WHERE id=?', nextCents, grams, v.id)
      }
    }
  } else {
    for (const [i, v] of rows.entries()) {
      if (existing[i])
        db.run(
          'UPDATE variants SET label=?,cents=?,grams=? WHERE id=?',
          v.label,
          v.cents,
          v.grams,
          existing[i].id,
        )
      else
        db.run(
          'INSERT INTO variants(product,code,label,cents,grams) VALUES(?,?,?,?,?)',
          id,
          v.code,
          v.label,
          v.cents,
          v.grams,
        )
    }
  }
  if (!pack && input.options !== undefined) {
    const opts = require('./options.cjs')
    opts.saveOptions(db, id, input.options)
    opts.pruneProductEmptyVariants(db, id)
  }
  if (pack && (!current || input.parts !== undefined))
    require('./product-life.cjs').compose(db, id, input.parts)
  if (input.gallery !== undefined) require('./product-life.cjs').gallery(db, id, input.gallery)
  if (input.tags !== undefined) {
    check(Array.isArray(input.tags) && input.tags.length <= 100)
    if (input.tags.length || current?.tags) {
      db.run('DELETE FROM product_tags WHERE product=?', id)
      for (const tag of input.tags) {
        check(
          db.one('SELECT 1 FROM catalog_tags WHERE tag=?', text(tag, 50)),
          'Catégorie introuvable.',
        )
        db.run('INSERT INTO product_tags VALUES(?,?)', id, tag)
      }
    }
  }
  if (input.specs !== undefined) {
    check(Array.isArray(input.specs) && input.specs.length <= 100)
    const used = new Set(['poids'])
    const specs = input.specs.map((row) => {
      check(Array.isArray(row))
      const label = text(row[0], 120),
        value = text(row[1], 1000)
      check(!used.has(label.toLowerCase()), 'Caractéristique en double ou poids déjà défini.')
      used.add(label.toLowerCase())
      return [label, value]
    })
    db.run(
      'CREATE TABLE IF NOT EXISTS product_specs(product INTEGER PRIMARY KEY REFERENCES products,specs TEXT NOT NULL) STRICT',
    )
    db.run('INSERT OR REPLACE INTO product_specs VALUES(?,?)', id, JSON.stringify(specs))
  }
  if (input.featured !== undefined) {
    check(typeof input.featured === 'boolean')
    db.run(
      'CREATE TABLE IF NOT EXISTS featured_products(product INTEGER PRIMARY KEY REFERENCES products) STRICT',
    )
    if (input.featured) db.run('INSERT OR IGNORE INTO featured_products VALUES(?)', id)
    else db.run('DELETE FROM featured_products WHERE product=?', id)
  }
  if (input.addons !== undefined) {
    check(Array.isArray(input.addons) && input.addons.length <= 20, 'Options invalides.')
    const seen = new Set()
    const addons = input.addons.map((row) => {
      check(row && typeof row === 'object')
      const label = text(row.label, 80)
      check(
        Number.isSafeInteger(row.cents) && row.cents >= 0 && row.cents <= 9999900,
        'Prix d’option invalide.',
      )
      check(!seen.has(label.toLowerCase()), 'Option en double.')
      seen.add(label.toLowerCase())
      return { label, cents: row.cents }
    })
    db.run(
      'CREATE TABLE IF NOT EXISTS product_addons(product INTEGER PRIMARY KEY REFERENCES products,addons TEXT NOT NULL CHECK(json_valid(addons))) STRICT',
    )
    db.run('INSERT OR REPLACE INTO product_addons VALUES(?,?)', id, JSON.stringify(addons))
  }
  db.event(actor, current ? 'edit-product' : 'create-product', id)
  if (published !== Boolean(current?.published))
    db.event(actor, published ? 'publish' : 'unpublish', id)
  return id
}

function addCategory(db, user, input) {
  const action = input.action || 'add'
  db.run('CREATE TABLE IF NOT EXISTS catalog_tags(tag TEXT PRIMARY KEY COLLATE NOCASE) STRICT')
  db.run(
    'CREATE TABLE IF NOT EXISTS product_tags(product INTEGER REFERENCES products,tag TEXT REFERENCES catalog_tags,PRIMARY KEY(product,tag)) STRICT',
  )
  if (action === 'delete') {
    const tag = text(input.tag, 50)
    db.run('DELETE FROM product_tags WHERE tag=?', tag)
    check(
      db.run('DELETE FROM catalog_tags WHERE tag=?', tag).changes,
      'Catégorie introuvable.',
      404,
    )
    db.event(user.name, 'delete-category', tag)
    return
  }
  if (action === 'rename') {
    const oldTag = text(input.tag, 50)
    const nextTag = text(input.next, 50)
    check(
      !categories.some(([name]) => name.toLowerCase() === nextTag.toLowerCase()),
      'Nom déjà utilisé par une catégorie principale.',
    )
    check(db.one('SELECT 1 FROM catalog_tags WHERE tag=?', oldTag), 'Catégorie introuvable.', 404)
    if (oldTag.toLowerCase() === nextTag.toLowerCase()) {
      db.run('UPDATE catalog_tags SET tag=? WHERE tag=?', nextTag, oldTag)
    } else {
      check(
        !db.one('SELECT 1 FROM catalog_tags WHERE tag=?', nextTag),
        'Catégorie déjà présente.',
        409,
      )
      db.run('INSERT INTO catalog_tags VALUES(?)', nextTag)
      db.run('UPDATE product_tags SET tag=? WHERE tag=?', nextTag, oldTag)
      db.run('DELETE FROM catalog_tags WHERE tag=?', oldTag)
    }
    db.event(user.name, 'rename-category', oldTag + ' → ' + nextTag)
    return
  }
  check(action === 'add', 'Action invalide.')
  const tag = text(input.tag, 50)
  check(
    !categories.some(([name]) => name.toLowerCase() === tag.toLowerCase()),
    'Catégorie déjà présente.',
  )
  check(
    db.run('INSERT OR IGNORE INTO catalog_tags VALUES(?)', tag).changes,
    'Catégorie déjà présente.',
  )
  db.event(user.name, 'category', tag)
}
module.exports = { addCategory, productList, saveProduct, categories }
