const fs = require('node:fs')
const path = require('node:path')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')

function details(old, db, folder, insert) {
  db.exec(`
    CREATE TABLE legacy_records(kind TEXT, id TEXT, data TEXT CHECK(json_valid(data)), PRIMARY KEY(kind,id)) STRICT;
    CREATE TABLE legacy_media(url TEXT PRIMARY KEY, sha256 TEXT, mime TEXT, content BLOB) STRICT;
    CREATE TABLE product_photos(product INTEGER REFERENCES products, position INTEGER, url TEXT REFERENCES legacy_media, PRIMARY KEY(product,position)) STRICT;
    CREATE TABLE legacy_weights(variant INTEGER PRIMARY KEY REFERENCES variants, grams INTEGER, note TEXT, source TEXT) STRICT;
    CREATE TABLE legacy_issues(product INTEGER REFERENCES products, detail TEXT) STRICT;
  `)
  const record = (kind, id, data) => insert('legacy_records', kind, String(id), JSON.stringify(data))
  const issue = (id, message) => insert('legacy_issues', id, message)
  for (const table of [
    'site_reviews',
    'promo_codes',
    'product_categories',
    'products',
    'orders',
    'admins',
    'settings',
    'mail_outbox',
  ]) {
    const fields = {
      admins: 'id,username,role,created_at',
      mail_outbox: 'id,order_id,kind,status,attempts,sent_at',
      orders: 'id,customer_name,customer_email,items_json,metadata_json,updated_at,provider_reference',
    }
    for (const row of old.prepare(`SELECT ${fields[table] || '*'} FROM ${table}`).iterate()) {
      if (
        table === 'settings' &&
        !/^(bank_|hero_|support_|store_name$|tagline$|order_notification_email$|smtp_from_)/.test(
          row.key,
        )
      )
        continue
      record(table, row.id ?? row.key ?? [row.product_id, row.position].join('/'), row)
      if (table === 'promo_codes') {
        const code = row.code.trim().toUpperCase()
        assert(row.discount_type === 'percent' && row.discount_value > 0 && row.discount_value <= 100)
        insert(
          'promotions',
          code,
          JSON.stringify({
            code,
            kind: 'percent',
            amount: row.discount_value * 100,
            enabled: !!row.active,
            scope: 'all',
            include: [],
            exclude: [],
            minimum: row.minimum_order_cents,
            uses: row.times_redeemed,
            limit: row.max_redemptions,
            start: row.starts_on,
            end: row.expires_on,
          }),
        )
      }
    }
  }
  const seen = new Set()
  function media(url) {
    if (!url || seen.has(url)) return
    seen.add(url)
    const safe = /^\/static\/uploads\/products\/[a-zA-Z0-9_.-]+\.(?:jpe?g|png|webp)$/.test(url)
    const file = safe && path.join(folder, 'medias', path.basename(url))
    if (!file || !fs.existsSync(file)) {
      insert('legacy_media', url, null, null, null)
      return
    }
    const stat = fs.lstatSync(file)
    assert(stat.isFile() && stat.size <= 20971520)
    const bytes = fs.readFileSync(file)
    const mime =
      bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a'
        ? 'image/png'
        : bytes.subarray(0, 3).toString('hex') === 'ffd8ff'
          ? 'image/jpeg'
          : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP'
            ? 'image/webp'
            : null
    assert(mime, 'Format de photo inconnu')
    insert('legacy_media', url, createHash('sha256').update(bytes).digest('hex'), mime, bytes)
  }
  const normalize = (tag) => tag.trim().toUpperCase()
  const sold = new Set()
  for (const order of old.prepare('SELECT status,items_json FROM orders').iterate()) {
    for (const line of JSON.parse(order.items_json)) {
      media(line.image_url)
      if (['paid', 'completed'].includes(order.status))
        for (const tag of line.service_tags || []) sold.add(normalize(tag))
    }
  }
  const weightFile = path.join(folder, 'poids.json')
  const weights = fs.existsSync(weightFile) ? JSON.parse(fs.readFileSync(weightFile, 'utf8')) : {}
  const rows = db.prepare(
    'SELECT v.*,l.quantity,l.tags FROM variants v JOIN legacy_variants l ON v.id=l.variant WHERE product=? ORDER BY v.id',
  )
  const identifiers = new Map()
  for (const { tags } of db.prepare('SELECT tags FROM legacy_variants').iterate())
    for (const t of JSON.parse(tags))
      identifiers.set(normalize(t), (identifiers.get(normalize(t)) || 0) + 1)
  for (const p of old.prepare('SELECT * FROM products').iterate()) {
    const photos = [p.image_url, ...JSON.parse(p.image_gallery_json)].filter(Boolean)
    for (const [i, url] of photos.entries()) {
      media(url)
      insert('product_photos', p.id, i, url)
    }
    const configs = JSON.parse(p.valid_configurations_json)
    const variants = rows.all(p.id)
    const unknown = variants.filter((v) => v.quantity === null)
    const remaining = p.inventory - variants.reduce((n, v) => n + (v.quantity ?? 0), 0)
    assert(Number.isSafeInteger(p.inventory) && p.inventory >= 0 && p.inventory <= 100000)
    if (remaining < 0 || (!unknown.length && remaining !== 0)) {
      issue(p.id, 'Quantités incohérentes')
      continue
    }
    if (unknown.length > 1 && remaining) issue(p.id, remaining + ' unités sans configuration certaine')
    if (unknown.length === 1 && remaining)
      issue(p.id, remaining + ' unités déduites par différence, à confirmer')
    for (const [i, v] of variants.entries()) {
      const w = weights[p.id + ':' + i] ?? weights[p.id]
      if (
        w &&
        w.slug === p.slug &&
        (!w.selection || JSON.stringify(w.selection) === JSON.stringify(configs[i]?.selections))
      ) {
        assert(Number.isInteger(w.g) && w.g > 0 && w.g <= 29000)
        db.prepare('UPDATE variants SET grams=? WHERE id=?').run(w.g, v.id)
        insert('legacy_weights', v.id, w.g, w.n, w.url)
      } else issue(p.id, 'Poids absent — ' + v.label)
      const count = v.quantity ?? (unknown.length === 1 ? remaining : 0)
      assert(Number.isSafeInteger(count) && count >= 0)
      const tags = JSON.parse(v.tags)
      if (
        tags.length > count ||
        tags.some((t) => !normalize(t) || sold.has(normalize(t)) || identifiers.get(normalize(t)) > 1)
      ) {
        issue(p.id, 'Numéros de série à réconcilier — ' + v.label)
        continue
      }
      // Keep draft stock out of the available view until physical reconciliation.
      for (let n = 0; n < count; n++) {
        const tag = tags[n]?.trim()
        insert(
          'units',
          null,
          v.id,
          tag || `INT-MIG-${p.id}-${v.code}-${n + 1}`,
          tag ? 'serial' : 'internal',
          1,
        )
      }
    }
  }
}
module.exports = { details }
