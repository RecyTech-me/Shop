const { check } = require('./db.cjs')
const { operate } = require('./admin.cjs')

function configure(env, origin) {
  const sattleKey = env.SATTLEME_INTEGRATION_KEY?.trim()
  if (!sattleKey) return null
  check(sattleKey.startsWith('sattleme_ck_'), 'Clé sattle.me invalide.')
  return { kind: 'sattleme', key: sattleKey, origin, client: null }
}

function prepare(db) {
  require('./payment-resolution.cjs').prepare(db)
  db.run(
    `CREATE TABLE IF NOT EXISTS sattleme_invoices(attempt INTEGER PRIMARY KEY REFERENCES attempts,ref TEXT NOT NULL,invoice TEXT NOT NULL CHECK(json_valid(invoice)),url TEXT NOT NULL,state TEXT NOT NULL) STRICT`,
  )
}

async function sattleClient(service) {
  if (service.client) return service.client
  const mod = await import('@sattleme/checkout')
  service.mod = mod
  service.client = new mod.Sattleme({ key: service.key })
  return service.client
}

async function checkout(db, service, owner, ref) {
  const order = db.transaction(() => {
    const row = db.one(
      `SELECT o.*,a.id attempt,s.url,s.state FROM orders o JOIN attempts a ON a.sale=o.id AND a.state='due'
      LEFT JOIN sattleme_invoices s ON s.attempt=a.id
      WHERE o.owner=? AND o.ref=? AND o.cancelled=0 AND o.method='bitcoin' AND o.payment='due'`,
      owner,
      ref,
    )
    check(row && row.expires > db.now(), 'Réservation indisponible.', 409)
    if (row.url && row.state === 'open') return row
    check(row.expires - db.now() > 65000, 'Délai de paiement trop court.', 409)
    return row
  })
  if (order.url && order.state === 'open') return { url: order.url }
  const client = await sattleClient(service)
  const mod = service.mod || {}
  const redirectUrl = service.origin + '/#suivi/' + encodeURIComponent(ref)
  const durationSeconds = Math.min(
    3600,
    Math.max(60, Math.floor((order.expires - db.now()) / 1000)),
  )
  let invoice, checkoutUrl
  try {
    invoice = await client.createInvoice({
      ref,
      fiat: { amount: (order.total / 100).toFixed(2), currency: 'CHF' },
      durationSeconds,
      note: 'Commande ' + ref,
      checkout: true,
      redirectUrl,
    })
    checkoutUrl = invoice.checkoutUrl
  } catch (error) {
    if (mod.InvoicePendingError && error instanceof mod.InvoicePendingError && error.checkoutUrl) {
      invoice = error.invoice
      checkoutUrl = error.checkoutUrl
    } else if (mod.OrderPaidError && error instanceof mod.OrderPaidError) {
      db.transaction(() => {
        const current = db.one('SELECT * FROM orders WHERE id=?', order.id)
        // A provider ref may have been used by an earlier attempt. Keep the original mapping.
        const attempt = db.one("SELECT a.* FROM attempts a JOIN sattleme_invoices s ON s.attempt=a.id WHERE a.sale=? AND s.ref=? ORDER BY a.id LIMIT 1", order.id, ref)
          || db.one('SELECT * FROM attempts WHERE id=?', order.attempt)
        if (!current || !attempt || ['paid','refunded'].includes(attempt.state)) return
        const resolution = require('./payment-resolution.cjs')
        resolution.receipt(db, attempt.id, attempt.amount)
        if (attempt.state === 'due' && current.method === 'bitcoin' && current.payment === 'due' && !current.cancelled && current.expires > db.now()) {
          operate(db, 'bitcoin', { ref, version: current.version, action: 'paid' })
          db.event('bitcoin', 'paid', order.id)
        } else {
          resolution.markLate(db, current, attempt.id, attempt.amount)
          db.event('bitcoin', 'review', order.id)
        }
      })
      return { url: redirectUrl }
    } else {
      check(false, 'Création de facture Bitcoin interrompue. Réessayez.', 502)
    }
  }
  check(
    typeof checkoutUrl === 'string' && checkoutUrl.startsWith('https://'),
    'Paiement Bitcoin indisponible.',
    502,
  )
  db.run(
    "INSERT OR REPLACE INTO sattleme_invoices(attempt,ref,invoice,url,state) VALUES(?,?,?,?,'open')",
    order.attempt,
    ref,
    JSON.stringify(invoice),
    checkoutUrl,
  )
  check(
    db.one(
      "SELECT 1 FROM orders WHERE id=? AND cancelled=0 AND expires>? AND payment='due'",
      order.id,
      db.now(),
    ),
    'Réservation indisponible.',
    409,
  )
  return { url: checkoutUrl }
}

