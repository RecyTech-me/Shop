const { isLatitude, tagOptions, assignTags } = require('./service-tags.cjs')
const { check } = require('./db.cjs')
const { read, text, day } = require('./orders.cjs')
const { productList, categories } = require('./products.cjs')
function dashboard(db) {
  const orders = db.all('SELECT * FROM orders ORDER BY id DESC').map((row) => ({
    ...read(db, row, true),
    created: row.created,
    mail: db.all(
      "SELECT recipient,subject,created FROM mail WHERE sale=? AND kind='message' ORDER BY id DESC",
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
    ? db.all(`SELECT o.id,o.ref,o.status,o.amount,o.created,o.provider,
    json_extract(r.data,'$.customer_name') customer,json_extract(r.data,'$.customer_email') email
    FROM legacy_orders o LEFT JOIN legacy_records r ON r.kind='orders' AND r.id=CAST(o.id AS TEXT) ORDER BY o.id DESC`)
    : []
  const archive = new Map(history.map((o) => [o.id, Object.assign(o, { lines: [] })]))
  if (migrated)
    for (const { sale, ...line } of db.all(
      'SELECT sale,name,quantity,amount FROM legacy_lines ORDER BY sale,position',
    ))
      archive.get(sale).lines.push(line)
  const products = productList(db)
  return {
    tagOptions: products.filter(isLatitude).map((p) => tagOptions(db, p.id)),
    movements: db.all(
      "SELECT created,actor,action,target FROM events WHERE action IN ('block','unblock','add-unit','price','reconcile','resume-stock','assign-tag') ORDER BY id DESC LIMIT 200",
    ),
    photos: db.one("SELECT 1 FROM sqlite_master WHERE name='product_photos'")
      ? db.all('SELECT product,min(position) position FROM product_photos GROUP BY product')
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
  if (action === 'message') {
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
module.exports = { reconcile, dashboard, operate, stock }
