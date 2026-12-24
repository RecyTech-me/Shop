const crypto = require('node:crypto')
const { check } = require('./db.cjs')
const { text } = require('./orders.cjs')

function prepare(db) {
  db.run(
    'CREATE TABLE IF NOT EXISTS product_options(product INTEGER PRIMARY KEY REFERENCES products,options TEXT NOT NULL CHECK(json_valid(options))) STRICT',
  )
}

function extractFromVariants(variants) {
  const axes = new Map()
  for (const v of variants || []) {
    const raw = (v.label || '').trim()
    if (!raw || raw === 'Configuration standard') continue
    const parts = raw.split('·').map((s) => s.trim()).filter(Boolean)
    if (!parts.length || !parts.every((p) => p.includes(':'))) continue
    for (const part of parts) {
      const idx = part.indexOf(':')
      const name = part.slice(0, idx).trim()
      const value = part.slice(idx + 1).trim()
      if (!name || !value) continue
      const key = name.toLowerCase()
      if (!axes.has(key)) axes.set(key, { name, values: [] })
      const axis = axes.get(key)
      if (!axis.values.some((x) => x.toLowerCase() === value.toLowerCase())) axis.values.push(value)
    }
  }
  return [...axes.values()]
}

function loadOptions(db, productId, variants) {
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='product_options'")) {
    const row = db.one('SELECT options FROM product_options WHERE product=?', productId)
    if (row) return JSON.parse(row.options)
  }
  return extractFromVariants(variants)
}

function validateOptions(raw) {
  check(Array.isArray(raw) && raw.length <= 8, 'Maximum de 8 groupes d’options.')
  const seenNames = new Set()
  return raw.map((group) => {
    check(group && typeof group === 'object', 'Option invalide.')
    const name = text(group.name, 40)
    check(name && !/[·:]/.test(name), 'Nom d’option invalide (évitez : et ·).')
    check(!seenNames.has(name.toLowerCase()), 'Groupe d’option en double : ' + name)
    seenNames.add(name.toLowerCase())
    check(
      Array.isArray(group.values) && group.values.length >= 1 && group.values.length <= 30,
      'Ajoutez au moins une valeur pour « ' + name + ' ».',
    )
    const seenVals = new Set()
    const values = group.values.map((v) => {
      const val = text(v, 50)
      check(val && !/[·:]/.test(val), 'Valeur d’option invalide (évitez : et ·).')
      check(!seenVals.has(val.toLowerCase()), 'Valeur en double dans « ' + name + ' ».')
      seenVals.add(val.toLowerCase())
      return val
    })
    return { name, values }
  })
}

function saveOptions(db, productId, raw) {
  const clean = validateOptions(raw)
  prepare(db)
  db.run('INSERT OR REPLACE INTO product_options VALUES(?,?)', productId, JSON.stringify(clean))
  return clean
}

function resolveOrCreateVariant(db, productId, choices, centsOverride) {
  const product = db.one('SELECT id,pack FROM products WHERE id=? AND id!=-1', productId)
  check(product && !product.pack, 'Produit introuvable.', 404)
  const existingVariants = db.all('SELECT * FROM variants WHERE product=? ORDER BY id', productId)
  const options = loadOptions(db, productId, existingVariants)
  let label = 'Configuration standard'
  if (options.length) {
    check(choices && typeof choices === 'object' && !Array.isArray(choices), 'Choisissez les options.')
    const parts = []
    for (const opt of options) {
      const picked = typeof choices[opt.name] === 'string' ? choices[opt.name].trim() : ''
      if (!picked) continue
      const match = opt.values.find((v) => v.toLowerCase() === picked.toLowerCase())
      check(match, 'Valeur invalide pour « ' + opt.name + ' ».')
      parts.push(opt.name + ' : ' + match)
    }
    label = parts.length ? parts.join(' · ') : 'Configuration standard'
    check(label.length <= 160, 'Configuration trop longue.')
  }
  const found = existingVariants.find((v) => v.label.toLowerCase() === label.toLowerCase())
  if (found) return found
  const base = existingVariants[0]
  const cents =
    centsOverride !== undefined && centsOverride !== null ? centsOverride : (base?.cents ?? 100)
  check(Number.isSafeInteger(cents) && cents > 0 && cents <= 9999900, 'Prix invalide.')
  const grams = base?.grams ?? 0
  const code = 'opt-' + crypto.randomUUID().slice(0, 12)
  const id = db.run(
    'INSERT INTO variants(product,code,label,cents,grams) VALUES(?,?,?,?,?)',
    productId,
    code,
    label,
    cents,
    grams,
  ).lastInsertRowid
  return db.one('SELECT * FROM variants WHERE id=?', id)
}

function pruneEmptyVariant(db, variantId) {
  const row = db.one('SELECT id,product FROM variants WHERE id=? AND id!=-1', variantId)
  if (!row) return false
  if (db.one('SELECT count(*) n FROM variants WHERE product=?', row.product).n <= 1) return false
  if (db.one('SELECT 1 FROM units WHERE variant=?', variantId)) return false
  if (db.one('SELECT 1 FROM lines WHERE variant=?', variantId)) return false
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='bundle_parts'") && db.one('SELECT 1 FROM bundle_parts WHERE part=?', variantId))
    return false
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='shared_stock'") && db.one('SELECT 1 FROM shared_stock WHERE variant=? OR pool=?', variantId, variantId))
    return false
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='archived_options'"))
    db.run('DELETE FROM archived_options WHERE variant=?', variantId)
  return db.run('DELETE FROM variants WHERE id=?', variantId).changes === 1
}

function pruneProductEmptyVariants(db, productId) {
  const list = db.all('SELECT id FROM variants WHERE product=? ORDER BY id DESC', productId)
  for (const v of list) pruneEmptyVariant(db, v.id)
}

module.exports = {
  prepare,
  extractFromVariants,
  loadOptions,
  validateOptions,
  saveOptions,
  resolveOrCreateVariant,
  pruneEmptyVariant,
  pruneProductEmptyVariants,
}
