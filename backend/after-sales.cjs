const { check } = require('./db.cjs')
const { text } = require('./orders.cjs')

function prepare(db) {
  db.run(`CREATE TABLE IF NOT EXISTS service_cases(
 claim INTEGER PRIMARY KEY REFERENCES claims,unit INTEGER REFERENCES units,serial TEXT, disposition TEXT,
 refund INTEGER NOT NULL DEFAULT 0,recorded INTEGER NOT NULL DEFAULT 0,history TEXT NOT NULL DEFAULT '[]') STRICT`)
  db.run(
    'CREATE TABLE IF NOT EXISTS retired_units(unit INTEGER PRIMARY KEY REFERENCES units,reason TEXT NOT NULL) STRICT',
  )
}

function details(db, o, batch = null) {
  for (const r of o.requests) {
    const s = batch ? batch.serviceCases.get(r.id) : db.one('SELECT * FROM service_cases WHERE claim=?', r.id)
    if (s) Object.assign(r, s, { history: JSON.parse(s.history) })
  }
  return o
}

function processCase(db, actor, row, input) {
  const { step, claim } = input
  check(!row.cancelled && row.stage === 3 && Number.isSafeInteger(claim))
  const c = db.one(
    'SELECT c.status,c.line FROM claims c JOIN lines l ON l.id=c.line WHERE c.id=? AND l.sale=?',
    claim,
    row.id,
  )
  check(c && !['Clôturée', 'Refusée'].includes(c.status), 'Demande inactive.', 409)
  db.run('INSERT OR IGNORE INTO service_cases(claim) VALUES(?)', claim)
  const r = db.one('SELECT * FROM service_cases WHERE claim=?', claim)
  const note = text(input.note ?? '', 500, false)
  const total = db.one(
    'SELECT coalesce(sum(s.refund),0) n FROM service_cases s JOIN claims c ON c.id=s.claim JOIN lines l ON l.id=c.line WHERE l.sale=?',
    row.id,
  ).n
  let status = c.status,
    label
  if (['accept', 'refuse'].includes(step)) {
    check(['Demande enregistrée', 'En cours'].includes(status))
    if (step === 'accept' && row.owner === 'legacy') {
      r.serial = text(input.serial || '', 60, false) || null
      status = 'Retour attendu'
      label = 'Acceptée · Vente historique'
    } else if (step === 'accept') {
      check(typeof input.serial === 'string')
      const u = db.one(
        `SELECT u.* FROM allocations a JOIN units u ON a.unit=u.id WHERE a.line=? AND a.released IS NULL AND u.identifier=?`,
        c.line,
        input.serial,
      )
      check(
        u &&
          !db.one(
            "SELECT 1 FROM service_cases s JOIN claims c ON c.id=s.claim WHERE unit=? AND c.status IN ('Retour attendu','À contrôler')",
            u.id,
          ),
        'Exemplaire indisponible.',
        409,
      )
      r.unit = u.id
      r.serial = u.identifier
      status = 'Retour attendu'
      label = 'Acceptée · ' + r.serial
    } else {
      check(note, 'Motif de refus requis.')
      label = status = 'Refusée'
    }
  } else if (step === 'receive') {
    check(
      status === 'Retour attendu' &&
        (row.owner === 'legacy' ||
          db.one(
            'SELECT 1 FROM allocations WHERE line=? AND unit=? AND released IS NULL',
            c.line,
            r.unit,
          )),
    )
    status = 'À contrôler'
    label = 'Article reçu'
  } else {
    check(status === 'À contrôler')
    if (step === 'dispose') {
      check(!r.disposition && ['stock', 'client', 'exit'].includes(input.destination))
      r.disposition = input.destination
      if (row.owner === 'legacy')
        check(
          r.disposition !== 'stock',
          'Vérifiez cet appareil dans Stock avant toute remise en vente.',
        )
      else if (r.disposition !== 'client') {
        check(
          db.run(
            'UPDATE allocations SET released=? WHERE line=? AND unit=? AND released IS NULL',
            db.now(),
            c.line,
            r.unit,
          ).changes === 1,
          'Attribution modifiée.',
          409,
        )
        if (r.disposition === 'exit') retire(db, r.unit, note)
        db.event(actor, r.disposition === 'exit' ? 'exit-unit' : 'return-unit', r.unit)
      }
      label = { client: 'Restitué au client', stock: 'Remis en stock', exit: 'Sorti du stock' }[
        r.disposition
      ]
    } else if (step === 'plan') {
      check(
        row.payment === 'paid' &&
          !r.refund &&
          Number.isSafeInteger(input.cents) &&
          input.cents > 0 &&
          input.cents <= row.total - total,
        'Montant non remboursable.',
      )
      r.refund = input.cents
      label = 'Remboursement prévu'
    } else if (step === 'undo' || step === 'record') {
      check(r.refund && !r.recorded && row.payment === 'paid')
      if (step === 'undo') {
        label = 'Prévision annulée'
        r.refund = 0
      } else {
        r.recorded = 1
        label = 'Remboursement externe confirmé'
        if (
          total === row.total &&
          !db.one(
            'SELECT 1 FROM service_cases s JOIN claims c ON c.id=s.claim JOIN lines l ON l.id=c.line WHERE l.sale=? AND s.claim<>? AND s.refund>0 AND s.recorded=0',
            row.id,
            claim,
          )
        )
          db.run("UPDATE orders SET payment='refunded' WHERE id=?", row.id)
      }
    } else if (step === 'close') {
      check(r.disposition && (!r.refund || r.recorded), 'Terminez le contrôle et le remboursement.')
      label = status = 'Clôturée'
    } else check(false)
  }
  const events = JSON.parse(r.history)
  events.unshift({
    actor,
    created: db.now(),
    label,
    note,
    cents: ['plan', 'record'].includes(step) ? r.refund : 0,
  })
  db.run(
    'UPDATE service_cases SET unit=?,serial=?,disposition=?,refund=?,recorded=?,history=? WHERE claim=?',
    r.unit,
    r.serial,
    r.disposition,
    r.refund,
    r.recorded,
    JSON.stringify(events),
    claim,
  )
  db.run('UPDATE claims SET status=? WHERE id=?', status, claim)
}

function retire(db, unit, reason) {
  check(reason, 'Motif de sortie requis.')
  db.run('INSERT INTO retired_units VALUES(?,?)', unit, reason)
  db.run('UPDATE units SET blocked=1 WHERE id=?', unit)
}
module.exports = { prepare, processCase, details, retire }
