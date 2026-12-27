const { randomUUID } = require('node:crypto')
const { check, digest } = require('./db.cjs')
const { quote, totals, day } = require('./catalog.cjs')
const hour = 3600000

function text(value, max, required = true) {
  check(
    typeof value === 'string' &&
      value.length <= max &&
      (!required || value.trim()) &&
      !value.includes('\0'),
    'Champ manquant ou invalide.',
  )
  return value.trim()
}

function contact(data, pickup, walkIn = false) {
  check(data && typeof data === 'object')
  const result = {}
  for (const [key, max] of Object.entries({ firstName: 70, lastName: 70, contactEmail: 200 }))
    result[key] = text(data[key] ?? '', max, !walkIn)
  if (walkIn && !result.firstName && !result.lastName) result.firstName = 'Client sur place'
  if (!walkIn || result.contactEmail)
    check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result.contactEmail), 'Adresse e-mail invalide.')
  for (const [key, max] of Object.entries({ customerNote: 2000, phone: 40, billName: 140 }))
    result[key] = text(data[key] ?? '', max, false)
  const address = (street, postal, town) => {
    result[street] = text(data[street], 150)
    result[postal] = text(data[postal], 4)
    result[town] = text(data[town], 80)
    check(/^\d{4}$/.test(result[postal]), 'NPA suisse invalide.')
  }
  if (!pickup) address('street', 'postal', 'town')
  if (data.billStreet || data.billTown || data.billPostal)
    address('billStreet', 'billPostal', 'billTown')
  return result
}

function deadline(method, created, db) {
  const rules = require('./shop-rules.cjs').rules(db)
  if (method === 'cash') return created + rules.cashDays * 24 * hour
  return (
    created + (method === 'transfer' ? rules.transferDays * 24 * hour : rules.onlineMinutes * 60000)
  )
}

function release(db, id, expired) {
  db.run(
    'UPDATE orders SET cancelled=?,expires=NULL,version=version+1 WHERE id=?',
    expired ? 2 : 1,
    id,
  )
  db.run(
    'UPDATE allocations SET released=? WHERE released IS NULL AND line IN (SELECT id FROM lines WHERE sale=?)',
    db.now(),
    id,
  )
  db.run("UPDATE attempts SET state='closed' WHERE sale=? AND state IN ('due','failed')", id)
}

function expire(db) {
  const hasDispatch = !!db.one("SELECT 1 FROM sqlite_master WHERE name='dispatch_notes'")
  for (const row of db.all(
    `SELECT id FROM orders WHERE expires<=? AND stage=0 AND payment IN ('due','failed') AND cancelled=0${hasDispatch ? " AND NOT (method='cash' AND EXISTS(SELECT 1 FROM dispatch_notes d WHERE d.sale=orders.id AND trim(d.handoff)<>''))" : ''}`,
    db.now(),
  )) {
    release(db, row.id, true)
    db.event('system', 'expire', row.id)
  }
}

function loadBatch(db, staff = false) {
  const tables = new Set(db.all("SELECT name FROM sqlite_master WHERE type='table'").map((r) => r.name))
  const linesBySale = new Map()
  for (const l of db.all(
    `SELECT l.id,l.sale,l.name,l.label configuration,l.quantity,l.unit,l.addon,p.slug product,v.code variant
 FROM lines l JOIN variants v ON l.variant=v.id JOIN products p ON p.id=v.product ORDER BY l.id`,
  )) {
    const { sale, ...rest } = l
    const list = linesBySale.get(sale) || []
    list.push(rest)
    linesBySale.set(sale, list)
  }
  const lineAddons = tables.has('line_addons')
    ? new Map(db.all('SELECT line,addons FROM line_addons').map((x) => [x.line, JSON.parse(x.addons)]))
    : new Map()
  const claimsByLine = new Map()
  for (const r of db.all('SELECT id,line,kind type,reason,status FROM claims ORDER BY id')) {
    const { line, ...rest } = r
    const list = claimsByLine.get(line) || []
    list.push(rest)
    claimsByLine.set(line, list)
  }
  const unitsByLine = new Map()
  if (staff) {
    for (const u of db.all(
      'SELECT a.line,u.identifier FROM allocations a JOIN units u ON u.id=a.unit WHERE a.released IS NULL',
    )) {
      const list = unitsByLine.get(u.line) || []
      list.push(u.identifier)
      unitsByLine.set(u.line, list)
    }
  }
  const handoffBySale = tables.has('dispatch_notes')
    ? new Map(db.all('SELECT sale,handoff FROM dispatch_notes').map((r) => [r.sale, r.handoff || '']))
    : new Map()
  const commissionBySale = tables.has('order_commissions')
    ? new Map(db.all('SELECT sale,partner,commission FROM order_commissions').map((r) => [r.sale, r]))
    : new Map()
  const archiveBySale = tables.has('order_archives')
    ? new Map(db.all('SELECT sale,created FROM order_archives').map((r) => [r.sale, r.created]))
    : new Map()
  const emailReviewPending = tables.has('email_review')
    ? new Set(db.all('SELECT sale FROM email_review WHERE verified IS NULL').map((r) => r.sale))
    : new Set()
  const serviceCases = tables.has('service_cases')
    ? new Map(db.all('SELECT * FROM service_cases').map((r) => [r.claim, r]))
    : new Map()
  const paymentCases = require('./payment-resolution.cjs').loadCasesBatch(db, tables)
  return {
    linesBySale,
    lineAddons,
    claimsByLine,
    unitsByLine,
    handoffBySale,
    commissionBySale,
    archiveBySale,
    emailReviewPending,
    serviceCases,
    paymentCases,
  }
}

