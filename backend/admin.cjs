const { isLatitude, tagOptions, assignTags } = require('./service-tags.cjs')
const { check } = require('./db.cjs')
const { read, loadBatch, text, day } = require('./orders.cjs')
const { productList, categories } = require('./products.cjs')

function dashboard(db) {
  const service = require('./after-sales.cjs')
  service.prepare(db)
  require('./order-files.cjs').prepare(db)
  const dispatch = new Map(
    db.one("SELECT 1 FROM sqlite_master WHERE name='dispatch_notes'")
      ? db.all('SELECT * FROM dispatch_notes').map(({ sale, ...notes }) => [sale, notes])
      : [],
  )
  const receipts = new Map(
    db.one("SELECT 1 FROM sqlite_master WHERE name='order_receipts'")
      ? db.all('SELECT * FROM order_receipts').map((r) => [r.sale, r.cents])
      : [],
  )
  const stripeFees = new Map(
    db.one("SELECT 1 FROM sqlite_master WHERE name='order_stripe_fees'")
      ? db.all('SELECT sale,cents FROM order_stripe_fees').map((r) => [r.sale, r.cents])
      : [],
  )
  const paidDays = new Map(
    db
      .all("SELECT target,MAX(created) paidAt FROM events WHERE action='paid' GROUP BY target")
      .map((e) => [e.target, day(e.paidAt)]),
  )
  const immediate = new Set(
    db.all("SELECT target FROM events WHERE action='immediate-sale'").map((e) => e.target),
  )
  const delivery = db.one("SELECT 1 FROM sqlite_master WHERE name='delivery'")
  const holds = !!db.one("SELECT 1 FROM sqlite_master WHERE name='mail_holds'")
  const mailBySale = new Map()
  for (const m of db.all(
    `SELECT m.id,m.sale,m.recipient,m.subject,m.body,m.created,f.invoice,f.delivery,${delivery ? 'd.sent,d.tries attempts' : 'NULL sent,0 attempts'},${holds ? 'h.reason held' : 'NULL held'} FROM mail m LEFT JOIN mail_documents f ON f.mail=m.id ${delivery ? 'LEFT JOIN delivery d ON m.id=d.id' : ''} ${holds ? 'LEFT JOIN mail_holds h ON m.id=h.id' : ''} WHERE kind IN ('message','notice') ORDER BY m.id DESC`,
  )) {
    const list = mailBySale.get(m.sale) || []
    list.push(m)
    mailBySale.set(m.sale, list)
  }
  const orderBatch = loadBatch(db, true)
  const orders = db.all('SELECT * FROM orders ORDER BY id DESC').map((row) => ({
    ...service.details(db, read(db, row, true, orderBatch), orderBatch),
    immediate: immediate.has(row.ref),
    received: receipts.get(row.id),
    stripeFeeCents: stripeFees.has(row.id) ? stripeFees.get(row.id) : null,
    paidDay: paidDays.get(String(row.id)) || null,
    created: row.created,
    subtotalCents: row.subtotal,
    savingCents: row.saving,
    ...dispatch.get(row.id),
    mail: mailBySale.get(row.id) || [],
  }))
  const stock = db.all(`
    SELECT v.id,v.product,p.name,v.label,v.cents FROM variants v JOIN products p ON v.product=p.id
    WHERE NOT p.pack ORDER BY p.id,v.id`)
  const index = new Map(
    stock.map((item) => {
      item.units = []
      item.available = 0
      return [item.id, item]
    }),
  )
  for (const unit of db.all(`
    SELECT u.*,NOT EXISTS(SELECT 1 FROM available WHERE id=u.id) unavailable,o.ref,t.reason AS exit,EXISTS(SELECT 1 FROM service_cases s JOIN claims c ON c.id=s.claim WHERE s.unit=u.id AND s.disposition IS NULL AND c.status='À contrôler') inService FROM units u LEFT JOIN retired_units t ON t.unit=u.id
    LEFT JOIN allocations a ON a.unit=u.id AND a.released IS NULL
    LEFT JOIN lines l ON l.id=a.line LEFT JOIN orders o ON o.id=l.sale
    ORDER BY u.id DESC`)) {
    const item = index.get(unit.variant)
    item.units.push(unit)
    if (!unit.unavailable) item.available++
  }
  const migrated = db.one("SELECT 1 FROM sqlite_master WHERE name='reconciled'")
  if (migrated && db.one("SELECT 1 FROM sqlite_master WHERE name='shared_stock'"))
    for (const { variant, pool } of db.all('SELECT * FROM shared_stock')) {
      const item = index.get(variant)
      item.pool = pool
      item.available = index.get(pool).available
    }
  const byId = new Map(orders.filter((o) => o.legacyId).map((o) => [o.legacyId, o]))
  if (migrated)
    for (const m of db.all(
      `SELECT json_extract(data,'$.order_id') sale,json_extract(data,'$.kind') audience,json_extract(data,'$.status') status,json_extract(data,'$.sent_at') sent FROM legacy_records WHERE kind='mail_outbox' ORDER BY sent DESC`,
    ))
      byId.get(Number(m.sale))?.mail.push({ ...m, historical: true })
  const products = productList(db)
  return {
    issuer: require('./admin-settings.cjs').issuer(db),
    templates: db.one("SELECT 1 FROM sqlite_master WHERE name='message_templates'")
      ? db.all('SELECT * FROM message_templates')
      : [],
    tagOptions: products.filter(isLatitude).map((p) => tagOptions(db, p.id)),
    movements: db.all(
      "SELECT created,actor,action,target FROM events WHERE action IN ('move-unit','reconfigure-unit','return-unit','exit-unit','block-unit','unblock-unit','add-unit','price','reconcile','resume-stock','assign-tag') ORDER BY id DESC LIMIT 200",
    ),
    photos: db.one("SELECT 1 FROM sqlite_master WHERE name='product_photos'")
      ? db.all('SELECT product,position FROM product_photos ORDER BY product,position')
      : [],
    campaigns: require('./campaigns.cjs').list(db),
    history: [],
    issues: migrated
      ? db.all(
          'SELECT i.rowid id,p.name,i.detail FROM legacy_issues i JOIN products p ON p.id=i.product LEFT JOIN reconciled r ON r.issue=i.rowid WHERE r.issue IS NULL',
        )
      : [],
    orders,
    products,
    tags: db.one("SELECT 1 FROM sqlite_master WHERE name='catalog_tags'")
      ? db.all('SELECT tag FROM catalog_tags ORDER BY tag').map((r) => r.tag)
      : [],
    shareLinks: require('./share-links.cjs').view(db),
    traffic: require('./traffic.cjs').view(db),
    rentalStats: require('./rentals.cjs').stats(db),
    categories: categories.map(([name]) => name),
    stock,
  }
}

