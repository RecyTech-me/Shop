const { check } = require('./db.cjs')
const { read, text, day } = require('./orders.cjs')
const { productList, categories } = require('./products.cjs')
function dashboard(db) {
  const orders = db.all('SELECT * FROM orders ORDER BY id DESC LIMIT 100').map((row) => ({
    ...read(db, row, true),
    mail: db.all(
      "SELECT recipient,subject,created FROM mail WHERE sale=? AND kind='message' ORDER BY id DESC",
      row.id,
    ),
  }))
  return {
    orders,
    products: productList(db),
    categories: categories.map(([name]) => name),
    stock: db.all(
      `SELECT v.id,p.name,v.label,v.cents,count(a.id) available FROM variants v JOIN products p ON v.product=p.id LEFT JOIN available a ON a.variant=v.id WHERE NOT p.pack GROUP BY v.id ORDER BY p.id,v.id`,
    ),
  }
}
function stock(db, actor, input) {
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
  const serial = text(input.serial ?? '', 100, false)
  check(serial || input.noSerial === true, 'Indiquez le numéro de série ou confirmez son absence.')
  const identifier = serial || 'INT-' + crypto.randomUUID()
  check(
    db.run(
      'INSERT INTO units(variant,identifier,kind) VALUES(?,?,?) ON CONFLICT DO NOTHING',
      variant.id,
      identifier,
      serial ? 'serial' : 'internal',
    ).changes,
    'Identifiant déjà enregistré.',
    409,
  )
  db.event(actor, 'add-unit', variant.id)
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
module.exports = { dashboard, operate, stock }