function read(db, row, staff = false, batch = null) {
  const lines = batch
    ? (batch.linesBySale.get(row.id) || []).map((l) => ({ ...l }))
    : db.all(
        `SELECT l.id,l.name,l.label configuration,l.quantity,l.unit,l.addon,p.slug product,v.code variant
 FROM lines l JOIN variants v ON l.variant=v.id JOIN products p ON p.id=v.product WHERE sale=? ORDER BY l.id`,
        row.id,
      )
  const contact = JSON.parse(row.contact)
  const { legacyLines, legacyPromo, legacyMethod, ...info } = contact
  const requests = []
  const lineAddons = batch
    ? batch.lineAddons
    : db.one("SELECT 1 FROM sqlite_master WHERE name='line_addons'")
      ? new Map(
          db
            .all(
              'SELECT la.line,la.addons FROM line_addons la JOIN lines l ON l.id=la.line WHERE l.sale=?',
              row.id,
            )
            .map((x) => [x.line, JSON.parse(x.addons)]),
        )
      : new Map()
  lines.forEach((line, index) => {
    const lineClaims = batch
      ? batch.claimsByLine.get(line.id) || []
      : db.all('SELECT id,kind type,reason,status FROM claims WHERE line=?', line.id)
    for (const r of lineClaims)
      requests.push({ ...r, index, kind: r.type === 'askReturn' ? 'Retour' : 'Garantie' })
    if (staff)
      line.units = batch
        ? [...(batch.unitsByLine.get(line.id) || [])]
        : db
            .all(
              'SELECT u.identifier FROM allocations a JOIN units u ON u.id=a.unit WHERE a.line=? AND a.released IS NULL',
              line.id,
            )
            .map((u) => u.identifier)
    const savedAddons = lineAddons.get(line.id)
    delete line.id
    line.unit /= 100
    if (legacyLines) {
      Object.assign(line, legacyLines[index])
      line.unit = line.amount / 100 / line.quantity
    }
    line.addons = savedAddons || (line.addon ? [{ label: 'Câble vidéo', cents: line.addon }] : [])
    line.addonCents = line.addon || 0
    line.accessory = line.addons.length > 0
    delete line.addon
  })
  const handoff = !row.pickup
    ? ''
    : batch
      ? batch.handoffBySale.get(row.id) || ''
      : db.one("SELECT 1 FROM sqlite_master WHERE name='dispatch_notes'")
        ? db.one('SELECT handoff FROM dispatch_notes WHERE sale=?', row.id)?.handoff || ''
        : ''
  const commissionRow = batch
    ? batch.commissionBySale.get(row.id) || null
    : db.one("SELECT 1 FROM sqlite_master WHERE name='order_commissions'")
      ? db.one('SELECT partner,commission FROM order_commissions WHERE sale=?', row.id)
      : null
  const archivedAt = batch
    ? (batch.archiveBySale.get(row.id) ?? null)
    : db.one("SELECT 1 FROM sqlite_master WHERE name='order_archives'")
      ? (db.one('SELECT created FROM order_archives WHERE sale=?', row.id)?.created ?? null)
      : null
  const emailVerificationPending = batch
    ? batch.emailReviewPending.has(row.id)
    : require('./mail-safety.cjs').pending(db, row.id)
  return {
    ...info,
    handoff,
    partnerSnapshot: commissionRow ? { partner: commissionRow.partner, commission: commissionRow.commission } : null,
    ref: row.ref,
    stage: row.stage,
    version: row.version,
    expires: row.expires,
    cancelled: !!row.cancelled,
    expired: row.cancelled === 2,
    archivedAt,
    method: legacyMethod || row.method,
    payment: row.payment,
    emailVerificationPending,
    paymentCases: require('./payment-resolution.cjs').cases(db, row, staff, batch),
    dates: JSON.parse(row.dates),
    parcels: JSON.parse(row.parcels),
    lines,
    pickup: !!row.pickup,
    fee: row.fee / 100,
    manualCents: row.promo ? 0 : row.discount - (legacyPromo?.cents || 0),
    promo: row.promo ? { code: row.promo, cents: row.discount } : legacyPromo || null,
    subtotalCents: row.subtotal,
    savingCents: row.saving,
    totalCents: row.total,
    requests,
  }
}