function reconcile(db, user, input) {
  check(user.role === 'superadmin', 'Accès réservé au superadmin.', 403)
  check(
    Number.isSafeInteger(input.issue) &&
      db.one("SELECT 1 FROM sqlite_master WHERE name='reconciled'"),
  )
  const note = text(input.note, 500)
  check(
    db.run(
      'INSERT OR IGNORE INTO reconciled SELECT rowid,?,?,? FROM legacy_issues WHERE rowid=?',
      user.name,
      note,
      db.now(),
      input.issue,
    ).changes,
    'Point déjà traité ou absent.',
    409,
  )
  db.event(user.name, 'reconcile', input.issue)
}

function stock(db, actor, input) {
  if (Number.isInteger(input.unit) && db.one("select 1 from sqlite_master where name='rental_slots'"))
    check(!db.one("select 1 from rental_slots where unit=? and state!='done'", input.unit), 'Matériel en location.',409)
  if (input.action === 'move') return require('./movements.cjs').move(db, actor, input)
  if (
    input.action === 'unblock' &&
    db.one("SELECT 1 FROM sqlite_master WHERE name='retired_units'")
  )
    check(!db.one('SELECT 1 FROM retired_units WHERE unit=?', input.unit), 'Exemplaire sorti.', 409)
  if (input.action === 'bulk') {
    check(
      ['block', 'unblock'].includes(input.operation) &&
        Array.isArray(input.units) &&
        input.units.length > 0 &&
        input.units.length <= 100,
    )
    for (const unit of input.units)
      stock(db, actor, { action: input.operation, variant: input.variant, unit })
    return
  }
  if (input.action === 'assign-tags') return assignTags(db, actor, input)
  if (input.action === 'reconfigure') {
    check(Number.isSafeInteger(input.unit) && Number.isSafeInteger(input.product))
    if (db.one("SELECT 1 FROM sqlite_master WHERE name='retired_units'"))
      check(
        !db.one('SELECT 1 FROM retired_units WHERE unit=?', input.unit),
        'Exemplaire sorti.',
        409,
      )
    const unit = db.one(
      `SELECT u.id,u.identifier,u.variant,v.product,v.label FROM units u JOIN variants v ON v.id=u.variant
       WHERE u.id=? AND v.product=?
       AND NOT EXISTS (SELECT 1 FROM allocations WHERE unit=u.id AND released IS NULL)`,
      input.unit,
      input.product,
    )
    check(unit, 'Exemplaire indisponible ou réservé.', 409)
    const target = require('./options.cjs').resolveOrCreateVariant(
      db,
      input.product,
      input.choices,
      input.cents,
    )
    db.run('UPDATE units SET variant=? WHERE id=?', target.id, unit.id)
    if (unit.variant !== target.id) require('./options.cjs').pruneEmptyVariant(db, unit.variant)
    db.event(actor, 'reconfigure-unit', unit.identifier + ' · ' + unit.label + ' → ' + target.label)
    return
  }
  let variant
  if (input.variant === undefined && Number.isSafeInteger(input.product)) {
    check(input.action === undefined || input.action === 'batch')
    variant = require('./options.cjs').resolveOrCreateVariant(
      db,
      input.product,
      input.choices,
      input.cents,
    )
  } else {
    check(Number.isSafeInteger(input.variant))
    variant = db.one(
      'SELECT v.id FROM variants v JOIN products p ON p.id=v.product WHERE v.id=? AND NOT p.pack',
      input.variant,
    )
    check(variant)
  }
  if (input.action === 'price') {
    check(
      Number.isSafeInteger(input.cents) &&
        input.cents > 0 &&
        input.cents <= 9999900 &&
        Number.isSafeInteger(input.expected),
    )
    check(
      db.run(
        'UPDATE variants SET cents=? WHERE id=? AND cents=?',
        input.cents,
        variant.id,
        input.expected,
      ).changes,
      'Prix modifié ailleurs. Actualisez.',
      409,
    )
    db.event(actor, 'price', variant.id)
    return
  }
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='shared_stock'"))
    check(
      !db.one('SELECT 1 FROM shared_stock WHERE variant=? AND pool<>variant', variant.id),
      'Modifiez le stock sur la configuration principale du groupe.',
      409,
    )
  if (input.action === 'block' || input.action === 'unblock') {
    check(Number.isSafeInteger(input.unit))
    const blocked = Number(input.action === 'block')
    check(
      db.run(
        `UPDATE units SET blocked=? WHERE id=? AND variant=? AND blocked=?
         AND NOT EXISTS (SELECT 1 FROM allocations WHERE unit=units.id AND released IS NULL)`,
        blocked,
        input.unit,
        variant.id,
        1 - blocked,
      ).changes,
      'Exemplaire indisponible ou modifié. Actualisez le stock.',
      409,
    )
    db.event(actor, input.action + '-unit', input.unit)
    return
  }
  check(input.action === undefined || input.action === 'batch')
  const serials = input.action === 'batch' ? input.serials : [input.serial ?? '']
  check(
    Array.isArray(serials) && serials.length > 0 && serials.length <= 100,
    'Lot de 1 à 100 exemplaires requis.',
  )
  for (const value of serials) {
    const serial = text(value, 100, input.action === 'batch')
    check(
      serial || input.noSerial === true,
      'Indiquez le numéro de série ou confirmez son absence.',
    )
    const identifier = serial || 'INT-' + crypto.randomUUID()
    const result = db.run(
      'INSERT INTO units(variant,identifier,kind) VALUES(?,?,?) ON CONFLICT DO NOTHING',
      variant.id,
      identifier,
      serial ? 'serial' : 'internal',
    )
    check(result.changes, 'Identifiant déjà enregistré : ' + identifier, 409)
    db.event(actor, 'add-unit', result.lastInsertRowid)
  }
}

