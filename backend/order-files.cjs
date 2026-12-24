const { check } = require('./db.cjs')
const { issuer } = require('./admin-settings.cjs')
const { read } = require('./orders.cjs')

function prepare(db) {
  db.run(
    'CREATE TABLE IF NOT EXISTS mail_documents(mail INTEGER PRIMARY KEY REFERENCES mail,invoice INTEGER,delivery INTEGER,snapshot TEXT NOT NULL) STRICT',
  )
}

function attach(db, row, id, input) {
  if (!input.invoice && !input.delivery) return
  check(!row.cancelled && row.payment !== 'failed', 'Documents indisponibles.')
  prepare(db)
  const order = read(db, row)
  delete order.requests
  delete order.customerNote
  const snapshot = { order, issuer: issuer(db), subtotal: row.subtotal, saving: row.saving }
  db.run(
    'INSERT INTO mail_documents VALUES(?,?,?,?)',
    id,
    Number(input.invoice === true),
    Number(input.delivery === true),
    JSON.stringify(snapshot),
  )
}

async function printable(db, ref, type, parcel) {
  const row = db.one('SELECT * FROM orders WHERE ref=?', ref)
  check(row && !row.cancelled && row.payment !== 'failed', 'Document indisponible.', 404)
  const order = read(db, row)
  if (type === 'etiquette')
    check(
      !order.pickup &&
        order.street &&
        order.postal &&
        order.town &&
        parcel >= 0 &&
        parcel < Math.max(1, order.parcels.length),
      'Étiquette indisponible.',
      404,
    )
  return pdf(
    { order, issuer: issuer(db), subtotal: row.subtotal, saving: row.saving },
    type === 'facture',
    type === 'etiquette' ? parcel : null,
  )
}
const { pdf } = require('./paper.cjs')

async function files(db, id) {
  if (!db.one("SELECT 1 FROM sqlite_master WHERE name='mail_documents'")) return []
  const row = db.one('SELECT * FROM mail_documents WHERE mail=?', id)
  if (!row) return []
  const snapshot = JSON.parse(row.snapshot)
  const list = []
  for (const k of ['invoice', 'delivery'])
    if (row[k])
      list.push({
        filename: (k === 'invoice' ? 'facture-' : 'livraison-') + snapshot.order.ref + '.pdf',
        contentType: 'application/pdf',
        content: await pdf(snapshot, k === 'invoice'),
      })
  return list
}
module.exports = { prepare, attach, files, printable }