// A lost creation response can be reconciled without resubmitting personal data.
function recoverCheckout(db, owner, key) {
  check(typeof key === 'string' && /^[a-f0-9-]{36}$/.test(key), 'Clé de commande invalide.')
  const row = db.one('SELECT * FROM orders WHERE owner=? AND request=?', owner, key)
  return row ? read(db, row) : null
}

function attempt(db, id, method, total) {
  db.run(
    "INSERT INTO attempts(sale,method,amount,state,created) VALUES(?,?,?,'due',?)",
    id,
    method,
    total,
    db.now(),
  )
}
// Caller owns BEGIN IMMEDIATE. Validate and allocate under the same write lock.
function create(db, owner, input, staffSale = false) {
  check(
    typeof input.key === 'string' && /^[a-f0-9-]{36}$/.test(input.key),
    'Clé de commande invalide.',
  )
  const fingerprint = digest(JSON.stringify(input))
  const previous = db.one('SELECT * FROM orders WHERE owner=? AND request=?', owner, input.key)
  if (previous) {
    check(previous.fingerprint === fingerprint, 'La demande initiale était différente.', 409)
    return read(db, previous)
  }
  const q = quote(db, input)
  const staffDiscount = staffSale && input.manualCents
  if (staffDiscount) {
    check(
      !q.code &&
        Number.isSafeInteger(staffDiscount) &&
        staffDiscount > 0 &&
        staffDiscount <= q.subtotal,
      'Remise invalide.',
    )
    Object.assign(
      q,
      totals(
        q.subtotal,
        staffDiscount,
        q.fee,
        input.method,
        input.pickup,
        require('./shop-rules.cjs').rules(db),
      ),
    )
  }
  check(input.expected === q.total, 'Le prix a changé. Vérifiez le panier.', 409)
  const details = contact(
      input.contact,
      input.pickup,
      staffSale && input.immediate === true && input.pickup,
    ),
    now = db.now(),
    ref = 'RT-' + randomUUID().slice(0, 8).toUpperCase()
  const freeOrder = q.total === 0
  const id = db.run(
    `INSERT INTO orders(ref,owner,request,fingerprint,created,expires,pickup,contact,dates,parcels,method,payment,promo,discount,subtotal,fee,saving,total)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ref,
    owner,
    input.key,
    fingerprint,
    now,
    freeOrder ? null : deadline(input.method, now, db),
    Number(input.pickup),
    JSON.stringify(details),
    JSON.stringify([day(now)]),
    JSON.stringify(q.parcels),
    input.method,
    freeOrder ? 'paid' : 'due',
    q.code,
    q.discount,
    q.subtotal,
    q.fee,
    q.saving,
    q.total,
  ).lastInsertRowid
  for (const [index, { v, quantity, addon, addons, parts }] of q.lines.entries()) {
    const serials = staffSale ? (input.lines[index].serials ?? []) : []
    check(
      Array.isArray(serials) &&
        serials.length <= quantity &&
        (!serials.length || (!v.pack && !v.pool)),
      'Sélection de série invalide.',
    )
    const line = db.run(
      'INSERT INTO lines(sale,variant,name,label,unit,quantity,addon) VALUES(?,?,?,?,?,?,?)',
      id,
      v.vid,
      v.name,
      v.config,
      v.cents,
      quantity,
      addon,
    ).lastInsertRowid
    if (addons?.length) {
      db.run(
        'CREATE TABLE IF NOT EXISTS line_addons(line INTEGER PRIMARY KEY REFERENCES lines,addons TEXT NOT NULL CHECK(json_valid(addons))) STRICT',
      )
      db.run('INSERT INTO line_addons VALUES(?,?)', line, JSON.stringify(addons))
    }
    for (const { item, qty } of parts) {
      for (const serial of serials) {
        check(
          db.run(
            'INSERT INTO allocations(line,unit) SELECT ?,id FROM available WHERE variant=? AND identifier=?',
            line,
            item.vid,
            text(serial, 100),
          ).changes === 1,
          'Exemplaire déjà attribué ou indisponible.',
          409,
        )
      }
      const count = qty * quantity - serials.length
      const allocated = db.run(
        'INSERT INTO allocations(line,unit) SELECT ?,id FROM available WHERE variant=? ORDER BY id LIMIT ?',
        line,
        item.pool ?? item.vid,
        count,
      )
      check(allocated.changes === count, 'Les articles ne sont plus disponibles.', 409)
    }
  }
  if (q.code) {
    const promoRow = db.one('SELECT rules FROM promotions WHERE code=?', q.code)
    if (promoRow) {
      const camp = JSON.parse(promoRow.rules)
      if (camp.commission) {
        db.run(
          'CREATE TABLE IF NOT EXISTS order_commissions(sale INTEGER PRIMARY KEY REFERENCES orders,partner TEXT NOT NULL,commission INTEGER NOT NULL) STRICT',
        )
        db.run(
          'INSERT OR REPLACE INTO order_commissions VALUES(?,?,?)',
          id,
          camp.partner || '',
          camp.commission,
        )
      }
    }
  }
  if (!staffSale) require('./share-links.cjs').attributeOrder(db, owner, id)
  require('./notifications.cjs').notice(db, id, 'created')
  if (!freeOrder) attempt(db, id, input.method, q.total)
  db.event('customer', 'create', id)
  return read(db, db.one('SELECT * FROM orders WHERE id=?', id))
}

function customer(db, row, input) {
  check(!row.cancelled && row.version === input.version, 'Rechargez la commande.', 409)
  const a = input.action
  if (a === 'askReturn' || a === 'askWarranty') {
    check(row.stage === 3 && Number.isSafeInteger(input.index) && input.index >= 0)
    const line = db.one(
      'SELECT id,quantity FROM lines WHERE sale=? ORDER BY id LIMIT 1 OFFSET ?',
      row.id,
      input.index,
    )
    check(line)
    const capacity =
      row.owner === 'legacy'
        ? line.quantity
        : db.one('SELECT count(*) n FROM allocations WHERE line=? AND released IS NULL', line.id).n
    const active = db.one(
      "SELECT count(*) n FROM claims WHERE line=? AND kind=? AND status NOT IN ('Clôturée','Refusée')",
      line.id,
      a,
    ).n
    check(capacity > active, 'Demande déjà enregistrée.', 409)
    db.run('INSERT INTO claims(line,kind,reason) VALUES(?,?,?)', line.id, a, text(input.reason, 2000))
  } else {
    check(row.stage === 0, 'Préparation déjà commencée.', 409)
    if (a === 'cancelOrder') release(db, row.id, false)
    else if (a === 'editContact' || a === 'editDelivery') {
      const old = JSON.parse(row.contact)
      const keys =
        a === 'editDelivery'
          ? ['street', 'postal', 'town']
          : [
              'firstName',
              'lastName',
              'contactEmail',
              'phone',
              'billName',
              'billStreet',
              'billTown',
              'billPostal',
            ]
      const updated = { ...old }
      for (const k of keys) if (Object.hasOwn(input.fields || {}, k)) updated[k] = input.fields[k]
      const safe = contact(updated, row.pickup)
      if (old.contactEmail !== safe.contactEmail) {
        require('./mail-safety.cjs').contactChanged(db, row.id, safe.contactEmail)
        db.run('DELETE FROM tickets WHERE sale=?', row.id)
      }
      db.run('UPDATE orders SET contact=? WHERE id=?', JSON.stringify(safe), row.id)
    } else if (a === 'resolvePayment') {
      check(row.payment === 'failed', 'Le paiement précédent doit être résolu.', 409)
      const amounts = totals(
        row.subtotal,
        row.discount,
        row.fee,
        input.method,
        row.pickup,
        require('./shop-rules.cjs').rules(db),
      )
      const expires = deadline(input.method, row.created, db)
      check(!expires || expires > db.now(), 'Réservation expirée.', 409)
      db.run(
        "UPDATE orders SET method=?,payment='due',saving=?,total=?,expires=? WHERE id=?",
        input.method,
        amounts.saving,
        amounts.total,
        expires,
        row.id,
      )
      attempt(db, row.id, input.method, amounts.total)
    } else check(false)
  }
  if (a !== 'cancelOrder') db.run('UPDATE orders SET version=version+1 WHERE id=?', row.id)
  db.event('customer', a, row.id)
}
module.exports = { create, expire, read, loadBatch, customer, text, day, recoverCheckout, release }
