const { check } = require('./db.cjs')
const { day } = require('./orders.cjs')

// A historical sale has no inventory allocation. Keep the mandatory variant FK
// on an unpublished, non-stock pack, never on a guessed live configuration.
function importOrders(db, history) {
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='notify_created'"))
    require('./providers.cjs').prepareNotices(db)
  for (const o of history) {
    const existing = db.one(
      "SELECT ref FROM orders WHERE owner='legacy' AND request=?",
      String(o.id),
    )
    if (existing) {
      check(existing.ref === o.ref, 'Référence historique modifiée.')
      continue
    }
    check(!db.one('SELECT 1 FROM orders WHERE ref=?', o.ref), 'Conflit de référence historique.')
    const created = Date.parse(
      o.created.includes(' ') ? o.created.replace(' ', 'T') + 'Z' : o.created,
    )
    const method = {
      stripe: 'card',
      swissbitcoinpay: 'bitcoin',
      manual: 'transfer',
      transfer: 'transfer',
      cash: 'cash',
    }[o.provider]
    check(
      Number.isFinite(created) &&
        method &&
        ['paid', 'completed', 'cancelled', 'failed'].includes(o.status),
      'Commande historique non reconnue.',
    )
    const fee = Math.max(Math.round(o.fee * 100), o.amount - o.subtotalCents)
    const discount = (o.promo?.cents || 0) + o.manualCents
    const saving = o.subtotalCents + fee - o.amount - discount
    const contact = {
      legacyId: o.id,
      legacyMethod: o.provider === 'manual' ? 'manual' : method,
      legacyPromo: o.promo,
      firstName: o.customer || 'Client',
      lastName: '',
      contactEmail: o.email || '',
      phone: o.phone || '',
      street: o.street || '',
      town: o.town || '',
      postal: o.postal || '',
      billName: o.billName,
      billPostal: o.billPostal,
      billTown: o.billTown,
      billStreet: o.billStreet,
      customerNote: o.customerNote,
      staffNote: o.staffNote,
      preparation: o.preparation,
      handoff: o.handoff,
      deliveryLabel: o.deliveryLabel,
      legacyLines: o.lines.map((l) => ({ amount: l.amount, product: l.product })),
    }
    const { lastInsertRowid: sale } = db.run(
      `INSERT INTO orders(ref,owner,request,fingerprint,created,stage,cancelled,pickup,contact,dates,parcels,method,payment,discount,subtotal,fee,saving,total)
 VALUES(?,'legacy',?,'legacy',?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      o.ref,
      String(o.id),
      created,
      o.status === 'completed' ? 3 : 0,
      Number(o.status === 'cancelled'),
      Number(o.pickup || method === 'cash'),
      JSON.stringify(contact),
      JSON.stringify([day(created)]),
      JSON.stringify(o.parcels),
      method,
      o.status === 'failed' ? 'failed' : o.status === 'cancelled' ? 'due' : 'paid',
      discount,
      o.subtotalCents,
      fee,
      saving,
      o.amount,
    )
    if (
      o.lines.length &&
      !db.one(
        "SELECT 1 FROM variants v JOIN products p ON p.id=v.product WHERE v.id=-1 AND p.id=-1 AND p.slug='__historique__' AND p.published=0",
      )
    ) {
      db.run("INSERT INTO products VALUES(-1,'__historique__','Historique',0,'','',1,0)")
      db.run("INSERT INTO variants VALUES(-1,-1,'legacy','Historique',0,0)")
    }
    for (const l of o.lines)
      db.run(
        'INSERT INTO lines(sale,variant,name,label,unit,quantity,addon) VALUES(?,-1,?,?,?,?,0)',
        sale,
        l.name || 'Article historique',
        l.configuration || '',
        Math.round(l.amount / l.quantity),
        l.quantity,
      )
    check(
      !db.one('SELECT 1 FROM mail WHERE sale=?', sale) &&
        !db.one('SELECT 1 FROM attempts WHERE sale=?', sale) &&
        !db.one('SELECT 1 FROM allocations a JOIN lines l ON l.id=a.line WHERE l.sale=?', sale),
      'Effet de bord pendant la migration.',
    )
    db.event('migration', 'import-order', sale)
  }
}
module.exports = { importOrders }