function operate(db, actor, input) {
  const row = db.one('SELECT * FROM orders WHERE ref=?', text(input.ref, 20))
  check(row && row.version === input.version, 'Cette commande a changé. Actualisez.', 409)
  const id = row.id,
    action = input.action
  if (row.owner === 'legacy')
    check(!['paid', 'failed', 'refund'].includes(action), 'Paiement historique verrouillé.', 409)
  if (action === 'service') {
    const service = require('./after-sales.cjs')
    service.prepare(db)
    service.processCase(db, actor, row, input)
  } else if (action === 'open-case') {
    require('./orders.cjs').customer(db, row, {
      version: input.version,
      action: input.kind === 'Retour' ? 'askReturn' : 'askWarranty',
      index: input.index,
      reason: input.reason,
    })
    db.event(actor, action, id)
    return
  } else if (action === 'dispatch') {
    check(!row.cancelled, 'Commande annulée.', 409)
    const contact = JSON.parse(row.contact)
    contact.phone = text(input.phone, 40, false)
    db.run('UPDATE orders SET contact=? WHERE id=?', JSON.stringify(contact), id)
    saveNotes(db, id, input)
    if (input.placedDate !== undefined) {
      const dates = JSON.parse(row.dates),
        date = text(input.placedDate, 10)
      check(
        /^\d{4}-\d{2}-\d{2}$/.test(date) &&
          Number.isFinite(Date.parse(date)) &&
          new Date(date).toISOString().slice(0, 10) === date &&
          date <= day(db.now()) &&
          (!dates[1] || date <= dates[1]),
        'Date de commande invalide.',
      )
      dates[0] = date
      db.run('UPDATE orders SET dates=? WHERE id=?', JSON.stringify(dates), id)
    }
    if (row.payment === 'paid' && input.received !== undefined) {
      const cents = input.received
      check(
        cents === null || (Number.isSafeInteger(cents) && cents >= 0 && cents <= 999999900),
        'Montant reçu invalide.',
      )
      db.run(
        'CREATE TABLE IF NOT EXISTS order_receipts(sale INTEGER PRIMARY KEY REFERENCES orders,cents INTEGER) STRICT',
      )
      db.run('INSERT OR REPLACE INTO order_receipts VALUES(?,?)', id, cents)
    }
    if (input.parcels) updateTracking(db, row, input)
  } else if (action === 'message') {
    check(!require('./mail-safety.cjs').pending(db, id), 'Vérifiez la nouvelle adresse e-mail avant l’envoi.', 409)
    check(JSON.parse(row.contact).contactEmail, 'Adresse client manquante.')
    check(typeof input.subject === 'string' && !/[\r\n]/.test(input.subject), 'Objet invalide.')
    const result = db.run(
      "INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(?,'message',?,?,?,?)",
      id,
      db.now(),
      JSON.parse(row.contact).contactEmail,
      text(input.subject, 150),
      text(input.body, 4000),
    )
    require('./order-files.cjs').attach(db, row, result.lastInsertRowid, input)
  } else if (action === 'refund') {
    check(row.cancelled === 1 && row.payment === 'paid', 'Remboursement non attendu.', 409)
    db.run("UPDATE orders SET payment='refunded' WHERE id=?", id)
  } else {
    check(!row.cancelled, 'Commande annulée.', 409)
    if (action === 'paid' || action === 'failed') {
      check(
        row.payment === 'due' && (action === 'paid' || ['card', 'bitcoin'].includes(row.method)),
        'Paiement déjà traité.',
        409,
      )
      check(
        db.run("UPDATE attempts SET state=? WHERE sale=? AND state='due'", action, id).changes ===
          1,
        'Tentative introuvable.',
        409,
      )
      db.run(
        "UPDATE orders SET payment=?,expires=CASE WHEN ?='paid' THEN NULL ELSE expires END WHERE id=?",
        action,
        action,
        id,
      )
      if (action === 'paid') require('./notifications.cjs').notice(db, id, 'paid')
    } else if (action === 'advance') {
      check(
        row.stage < 3 && (row.payment === 'paid' || (row.method === 'cash' && row.stage < 2)),
        'Paiement requis ou commande terminée.',
        409,
      )
      const dates = JSON.parse(row.dates)
      dates.push(day(db.now()))
      db.run('UPDATE orders SET stage=stage+1,dates=? WHERE id=?', JSON.stringify(dates), id)
    } else if (action === 'tracking') {
      updateTracking(db, row, input)
    } else if (action === 'claim') {
      check(
        !db.one("SELECT 1 FROM sqlite_master WHERE name='service_cases'") ||
          !db.one('SELECT 1 FROM service_cases WHERE claim=?', input.claim),
        'Utilisez le suivi SAV.',
      )
      check(Number.isSafeInteger(input.claim) && ['En cours', 'Clôturée'].includes(input.status))
      check(
        db.run(
          "UPDATE claims SET status=? WHERE id=? AND line IN (SELECT id FROM lines WHERE sale=?) AND status!='Clôturée'",
          input.status,
          input.claim,
          id,
        ).changes === 1,
      )
    } else check(false)
  }
  db.run('UPDATE orders SET version=version+1 WHERE id=?', id)
  db.event(actor, action, id)
}

