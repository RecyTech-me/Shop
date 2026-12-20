const { check } = require('./db.cjs')
const { operate } = require('./admin.cjs')
const { createSwissBitcoinPayService, mapSwissBitcoinPayStatus } = require('./swiss-bitcoin-pay.cjs')

function configure(env, origin) {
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
  return createSwissBitcoinPayService({ apiKey, webhookSecret, apiUrl, baseUrl: () => origin })
}
function prepare(db) {
  db.run(
    `CREATE TABLE IF NOT EXISTS bitcoin_invoices(attempt INTEGER PRIMARY KEY REFERENCES attempts,invoice TEXT UNIQUE,url TEXT,state TEXT NOT NULL) STRICT`,
  )
}
async function checkout(db, service, owner, ref) {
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
module.exports = { configure, prepare, checkout, webhook }
