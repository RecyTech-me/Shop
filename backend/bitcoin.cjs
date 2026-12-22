const { check } = require('./db.cjs')
const { operate } = require('./admin.cjs')
const { createSwissBitcoinPayService, mapSwissBitcoinPayStatus } = require('./swiss-bitcoin-pay.cjs')

function configure(env, origin) {
  const sattleKey = env.SATTLEME_INTEGRATION_KEY?.trim()
  if (sattleKey) {
    check(sattleKey.startsWith('sattleme_ck_'), 'Clé sattle.me invalide.')
    return { kind: 'sattleme', key: sattleKey, origin, client: null }
  }
  const apiKey = env.SWISS_BITCOIN_PAY_API_KEY,
    webhookSecret = env.SWISS_BITCOIN_PAY_WEBHOOK_SECRET
  if (!apiKey && !webhookSecret) return null
  const apiUrl = env.SWISS_BITCOIN_PAY_API_URL || 'https://api.swiss-bitcoin-pay.ch'
  check(
    apiKey?.trim() &&
      webhookSecret?.trim() &&
      new URL(apiUrl).origin === apiUrl.replace(/\/$/, '') &&
      apiUrl.startsWith('https://'),
    'Configuration Bitcoin incomplète.',
  )
  return {
    kind: 'sbp',
    ...createSwissBitcoinPayService({ apiKey, webhookSecret, apiUrl, baseUrl: () => origin }),
  }
}
function prepare(db) {
  db.run(
    `CREATE TABLE IF NOT EXISTS bitcoin_invoices(attempt INTEGER PRIMARY KEY REFERENCES attempts,invoice TEXT UNIQUE,url TEXT,state TEXT NOT NULL) STRICT`,
  )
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
async function checkoutSattleme(db, service, owner, ref) {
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
  const durationSeconds = Math.min(3600, Math.max(60, Math.floor((order.expires - db.now()) / 1000)))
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
        if (current && current.payment === 'due' && !current.cancelled) {
          operate(db, 'bitcoin', { ref, version: current.version, action: 'paid' })
          db.event('bitcoin', 'paid', order.id)
        }
      })
      return { url: redirectUrl }
    } else {
      check(false, 'Création de facture Bitcoin interrompue. Réessayez.', 502)
    }
  }
  check(typeof checkoutUrl === 'string' && checkoutUrl.startsWith('https://'), 'Paiement Bitcoin indisponible.', 502)
  db.run(
    "INSERT OR REPLACE INTO sattleme_invoices(attempt,ref,invoice,url,state) VALUES(?,?,?,?,'open')",
    order.attempt,
    ref,
    JSON.stringify(invoice),
    checkoutUrl,
  )
  check(
    db.one("SELECT 1 FROM orders WHERE id=? AND cancelled=0 AND expires>? AND payment='due'", order.id, db.now()),
    'Réservation indisponible.',
    409,
  )
  return { url: checkoutUrl }
}
async function pollPending(db, service) {
  if (service?.kind !== 'sattleme') return
  if (!db.one("SELECT 1 FROM sqlite_master WHERE name='sattleme_invoices'")) return
  const rows = db.all(
    `SELECT s.attempt,s.ref,s.invoice,o.id sale FROM sattleme_invoices s
     JOIN attempts a ON a.id=s.attempt JOIN orders o ON o.id=a.sale
     WHERE s.state='open'`,
  )
  if (!rows.length) return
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
        `SELECT o.*,a.state attemptState,s.state invoiceState FROM sattleme_invoices s
         JOIN attempts a ON a.id=s.attempt JOIN orders o ON o.id=a.sale WHERE s.attempt=?`,
        row.attempt,
      )
      if (!current || current.invoiceState !== 'open') return
      let decision = 'review'
      if (status.state === 'paid') {
        if (
          current.attemptState === 'due' &&
          current.method === 'bitcoin' &&
          !current.cancelled &&
          current.expires > db.now()
        ) {
          operate(db, 'bitcoin', { ref: current.ref, version: current.version, action: 'paid' })
          decision = 'paid'
        }
      } else if (status.state === 'expired') {
        if (status.received && status.received !== '0') {
          decision = 'review'
        } else if (current.attemptState === 'due' && !current.cancelled && current.payment === 'due') {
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
}
async function checkout(db, service, owner, ref) {
  if (service.kind === 'sattleme') return checkoutSattleme(db, service, owner, ref)
  const order = db.transaction(() => {
    const row = db.one(
      `SELECT o.*,a.id attempt,b.url,b.state FROM orders o JOIN attempts a ON a.sale=o.id AND a.state='due'
    LEFT JOIN bitcoin_invoices b ON b.attempt=a.id WHERE o.owner=? AND o.ref=? AND o.cancelled=0 AND o.method='bitcoin' AND o.payment='due'`,
      owner,
      ref,
    )
    check(row && row.expires > db.now(), 'Réservation indisponible.', 409)
    if (row.url && row.state === 'open') return row
    check(!row.state, 'Facture en cours de vérification. Ne renouvelez pas le paiement.', 409)
    check(row.expires - db.now() > 610000, 'Délai de paiement trop court.', 409)
    db.run("INSERT INTO bitcoin_invoices(attempt,state) VALUES(?,'creating')", row.attempt)
    return row
  })
  if (order.url) return { url: order.url }
  let invoice
  try {
    invoice = await service.createInvoice({
      order_number: ref,
      amount_cents: order.total,
      currency: 'CHF',
      customer_email: JSON.parse(order.contact).contactEmail,
    })
  } catch (error) {
    db.transaction(() => {
      db.run("UPDATE bitcoin_invoices SET state='review' WHERE attempt=?", order.attempt)
      if (error.providerOutcomeKnownFailed) {
        const current = db.one('SELECT * FROM orders WHERE id=?', order.id)
        if (!current.cancelled && current.payment === 'due') {
          operate(db, 'bitcoin', { ref, version: current.version, action: 'failed' })
          db.run("UPDATE bitcoin_invoices SET state='failed' WHERE attempt=?", order.attempt)
        }
      }
    })
    check(false, 'Création de facture interrompue. Actualisez le suivi.', 502)
  }
  db.run(
    "UPDATE bitcoin_invoices SET invoice=?,url=?,state='open' WHERE attempt=?",
    invoice.id,
    invoice.checkoutUrl,
    order.attempt,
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
  return { url: invoice.checkoutUrl }
}
async function webhook(db, service, headers, raw) {
  if (service.kind === 'sattleme') return
  check(service.verifyWebhook({ headers, body: raw }), 'Notification invalide.', 403)
  let data
  try {
    data = JSON.parse(raw.toString())
  } catch {
    check(false)
  }
  const id = data?.id ?? data?.invoice?.id
  check(typeof id === 'string' && id.length > 0 && id.length <= 256)
  check(db.one('SELECT 1 FROM bitcoin_invoices WHERE invoice=?', id), 'Facture à rapprocher.', 409)
  // Never rely on a status sent by the browser or on the notification alone.
  const invoice = await service.fetchInvoice(id)
  const status = mapSwissBitcoinPayStatus(invoice)
  if (status === 'pending') return
  db.transaction(() => {
    const row = db.one(
      `SELECT o.*,a.state attemptState,b.state FROM bitcoin_invoices b JOIN attempts a ON a.id=b.attempt JOIN orders o ON o.id=a.sale WHERE b.invoice=?`,
      id,
    )
    if (row.state === 'paid' || row.state === status) return
    const matches =
      invoice.id === id &&
      (!invoice.extra?.orderNumber || invoice.extra.orderNumber === row.ref) &&
      (!invoice.unit || invoice.unit === 'CHF') &&
      (invoice.amount == null || Math.round(Number(invoice.amount) * 100) === row.total)
    let decision = 'review'
    if (
      matches &&
      row.state === 'open' &&
      row.attemptState === 'due' &&
      row.method === 'bitcoin' &&
      !row.cancelled &&
      row.expires > db.now()
    ) {
      operate(db, 'bitcoin', { ref: row.ref, version: row.version, action: status })
      decision = status
    }
    db.run('UPDATE bitcoin_invoices SET state=? WHERE invoice=?', decision, id)
    db.event('bitcoin', decision, row.id)
  })
}
module.exports = { configure, prepare, checkout, webhook, pollPending }
