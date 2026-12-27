const { check } = require('./db.cjs')
const { text } = require('./orders.cjs')

const exists = (db, table) => !!db.one('SELECT 1 FROM sqlite_master WHERE name=?', table)

function prepare(db) {
  db.run(`CREATE TABLE IF NOT EXISTS payment_receipts(
    attempt INTEGER PRIMARY KEY REFERENCES attempts, cents INTEGER NOT NULL CHECK(cents>=0),
    created INTEGER NOT NULL) STRICT`)
  db.run(`CREATE TABLE IF NOT EXISTS payment_resolutions(
    id INTEGER PRIMARY KEY, attempt INTEGER NOT NULL REFERENCES attempts, method TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK(outcome IN ('refunded','no-funds')),
    cents INTEGER NOT NULL CHECK(cents>=0), reference TEXT NOT NULL,
    actor TEXT NOT NULL, created INTEGER NOT NULL, UNIQUE(method,reference)) STRICT`)
  db.run("CREATE UNIQUE INDEX IF NOT EXISTS one_external_refund ON payment_resolutions(attempt) WHERE outcome='refunded'")
}

function receipt(db, attempt, cents) {
  prepare(db)
  db.run('INSERT OR IGNORE INTO payment_receipts VALUES(?,?,?)', attempt, cents, db.now())
}

function markLate(db, row, attempt, cents) {
  receipt(db, attempt, cents)
  const changed = db.run("UPDATE attempts SET state='late-paid' WHERE id=? AND state NOT IN ('paid','late-paid','refunded')", attempt)
  if (changed.changes) db.run('UPDATE orders SET version=version+1 WHERE id=?', row.id)
}

function formatCases(attempts, resolutionsByAttempt, row, staff) {
  return attempts.flatMap((a) => {
    const history = resolutionsByAttempt.get(a.id) || []
    const refund = history.find((r) => r.outcome === 'refunded')
    const verified = a.state === 'late-paid' || (row.cancelled && a.state === 'paid')
    const review = !!(a.stripeReview || a.bitcoinReview)
    const pending = !refund && (verified || review)
    if (!pending && !history.length) return []
    const status = pending ? (verified ? 'refund-due' : 'review') : refund ? 'refunded' : 'closed'
    const cents = refund?.cents ?? (verified ? a.received ?? a.amount : null)
    return [{
      method: a.method, status, cents,
      ...(staff ? {
        attempt: a.id, providerRef: a.stripeRef || a.bitcoinRef || row.ref,
        history, canRefund: a.state !== 'paid' || !!row.cancelled,
      } : {}),
    }]
  })
}

function loadCasesBatch(db, tables) {
  if (!tables.has('payment_resolutions')) return null
  const stripe = tables.has('checkout') && tables.has('stripe_events')
  const btc = tables.has('sattleme_invoices')
  const attemptsBySale = new Map()
  for (const a of db.all(`SELECT a.*,r.cents received,
    ${stripe ? '(SELECT session FROM checkout WHERE attempt=a.id)' : 'NULL'} stripeRef,
    ${btc ? '(SELECT ref FROM sattleme_invoices WHERE attempt=a.id)' : 'NULL'} bitcoinRef,
    ${stripe ? "EXISTS(SELECT 1 FROM stripe_events e JOIN checkout c ON c.session=e.session WHERE c.attempt=a.id AND e.decision='review')" : '0'} stripeReview,
    ${btc ? "EXISTS(SELECT 1 FROM sattleme_invoices s WHERE s.attempt=a.id AND s.state='review')" : '0'} bitcoinReview
    FROM attempts a LEFT JOIN payment_receipts r ON r.attempt=a.id
    WHERE a.method IN ('card','bitcoin') ORDER BY a.id`)) {
    const list = attemptsBySale.get(a.sale) || []
    list.push(a)
    attemptsBySale.set(a.sale, list)
  }
  const resolutionsByAttempt = new Map()
  for (const r of db.all('SELECT attempt,outcome,cents,reference,actor,created FROM payment_resolutions ORDER BY id')) {
    const { attempt, ...rest } = r
    const list = resolutionsByAttempt.get(attempt) || []
    list.push(rest)
    resolutionsByAttempt.set(attempt, list)
  }
  return { attemptsBySale, resolutionsByAttempt }
}