async function rentalCheckout(db, service, tok) {
  check(typeof tok === 'string' && tok.length >= 16 && tok.length <= 64, 'Lien invalide.', 400)
  const info = db.transaction(() => {
    const row = db.one('SELECT * FROM rentals WHERE token=?', tok)
    check(row, 'Dossier introuvable.', 404)
    const r = JSON.parse(row.body)
    check(
      row.status === 'due' && r.method === 'bitcoin' && row.expires > db.now(),
      'Paiement Bitcoin indisponible pour ce dossier.',
      409,
    )
    const dueAmount = (r.upfront || r.total) - (r.paid || 0)
    check(dueAmount > 0, 'Aucun montant à régler.', 409)
    const existing = db.one(
      "SELECT url FROM rental_sattleme WHERE rental=? AND version=? AND amount=? AND state='open' ORDER BY id DESC LIMIT 1",
      row.id,
      row.version,
      dueAmount,
    )
    if (existing?.url) return { url: existing.url }
    check(row.expires - db.now() > 65000, 'Délai de paiement trop court.', 409)
    return {
      id: row.id,
      ref: r.ref || 'L-' + row.id,
      version: row.version,
      expires: row.expires,
      dueAmount,
    }
  })
  if (info.url) return { url: info.url }
  const client = await sattleClient(service)
  const mod = service.mod || {}
  const ref = info.ref + '-v' + info.version
  const redirectUrl = service.origin + '/#devis/' + encodeURIComponent(tok)
  const durationSeconds = Math.min(3600, Math.max(60, Math.floor((info.expires - db.now()) / 1000)))
  let invoice, checkoutUrl
  try {
    invoice = await client.createInvoice({
      ref,
      fiat: { amount: (info.dueAmount / 100).toFixed(2), currency: 'CHF' },
      durationSeconds,
      note: 'Location ' + info.ref,
      checkout: true,
      redirectUrl,
    })
    checkoutUrl = invoice.checkoutUrl
  } catch (error) {
    if (mod.InvoicePendingError && error instanceof mod.InvoicePendingError && error.checkoutUrl) {
      invoice = error.invoice
      checkoutUrl = error.checkoutUrl
    } else if (mod.OrderPaidError && error instanceof mod.OrderPaidError) {
      db.transaction(() => {
        const decision = require('./rentals.cjs').settleOnline(
          db,
          info.id,
          'bitcoin',
          info.dueAmount,
          ref,
          { origin: service.origin, external: true },
        )
        db.event('bitcoin', 'rental-' + decision, info.id)
      })
      return { url: redirectUrl }
    } else {
      check(false, 'Création de facture Bitcoin interrompue. Réessayez.', 502)
    }
  }
  check(
    typeof checkoutUrl === 'string' && checkoutUrl.startsWith('https://'),
    'Paiement Bitcoin indisponible.',
    502,
  )
  db.transaction(() => {
    check(
      db.one("SELECT 1 FROM rentals WHERE id=? AND status='due' AND expires>?", info.id, db.now()),
      'Réservation indisponible.',
      409,
    )
    db.run(
      "INSERT INTO rental_sattleme(rental,ref,invoice,url,amount,version,state,created) VALUES(?,?,?,?,?,?,'open',?)",
      info.id,
      ref,
      JSON.stringify(invoice),
      checkoutUrl,
      info.dueAmount,
      info.version,
      db.now(),
    )
  })
  return { url: checkoutUrl }
}

