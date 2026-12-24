const { check } = require('./db.cjs')
const { create } = require('./orders.cjs')
const { operate, saveNotes } = require('./admin.cjs')

function sale(db, user, input) {
  const external = ['card', 'bitcoin'].includes(input.method)
  check(
    ['cash', 'transfer'].includes(input.method) ||
      (external && input.paid === true && input.externalReceipt === true),
    'Confirmez le paiement externe.',
  )
  check(typeof input.paid === 'boolean')
  const owner = 'staff:' + user.name
  const existing = db.one('SELECT ref FROM orders WHERE owner=? AND request=?', owner, input.key)
  check(
    !input.immediate || (input.pickup === true && input.paid === true),
    'Paiement requis pour une remise immédiate.',
  )
  const row = create(db, owner, input, true)
  if (!existing) {
    if (input.paid) operate(db, user.name, { action: 'paid', ref: row.ref, version: row.version })
    const { id } = db.one('SELECT id FROM orders WHERE ref=?', row.ref)
    if (input.memo) saveNotes(db, id, { staffNote: input.memo })
    if (input.immediate) {
      for (let step = 1; step <= 3; step++)
        operate(db, user.name, { action: 'advance', ref: row.ref, version: row.version + step })
      db.event(user.name, 'immediate-sale', row.ref)
    }
    if (external) db.event(user.name, 'external-receipt', row.ref)
    db.event(user.name, 'manual-sale', row.ref)
  }
  return row.ref
}
module.exports = { sale }