function updateTracking(db, row, input) {
  const id = row.id
  const parcels = JSON.parse(row.parcels)
  check(!row.pickup && Array.isArray(input.parcels))
  if (input.action === 'dispatch') {
    const fixed = parcels.filter((p) => p.grams)
    check(
      input.parcels.length >= fixed.length && input.parcels.length <= fixed.length + 20,
      'Nombre de colis invalide.',
    )
    parcels.length = fixed.length
    while (parcels.length < input.parcels.length) parcels.push({})
  } else check(parcels.length === input.parcels.length)
  const seen = new Set()
  parcels.forEach((p, i) => {
    p.carrier = text(input.parcels[i]?.carrier, 90, input.action !== 'dispatch')
    p.parcelRef = text(input.parcels[i]?.parcelRef, 120, input.action !== 'dispatch')
    if (!p.parcelRef) return
    const key = p.parcelRef.toUpperCase()
    check(!seen.has(key), 'Numéro de suivi déjà utilisé.')
    seen.add(key)
  })
  db.run('UPDATE orders SET parcels=? WHERE id=?', JSON.stringify(parcels), id)
}

function saveNotes(db, id, input) {
  db.run(
    'CREATE TABLE IF NOT EXISTS dispatch_notes(sale INTEGER PRIMARY KEY REFERENCES orders, handoff TEXT, preparation TEXT, staffNote TEXT) STRICT',
  )
  db.run(
    'INSERT OR REPLACE INTO dispatch_notes VALUES(?,?,?,?)',
    id,
    text(input.handoff ?? '', 250, false),
    text(input.preparation ?? '', 1500, false),
    text(input.staffNote ?? '', 2000, false),
  )
}

