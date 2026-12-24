const { check, digest } = require('./db.cjs')

const exists = (db, table) =>
  !!db.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", table)

function isLatitude(p) {
  return p?.category === 1 && !p.pack && /latitude/i.test(p.name + ' ' + p.slug)
}

function tagInventory(db, product) {
  const laptop = db.one('SELECT id,name,slug,category,pack FROM products WHERE id=?', product)
  check(isLatitude(laptop), 'Latitude introuvable.')
  const variants = db.all(
    'SELECT id,code,label,cents FROM variants WHERE product=? ORDER BY id',
    product,
  )
  const pools = exists(db, 'shared_stock')
    ? db.all(
        `SELECT s.variant,s.pool FROM shared_stock s JOIN variants v ON v.id=s.variant WHERE v.product=? ORDER BY s.variant`,
        product,
      )
    : []
  const units = db.all(
    `SELECT u.*,a.line FROM units u JOIN variants v ON v.id=u.variant
 LEFT JOIN allocations a ON a.unit=u.id AND a.released IS NULL WHERE v.product=? ${exists(db, 'retired_units') ? 'AND NOT EXISTS(SELECT 1 FROM retired_units WHERE unit=u.id)' : ''} ORDER BY u.id`,
    product,
  )
  // This imported configuration was already sold before the migration.
  const sold =
    laptop.slug === 'dell-latitude-e5550' ? variants.find((v) => v.code === 'legacy-7')?.id : null
  return {
    revision: digest(JSON.stringify([variants, pools, units])),
    variants,
    pools,
    units,
    sold,
  }
}

// A completed sale without a serial only tells us which configuration needs review.
function priorSales(db, product) {
  const tags = new Set(),
    labels = new Set()
  if (exists(db, 'legacy_orders')) {
    const orders = db.all(`SELECT json_extract(r.data,'$.items_json') items
      FROM legacy_records r JOIN legacy_orders o ON r.id=CAST(o.id AS TEXT)
      WHERE r.kind='orders' AND o.status IN ('completed','paid')`)
    for (const { items } of orders) {
      let lines
      try {
        lines = JSON.parse(items)
      } catch {
        continue
      }
      if (!Array.isArray(lines)) continue
      for (const line of lines) {
        if (Number(line?.product_id) !== product) continue
        const ids = Array.isArray(line.service_tags)
          ? line.service_tags.filter((t) => typeof t === 'string' && t.trim())
          : []
        for (const tag of ids) tags.add(tag.trim().toUpperCase())
        if (ids.length < (Number(line.quantity) || 1) && Array.isArray(line.selected_options))
          labels.add(line.selected_options.map((o) => o?.name + ' : ' + o?.value).join(' · '))
      }
    }
  }
  return { tags, labels }
}

// Never expose the free-form legacy notes. Suggestions are not proof that a unit is still here.
function tagOptions(db, product) {
  const { revision, sold, pools, variants } = tagInventory(db, product)
  const suggestions = []
  if (pools.length && exists(db, 'legacy_records')) {
    const notes = db.one(
      "SELECT json_extract(data,'$.admin_notes') notes FROM legacy_records WHERE kind='products' AND id=?",
      String(product),
    )?.notes
    const sales = priorSales(db, product)
    const used = new Set(sales.tags)
    // Match only the three known fields. Never infer availability from an old note.
    for (const block of String(notes || '').split(/(?=^\s*\d+\.\s*$)/m)) {
      const tag = block.match(/service[ \t]+tag[ \t]*:[ \t]*([a-z0-9]{7})\b/i)?.[1]?.toUpperCase()
      if (!tag || used.has(tag) || db.one('SELECT 1 FROM units WHERE identifier=?', tag)) continue
      const condition = block.match(/(?:é|e)tat\s*:\s*(\w+)/i)?.[1]?.toLowerCase()
      const battery = block.match(/battery(?: health)?\s*:\s*(\w+)/i)?.[1]?.toLowerCase()
      const capacity = block.match(/primary hard drive\s*:\s*(\d+)\s*G[BO]\s*HDD/i)?.[1]
      const state = new Map([
        ['bon', 'Bon'],
        ['moyen', 'Moyen'],
        ['excelent', 'Excellent'],
        ['excellent', 'Excellent'],
        ['mauvais', 'Mauvais'],
      ]).get(condition)
      const health = new Map([
        ['bon', 'Bonne'],
        ['moyen', 'Moyenne'],
        ['excelent', 'Excellente'],
        ['excellent', 'Excellente'],
      ]).get(battery)
      const match = variants.find(
        (v) =>
          v.label ===
          'État : ' +
            state +
            ' · Santé de la batterie : ' +
            health +
            ' · Stockage : ' +
            capacity +
            ' Go HDD',
      )
      if (!match || match.id === sold || !pools.some((p) => p.variant === match.id)) continue
      used.add(tag)
      const suggestion = { tag, variant: match.id }
      if (/\bchez\s+\S/i.test(block)) suggestion.offsite = true
      if (sales.labels.has(match.label)) suggestion.checkSale = true
      suggestions.push(suggestion)
    }
  }
  suggestions.sort((a, b) => Number(!!a.offsite) - Number(!!b.offsite))
  return { product, revision, sold, suggestions }
}