async function pollPending(db, service) {
  if (!service) return
  const rows = db.one("SELECT 1 FROM sqlite_master WHERE name='sattleme_invoices'")
    ? db.all(
        `SELECT s.attempt,s.ref,s.invoice,o.id sale FROM sattleme_invoices s
         JOIN attempts a ON a.id=s.attempt JOIN orders o ON o.id=a.sale
         WHERE s.state='open'`,
      )
    : []
  const rentalRows = db.one("SELECT 1 FROM sqlite_master WHERE name='rental_sattleme'")
    ? db.all("SELECT id,rental,ref,invoice,amount FROM rental_sattleme WHERE state='open'")
    : []
  if (!rows.length && !rentalRows.length) return
  const client = await sattleClient(service)
  for (const row of rows) {
    let status
    try {
      status = await client.getStatus(JSON.parse(row.invoice))
    } catch {
      continue
    }
    if (status.state !== 'paid' && status.state !== 'expired') continue
    db.transaction(() => {
      const current = db.one(
        `SELECT o.*,a.state attemptState,a.amount attemptAmount,s.state invoiceState FROM sattleme_invoices s
         JOIN attempts a ON a.id=s.attempt JOIN orders o ON o.id=a.sale WHERE s.attempt=?`,
        row.attempt,
      )
      if (!current || current.invoiceState !== 'open') return
      let decision = 'review'
      if (status.state === 'paid') {
        const resolution = require('./payment-resolution.cjs')
        resolution.receipt(db, row.attempt, current.attemptAmount)
        if (
          current.attemptState === 'due' &&
          current.method === 'bitcoin' &&
          !current.cancelled &&
          current.expires > db.now()
        ) {
          operate(db, 'bitcoin', { ref: current.ref, version: current.version, action: 'paid' })
          decision = 'paid'
        } else if (['paid','refunded'].includes(current.attemptState)) {
          decision = current.attemptState
        } else {
          resolution.markLate(db, current, row.attempt, current.attemptAmount)
        }
      } else if (status.state === 'expired') {
        if (status.received && status.received !== '0') {
          decision = 'review'
        } else if (
          current.attemptState === 'due' &&
          !current.cancelled &&
          current.payment === 'due'
        ) {
          operate(db, 'bitcoin', { ref: current.ref, version: current.version, action: 'failed' })
          decision = 'failed'
        } else {
          decision = 'expired'
        }
      }
      db.run('UPDATE sattleme_invoices SET state=? WHERE attempt=?', decision, row.attempt)
      db.event('bitcoin', decision, current.id)
    })
  }
  for (const row of rentalRows) {
    let status
    try {
      status = await client.getStatus(JSON.parse(row.invoice))
    } catch {
      continue
    }
    if (status.state !== 'paid' && status.state !== 'expired') continue
    db.transaction(() => {
      const current = db.one('SELECT state FROM rental_sattleme WHERE id=?', row.id)
      if (!current || current.state !== 'open') return
      let decision = 'expired'
      if (status.state === 'paid') {
        decision = require('./rentals.cjs').settleOnline(
          db,
          row.rental,
          'bitcoin',
          row.amount,
          row.ref,
          { origin: service.origin, external: true },
        )
      } else if (status.received && status.received !== '0') {
        require('./rentals.cjs').partialBitcoin(db, row.rental, row.ref, status.received, {
          origin: service.origin, external: true,
        })
        decision = 'review'
      }
      db.run('UPDATE rental_sattleme SET state=? WHERE id=?', decision, row.id)
      db.event('bitcoin', 'rental-' + decision, row.rental)
    })
  }
}
module.exports = { configure, prepare, checkout, rentalCheckout, pollPending }
