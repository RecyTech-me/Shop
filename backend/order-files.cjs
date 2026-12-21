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
async function pdf(snapshot, invoice, label = null) {
  const PDF = require('pdfkit')
  const doc = new PDF(
    label === null
      ? { size: 'A4', margin: 48 }
      : { size: [(105 * 72) / 25.4, (148 * 72) / 25.4], margin: 18 },
  )
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  const { order: o, issuer: i, subtotal, saving } = snapshot
  const money = (n) => (n / 100).toFixed(2) + ' CHF'
  const heading = (t) =>
    doc
      .moveDown()
      .font('Helvetica-Bold')
      .fontSize(15)
      .fillColor('#116c49')
      .text(t)
      .font('Helvetica')
      .fontSize(11)
      .fillColor('#15392c')
  if (label !== null) {
    const from = [i.name, i.sender || i.billing].filter(Boolean).join(' · ')
    const to = [o.firstName + ' ' + o.lastName, o.street, o.postal + ' ' + o.town].join('\n')
    doc.fontSize(9).fillColor('#15392c').text(from)
    doc
      .moveDown()
      .text(
        'Commande ' +
          o.ref +
          (o.parcels.length > 1 ? ' · Colis ' + (label + 1) + '/' + o.parcels.length : ''),
      )
    doc.moveDown()
    doc.font('Helvetica-Bold')
    let size = 16
    while (size > 9 && doc.fontSize(size).heightOfString(to) > doc.page.height - doc.y - 24) size--
    doc.fontSize(size)
    doc.y = Math.max(doc.y, Math.min(190, doc.page.height - 24 - doc.heightOfString(to)))
    doc.text(to)
    doc.end()
    return finished
  }
  heading(i.name)
  doc.text([i.billing, i.support].filter(Boolean).join('\n'))
  heading((invoice ? 'Facture' : 'Bon de livraison') + ' · ' + o.ref)
  doc.text(o.dates[0].split('-').reverse().join('.')).moveDown()
  const bill = invoice && o.billStreet
  doc.text(
    [
      (invoice && o.billName) || [o.firstName, o.lastName].join(' '),
      bill ? o.billStreet : o.street,
      bill ? [o.billPostal, o.billTown].join(' ') : [o.postal, o.town].filter(Boolean).join(' '),
    ]
      .filter(Boolean)
      .join('\n'),
  )
  heading('Articles')
  for (const l of o.lines) {
    doc.text(
      l.quantity +
        ' × ' +
        l.name +
        (invoice ? '  ·  ' + money(l.amount ?? Math.round(l.unit * 100) * l.quantity) : ''),
    )
    doc.text(l.configuration)
    if (l.accessory) doc.text('Câble vidéo' + (invoice ? ' · 5.00 CHF' : ''))
    doc.moveDown()
  }
  if (invoice) {
    doc.text('Sous-total · ' + money(subtotal))
    if (o.promo) doc.text('Code ' + o.promo.code + ' · -' + money(o.promo.cents))
    if (o.manualCents) doc.text('Remise manuelle · -' + money(o.manualCents))
    if (saving) doc.text('Remise · -' + money(saving))
    if (!o.pickup) doc.text('Livraison · ' + money(Math.round(o.fee * 100)))
    heading('Total · ' + money(o.totalCents))
    doc.text({ paid: 'Payé', due: 'En attente', refunded: 'Remboursé' }[o.payment] || '')
    if (o.payment === 'due' && o.method === 'transfer' && i.iban)
      doc.text([i.holder, i.bank, i.iban, i.bic, o.ref].filter(Boolean).join('\n'))
  } else doc.text(o.pickup ? 'Retrait' : 'Livraison')
  doc.end()
  return finished
}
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
