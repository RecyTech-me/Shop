const { check } = require('./db.cjs')
const { create } = require('./orders.cjs')
const { operate } = require('./admin.cjs')
function sale(db, user, input) {
  check(['cash', 'transfer'].includes(input.method) && typeof input.paid === 'boolean')
  const owner = 'staff:' + user.name
  const existing = db.one('SELECT ref FROM orders WHERE owner=? AND request=?', owner, input.key)
  const row = create(db, owner, input)
  if (!existing) {
    if (input.paid) operate(db, user.name, { action: 'paid', ref: row.ref, version: row.version })
    db.event(user.name, 'manual-sale', row.ref)
  }
  return row.ref
}
module.exports = { sale }