function parsed(value) {
  try {
    return JSON.parse(value)
  } catch {
    return null
  }
}

function hydrateArchive(o) {
  const meta = parsed(o.metadata) || {}
  delete o.metadata
  const c = meta.checkout || {},
    a = meta.admin || {},
    d = meta.delivery || {}
  for (const l of o.lines) {
    const options = parsed(l.options)
    if (Array.isArray(options))
      l.configuration = options
        .map((x) => [x?.name, x?.value].filter(Boolean).join(' · '))
        .join(', ')
    delete l.options
  }
  Object.assign(o, {
    phone: c.shipping_phone || c.billing_phone,
    street: c.shipping_address1,
    postal: c.shipping_postal_code,
    town: c.shipping_city,
    billStreet: c.billing_address1,
    billPostal: c.billing_postal_code,
    billTown: c.billing_city,
    billName: [c.billing_first_name, c.billing_last_name].filter(Boolean).join(' '),
    customerNote: c.order_note || a.customer_note,
    staffNote: a.internal_note,
    preparation: a.fulfillment_note,
    handoff: a.pickup_details,
    parcels: a.tracking_number ? [{ carrier: a.carrier, parcelRef: a.tracking_number }] : [],
    pickup: d.method === 'pickup',
    deliveryLabel: d.label,
    fee: (Number(d.amount_cents) || 0) / 100,
    subtotalCents: o.lines.reduce((n, l) => n + l.amount, 0),
    savingCents: 0,
    promo: meta.promo?.discount_cents
      ? { code: meta.promo.code, cents: meta.promo.discount_cents }
      : null,
    manualCents: meta.manual?.discount_cents || 0,
  })
}