// Called inside the same BEGIN IMMEDIATE transaction as the refreshed dashboard.
function assignTags(db, actor, input) {
  const { product, assignments } = input
  check(Number.isSafeInteger(product) && Array.isArray(assignments) && assignments.length > 0)
  const { revision, sold, variants, pools, units } = tagInventory(db, product)
  check(
    input.revision === revision,
    'Le stock ou les configurations ont changé. Actualisez la page.',
    409,
  )
  const byId = new Map(units.map((u) => [u.id, u]))
  const targets = new Set(variants.filter((v) => v.id !== sold).map((v) => v.id))
  const seen = new Set()
  const serials = new Set()
  const planned = assignments.map((entry) => {
    const unit = byId.get(entry?.unit)
    check(
      unit && !seen.has(unit.id) && targets.has(entry.variant),
      'Exemplaire ou configuration invalide.',
    )
    check(unit.line === null, 'Cet exemplaire est déjà attribué à une commande.', 409)
    seen.add(unit.id)
    const tag =
      unit.kind === 'serial'
        ? unit.identifier
        : String(entry.tag ?? '')
            .trim()
            .toUpperCase()
    check(
      unit.kind === 'serial'
        ? entry.tag === tag
        : typeof entry.tag === 'string' && /^[A-Z0-9]{7}$/.test(tag),
      'Le Service Tag Dell doit contenir 7 lettres ou chiffres.',
    )
    check(
      !serials.has(tag.toUpperCase()) &&
        !db.one('SELECT 1 FROM units WHERE identifier=? AND id<>?', tag, unit.id),
      'Service Tag déjà utilisé.',
      409,
    )
    serials.add(tag.toUpperCase())
    return { unit, tag, variant: entry.variant }
  })
  if (pools.length) {
    const shared = new Set(pools.map((p) => p.variant))
    check(
      pools.every((p) => shared.has(p.pool)),
      'Groupe de stock incohérent.',
      409,
    )
    for (const u of units.filter((u) => shared.has(u.variant))) {
      check(
        u.line === null,
        'Une commande utilise le stock partagé. Vérifiez la réservation avant de répartir les appareils.',
        409,
      )
      check(seen.has(u.id), 'Attribuez chaque exemplaire du stock partagé avant de valider.')
    }
    if (exists(db, 'reconciled') && exists(db, 'legacy_issues')) {
      db.run(
        `INSERT OR IGNORE INTO reconciled(issue,actor,note,created)
        SELECT rowid,?,?,? FROM legacy_issues WHERE product=? AND detail=?`,
        actor,
        'Répartition validée par Service Tag',
        db.now(),
        product,
        units.filter((u) => shared.has(u.variant)).length + ' unités sans configuration certaine',
      )
    }
    db.run(
      'DELETE FROM shared_stock WHERE variant IN (SELECT id FROM variants WHERE product=?)',
      product,
    )
  }
  for (const { unit, tag, variant } of planned) {
    if (unit.variant === variant && unit.kind === 'serial' && !pools.length) continue
    db.run(
      "UPDATE units SET identifier=?,kind='serial',variant=? WHERE id=?",
      tag,
      variant,
      unit.id,
    )
    db.event(actor, 'assign-tag', tag + ' · ' + variants.find((v) => v.id === variant).label)
  }
}
module.exports = { isLatitude, tagOptions, assignTags }
