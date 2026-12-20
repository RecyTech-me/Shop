const { check, digest } = require('./db.cjs')
const { text } = require('./orders.cjs')
const { categories } = require('../front/shared/fixtures.js')

function productList(db) {
  const items = new Map()
  for (const row of db.all('SELECT * FROM products ORDER BY id DESC'))
    items.set(row.id, { ...row, variants: [] })
  for (const v of db.all('SELECT * FROM variants ORDER BY id')) items.get(v.product).variants.push(v)
  return [...items.values()].map((item) => ({ ...item, revision: digest(JSON.stringify(item)) }))
}

// Called inside the admin transaction. Never remove or reassign a variant referenced by orders.
function saveProduct(db, actor, input) {
  const current = input.id == null ? null : productList(db).find((p) => p.id === input.id)
  check(current !== undefined, 'Produit introuvable.', 404)
  if (current) check(current.revision === input.revision, 'Fiche modifiée ailleurs. Actualisez.', 409)
  const name = text(input.name, 120)
  const label = text(input.label, 320)
  const description = text(input.description, 3000)
  const { variants, published, grams } = input
  check(typeof published === 'boolean')
  check(
    current?.pack ? grams === 0 : Number.isInteger(grams) && grams > 0 && grams <= 29000,
    'Poids hors limites (1 à 29 000 g).',
  )
  const existing = current?.variants || []
  check(
    Array.isArray(variants) &&
      variants.length >= Math.max(1, existing.length) &&
      variants.length <= (current?.pack ? 1 : 50),
    'Configurations invalides.',
  )
  const codes = new Set()
  const labels = new Set()
  const rows = variants.map((v, index) => {
    check(v && Number.isSafeInteger(v.cents) && v.cents > 0 && v.cents <= 9999900, 'Prix invalide.')
    const code = text(v.code, 40)
    const label = text(v.label, 100)
    check(
      /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(code) && (!existing[index] || existing[index].code === code),
      'Code de configuration invalide.',
    )
    check(!codes.has(code) && !labels.has(label.toLowerCase()), 'Configuration en double.')
    codes.add(code)
    labels.add(label.toLowerCase())
    const weight = v.grams ?? grams
    check(
      current?.pack ? weight === 0 : Number.isInteger(weight) && weight > 0 && weight <= 29000,
      'Poids de configuration invalide.',
    )
    return { code, label, cents: v.cents, grams: weight }
  })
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
      Number.isInteger(input.category) && input.category > 0 && input.category < categories.length - 1,
    )
    check(!db.one('SELECT 1 FROM products WHERE slug=?', slug), 'Adresse déjà utilisée.', 409)
    id = db.run(
      'INSERT INTO products(slug,name,label,description,category,pack,published) VALUES(?,?,?,?,?,0,?)',
      slug,
      name,
      label,
      description,
      input.category,
      Number(published),
    ).lastInsertRowid
  }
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
  db.event(actor, current ? 'edit-product' : 'create-product', id)
  if (published !== Boolean(current?.published)) db.event(actor, published ? 'publish' : 'unpublish', id)
  return id
}
module.exports = { productList, saveProduct, categories }