function cases(db, row, staff = false, batch = null) {
  if (batch) {
    if (!batch.paymentCases) return []
    const attempts = batch.paymentCases.attemptsBySale.get(row.id) || []
    return formatCases(attempts, batch.paymentCases.resolutionsByAttempt, row, staff)
  }
  if (!exists(db, 'payment_resolutions')) return []
  const stripe = exists(db, 'checkout') && exists(db, 'stripe_events')
  const btc = exists(db, 'sattleme_invoices')
  const attempts = db.all(`SELECT a.*,r.cents received,
    ${stripe ? "(SELECT session FROM checkout WHERE attempt=a.id)" : 'NULL'} stripeRef,
    ${btc ? "(SELECT ref FROM sattleme_invoices WHERE attempt=a.id)" : 'NULL'} bitcoinRef,
    ${stripe ? "EXISTS(SELECT 1 FROM stripe_events e JOIN checkout c ON c.session=e.session WHERE c.attempt=a.id AND e.decision='review')" : '0'} stripeReview,
    ${btc ? "EXISTS(SELECT 1 FROM sattleme_invoices s WHERE s.attempt=a.id AND s.state='review')" : '0'} bitcoinReview
    FROM attempts a LEFT JOIN payment_receipts r ON r.attempt=a.id
    WHERE a.sale=? AND a.method IN ('card','bitcoin') ORDER BY a.id`, row.id)
  const resolutionsByAttempt = new Map()
  for (const a of attempts) {
    resolutionsByAttempt.set(
      a.id,
      db.all('SELECT outcome,cents,reference,actor,created FROM payment_resolutions WHERE attempt=? ORDER BY id', a.id),
    )
  }
  return formatCases(attempts, resolutionsByAttempt, row, staff)
}

function resolve(db, user, input) {
  check(user.role === 'superadmin', 'Accès réservé au superadmin.', 403)
  const row = db.one('SELECT * FROM orders WHERE ref=?', text(input.ref, 20))
  check(row && row.version === input.version && row.owner !== 'legacy', 'Cette commande a changé. Actualisez.', 409)
  const item = cases(db, row, true).find((c) => c.attempt === input.attempt)
  check(item && ['review','refund-due'].includes(item.status), 'Paiement déjà rapproché ou introuvable.', 409)
  check(input.confirmed === true && ['refunded','no-funds'].includes(input.outcome),
    'Vérifiez le remboursement auprès du prestataire avant de l’enregistrer.')
  const reference = text(input.reference, 200)
  const refund = input.outcome === 'refunded'
  check(refund ? item.canRefund && Number.isSafeInteger(input.cents) && input.cents > 0 &&
    input.cents <= 999999900 && (item.cents === null || input.cents === item.cents)
    : item.status === 'review' && input.cents === 0,
    'Montant ou décision incompatible avec le paiement.', 409)
  check(!db.one('SELECT 1 FROM payment_resolutions WHERE method=? AND reference=?', item.method, reference),
    'Référence externe déjà enregistrée.', 409)
  db.run('INSERT INTO payment_resolutions(attempt,method,outcome,cents,reference,actor,created) VALUES(?,?,?,?,?,?,?)',
    item.attempt, item.method, input.outcome, input.cents, reference, user.name, db.now())
  if (refund) {
    const attempt = db.one('SELECT state FROM attempts WHERE id=?', item.attempt)
    db.run("UPDATE attempts SET state='refunded' WHERE id=?", item.attempt)
    // Only the cancelled order's own settlement changes its payment state, never an active sale.
    if (row.cancelled && (attempt.state === 'paid' || row.payment !== 'paid'))
      db.run("UPDATE orders SET payment='refunded' WHERE id=?", row.id)
    // An unsettled active attempt can no longer be used after reimbursement.
    if (!row.cancelled && attempt.state === 'due')
      db.run("UPDATE orders SET payment='failed' WHERE id=? AND payment='due'", row.id)
  }
  if (exists(db, 'stripe_events') && exists(db, 'checkout'))
    db.run("UPDATE stripe_events SET decision='resolved' WHERE decision='review' AND session=(SELECT session FROM checkout WHERE attempt=?)", item.attempt)
  if (exists(db, 'sattleme_invoices'))
    db.run("UPDATE sattleme_invoices SET state='resolved' WHERE attempt=? AND state='review'", item.attempt)
  db.run('UPDATE orders SET version=version+1 WHERE id=?', row.id)
  db.event(user.name, 'payment-resolution-' + input.outcome, row.id)
}

module.exports = { prepare, receipt, markLate, cases, loadCasesBatch, resolve }