function saveTemplate(db, user, input) {
  const { kind, revision } = input
  if (['created', 'team', 'paid'].includes(kind))
    check(user.role === 'superadmin', 'Modèle réservé à la direction.', 403)
  check(
    [
      'update',
      'created',
      'team',
      'paid',
      'support',
      'failed',
      'complete',
      'pickup',
      'ship',
      'free',
    ].includes(kind) && Number.isSafeInteger(revision),
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS message_templates(kind TEXT PRIMARY KEY,subject TEXT NOT NULL,body TEXT NOT NULL,revision INTEGER NOT NULL) STRICT',
  )
  check(
    (db.one('SELECT revision FROM message_templates WHERE kind=?', kind)?.revision ?? 0) ===
      revision,
    'Modèle modifié ailleurs. Actualisez.',
    409,
  )
  db.run(
    'INSERT OR REPLACE INTO message_templates VALUES(?,?,?,?)',
    kind,
    text(input.subject, 150),
    text(input.body, 4000),
    revision + 1,
  )
  db.event(user.name, 'template', kind)
}

function deleteUnpaidOrder(db, user, input) {
  check(user.role === 'superadmin', 'Accès réservé au superadmin.', 403)
  const row = db.one('SELECT * FROM orders WHERE ref=?', text(input.ref, 20))
  check(row && row.version === input.version, 'Cette commande a changé. Actualisez.', 409)
  check(row.owner !== 'legacy', 'Commande historique protégée.', 409)
  check(
    row.payment !== 'paid' && row.payment !== 'refunded',
    'Impossible d’archiver une commande payée ou remboursée.',
    409,
  )
  check(row.stage === 0 || row.cancelled, 'Préparation déjà commencée.', 409)
  db.run(
    'CREATE TABLE IF NOT EXISTS order_archives(sale INTEGER PRIMARY KEY REFERENCES orders,created INTEGER NOT NULL,actor TEXT NOT NULL) STRICT',
  )
  check(
    !db.one('SELECT 1 FROM order_archives WHERE sale=?', row.id),
    'Commande déjà archivée.',
    409,
  )
  // Never delete attempts, provider mappings, or the idempotency record. A provider
  // request may already be in flight, even when no session/invoice ID exists yet.
  if (!row.cancelled) require('./orders.cjs').release(db, row.id, false)
  else db.run('UPDATE orders SET version=version+1 WHERE id=?', row.id)
  db.run('INSERT INTO order_archives VALUES(?,?,?)', row.id, db.now(), user.name)
  db.event(user.name, 'archive-order', row.ref)
}
module.exports = {
  saveTemplate,
  saveNotes,
  reconcile,
  dashboard,
  operate,
  stock,
  deleteUnpaidOrder,
}

function legacyHistory(db) {
  const history =
    db.all(`SELECT o.id,o.ref,o.status,o.amount,o.created,o.provider,json_extract(r.data,'$.metadata_json') metadata,
    json_extract(r.data,'$.customer_name') customer,json_extract(r.data,'$.customer_email') email
    FROM legacy_orders o LEFT JOIN legacy_records r ON r.kind='orders' AND r.id=CAST(o.id AS TEXT) ORDER BY o.id DESC`)
  const archive = new Map(history.map((o) => [o.id, Object.assign(o, { lines: [] })]))
  for (const { sale, ...line } of db.all(
    'SELECT sale,l.name,quantity,amount,options,p.slug product FROM legacy_lines l LEFT JOIN products p ON p.id=l.product ORDER BY sale,position',
  ))
    archive.get(sale).lines.push(line)
  for (const o of history) {
    hydrateArchive(o)
  }
  return history
}

function importHistory(db) {
  if (!db.one("SELECT 1 FROM sqlite_master WHERE name='reconciled'")) return
  db.transaction(() => require('./import-orders.cjs').importOrders(db, legacyHistory(db)))
}
module.exports.importHistory = importHistory
