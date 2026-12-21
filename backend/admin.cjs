const { isLatitude, tagOptions, assignTags } = require('./service-tags.cjs')
const { check } = require('./db.cjs')
const { read, text, day } = require('./orders.cjs')
const { productList, categories } = require('./products.cjs')
function dashboard(db) {
  const dispatch = new Map(
    db.one("SELECT 1 FROM sqlite_master WHERE name='dispatch_notes'")
      ? db.all('SELECT * FROM dispatch_notes').map(({ sale, ...notes }) => [sale, notes])
      : [],
  )
  const immediate = new Set(
    db.all("SELECT target FROM events WHERE action='immediate-sale'").map((e) => e.target),
  )
  const delivery = db.one("SELECT 1 FROM sqlite_master WHERE name='delivery'")
  const orders = db.all('SELECT * FROM orders ORDER BY id DESC').map((row) => ({
    ...read(db, row, true),
    immediate: immediate.has(row.ref),
    created: row.created,
    subtotalCents: row.subtotal,
    savingCents: row.saving,
    ...dispatch.get(row.id),
    mail: db.all(
      `SELECT recipient,subject,body,created,${delivery ? 'd.sent' : 'NULL sent'} FROM mail m ${delivery ? 'LEFT JOIN delivery d ON m.id=d.id' : ''} WHERE sale=? AND kind IN ('message','notice') ORDER BY m.id DESC`,
      row.id,
    ),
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
    SELECT u.*,o.ref FROM units u
    LEFT JOIN allocations a ON a.unit=u.id AND a.released IS NULL
    LEFT JOIN lines l ON l.id=a.line LEFT JOIN orders o ON o.id=l.sale
    ORDER BY u.id DESC`)) {
    const item = index.get(unit.variant)
    item.units.push(unit)
    if (!unit.ref && !unit.blocked) item.available++
  }
  const migrated = db.one("SELECT 1 FROM sqlite_master WHERE name='reconciled'")
  if (migrated && db.one("SELECT 1 FROM sqlite_master WHERE name='shared_stock'"))
    for (const { variant, pool } of db.all('SELECT * FROM shared_stock')) {
      const item = index.get(variant)
      item.pool = pool
      item.available = index.get(pool).available
    }
  const history = migrated
    ? db.all(`SELECT o.id,o.ref,o.status,o.amount,o.created,o.provider,json_extract(r.data,'$.metadata_json') metadata,
    json_extract(r.data,'$.customer_name') customer,json_extract(r.data,'$.customer_email') email
    FROM legacy_orders o LEFT JOIN legacy_records r ON r.kind='orders' AND r.id=CAST(o.id AS TEXT) ORDER BY o.id DESC`)
    : []
  const archive = new Map(history.map((o) => [o.id, Object.assign(o, { lines: [] })]))
  if (migrated)
    for (const { sale, ...line } of db.all(
      'SELECT sale,l.name,quantity,amount,options,p.slug product FROM legacy_lines l LEFT JOIN products p ON p.id=l.product ORDER BY sale,position',
    ))
      archive.get(sale).lines.push(line)
  for (const o of history) {
    hydrateArchive(o)
    o.mail = []
  }
  if (migrated)
    for (const m of db.all(
      `SELECT json_extract(data,'$.order_id') sale,json_extract(data,'$.kind') audience,json_extract(data,'$.status') status,json_extract(data,'$.sent_at') sent FROM legacy_records WHERE kind='mail_outbox' ORDER BY sent DESC`,
    ))
      archive.get(Number(m.sale))?.mail.push(m)
  const products = productList(db)
  return {
    issuer: require('./admin-settings.cjs').issuer(db),
    templates: db.one("SELECT 1 FROM sqlite_master WHERE name='message_templates'")
      ? db.all('SELECT * FROM message_templates')
      : [],
    tagOptions: products.filter(isLatitude).map((p) => tagOptions(db, p.id)),
    movements: db.all(
      "SELECT created,actor,action,target FROM events WHERE action IN ('block','unblock','add-unit','price','reconcile','resume-stock','assign-tag') ORDER BY id DESC LIMIT 200",
    ),
    photos: db.one("SELECT 1 FROM sqlite_master WHERE name='product_photos'")
      ? db.all('SELECT product,position FROM product_photos ORDER BY product,position')
      : [],
    campaigns: require('./campaigns.cjs').list(db),
    history,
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
    categories: categories.map(([name]) => name),
    stock,
  }
}
function reconcile(db, user, input) {
  check(user.role === 'superadmin', 'Accès réservé au superadmin.', 403)
  check(
    Number.isSafeInteger(input.issue) && db.one("SELECT 1 FROM sqlite_master WHERE name='reconciled'"),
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
  check(Number.isSafeInteger(input.variant))
  const variant = db.one(
    'SELECT v.id FROM variants v JOIN products p ON p.id=v.product WHERE v.id=? AND NOT p.pack',
    input.variant,
  )
  check(variant)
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
    check(serial || input.noSerial === true, 'Indiquez le numéro de série ou confirmez son absence.')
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
  if (action === 'open-case') {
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
    if (input.parcels) updateTracking(db, row, input)
  } else if (action === 'message') {
    db.run(
      "INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(?,'message',?,?,?,?)",
      id,
      db.now(),
      JSON.parse(row.contact).contactEmail,
      text(input.subject, 150),
      text(input.body, 4000),
    )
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
        db.run("UPDATE attempts SET state=? WHERE sale=? AND state='due'", action, id).changes === 1,
        'Tentative introuvable.',
        409,
      )
      db.run(
        "UPDATE orders SET payment=?,expires=CASE WHEN ?='paid' THEN NULL ELSE expires END WHERE id=?",
        action,
        action,
        id,
      )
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
  check(!row.pickup && Array.isArray(input.parcels) && parcels.length === input.parcels.length)
  const seen = new Set()
  parcels.forEach((p, i) => {
    p.carrier = text(input.parcels[i]?.carrier, 90)
    p.parcelRef = text(input.parcels[i]?.parcelRef, 120)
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
      l.configuration = options.map((x) => [x?.name, x?.value].filter(Boolean).join(' · ')).join(', ')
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
  check(['update', 'pickup', 'ship', 'free'].includes(kind) && Number.isSafeInteger(revision))
  db.run(
    'CREATE TABLE IF NOT EXISTS message_templates(kind TEXT PRIMARY KEY,subject TEXT NOT NULL,body TEXT NOT NULL,revision INTEGER NOT NULL) STRICT',
  )
  check(
    (db.one('SELECT revision FROM message_templates WHERE kind=?', kind)?.revision ?? 0) === revision,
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
module.exports = { saveTemplate, saveNotes, reconcile, dashboard, operate, stock }
