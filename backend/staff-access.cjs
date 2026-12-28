const { check } = require('./db.cjs')
const { token, derive } = require('./account.cjs')
const { timingSafeEqual } = require('node:crypto')
const scopes = ['orders', 'catalog', 'promotions', 'stats', 'templates', 'settings']

function prepare(db) {
  db.run(
    'CREATE TABLE IF NOT EXISTS staff_access(name TEXT PRIMARY KEY COLLATE NOCASE REFERENCES staff,rights TEXT NOT NULL,paused INTEGER NOT NULL,revision INTEGER NOT NULL) STRICT',
  )
}

function access(db, user) {
  if (user.role === 'superadmin') return { ...user, rights: scopes, paused: false, revision: 0 }
  const v = db.one('SELECT * FROM staff_access WHERE name=?', user.name)
  return {
    ...user,
    rights: v ? JSON.parse(v.rights) : scopes.slice(0, -1),
    paused: !!v?.paused,
    revision: v?.revision || 0,
  }
}

function checkRoute(user, url) {
  const scope = {
    order: 'orders',
    sale: 'orders',
    lifecycle: 'catalog',
    product: 'catalog',
    stock: 'catalog',
    category: 'catalog',
    promotion: 'promotions',
    link: 'stats',
    template: 'templates',
    issuer: 'settings',
    rules: 'settings',
  }[url.split('/')[3]]
  check(!user.paused, 'Compte suspendu.', 401)
  if (scope) check(user.rights.includes(scope), 'Accès refusé.', 403)
}

function restrict(view, user) {
  const allowed = (k) => user.rights.includes(k)
  if (!allowed('orders')) {
    for (const key of ['orders', 'history'])
      view[key] = allowed('stats')
        ? view[key].map((o) => ({
            ref: o.ref,
            id: o.id,
            provider: o.provider,
            status: o.status,
            received: o.received,
            immediate: o.immediate,
            amount: o.amount,
            totalCents: o.totalCents,
            created: o.created,
            payment: o.payment,
            paymentCases: o.paymentCases?.map(({ method,status,cents }) => ({ method,status,cents })) || [],
            method: o.method,
            pickup: o.pickup,
            stage: o.stage,
            cancelled: o.cancelled,
            dates: o.dates,
            requests:
              o.requests?.map((r) => ({
                refund: r.refund,
                recorded: r.recorded,
                status: r.status,
              })) || [],
            promo: o.promo,
            lines: o.lines.map((l) => ({
              name: l.name,
              quantity: l.quantity,
              price: l.price,
              cents: l.cents,
            })),
          }))
        : []
    view.reviews = []
  }
  if (!allowed('catalog')) {
    view.movements = []
    view.issues = []
    view.tagOptions = []
    if (!allowed('orders')) view.stock = []
    else
      view.stock = view.stock
        .filter((g) => view.products.some((p) => p.id === g.product && p.published))
        .map((g) => ({ ...g, units: g.units.filter((u) => !u.blocked && !u.ref) }))
    if (!allowed('orders') && !allowed('promotions')) {
      view.products = []
      view.photos = []
      view.tags = []
    } else view.products = view.products.filter((p) => p.published)
  }
  if (!allowed('stats')) {
    view.shareLinks = { links: [], clicks: [], sources: {} }
    view.traffic = { daily: [], referrers: [], products: [] }
    view.rentalStats = { dossiers: [] }
  }
  if (!allowed('templates') && !allowed('orders')) view.templates = []
  if (!allowed('promotions') && !allowed('orders') && !allowed('stats')) view.campaigns = []
  if (!allowed('settings') && !allowed('orders'))
    view.issuer = { name: view.issuer.name, support: view.issuer.support }
  return { ...view, rights: user.rights }
}
// Hash outside the SQLite write lock. Recheck session, role and revisions inside it.
async function change(db, admin, user, input, staffMode) {
  const own = input.action === 'password'
  check(
    own || (staffMode && user.role === 'superadmin' && ['create', 'update'].includes(input.action)),
    'Accès refusé.',
    403,
  )
  const name = own ? user.name : input.name?.trim()
  check(
    typeof name === 'string' && name.length > 0 && name.length <= 256 && !/[\x00-\x1f]/.test(name),
    'Identifiant invalide.',
  )
  const table = staffMode ? 'staff' : 'accounts'
  const old = db.one('SELECT * FROM ' + table + ' WHERE name=?', name)
  if (own) {
    check(
      old && typeof input.current === 'string' && input.current.length <= 512 && old.legacy !== 1,
    )
    const computed = await derive(input.current, old.salt)
    check(
      timingSafeEqual(computed, Buffer.from(old.verifier, 'hex')),
      'Mot de passe actuel incorrect.',
      403,
    )
  } else {
    check(
      input.action === 'create' ? !old : old?.role === 'admin',
      'Compte protégé ou identifiant déjà utilisé.',
      409,
    )
    check(
      Array.isArray(input.rights) &&
        input.rights.every((k) => scopes.includes(k)) &&
        typeof input.paused === 'boolean',
    )
  }
  let salt, verifier
  if (own || input.action === 'create' || input.password) {
    check(
      typeof input.password === 'string' &&
        input.password.length >= 14 &&
        input.password.length <= 256,
      'Mot de passe de 14 à 256 caractères requis.',
    )
    salt = token()
    verifier = (await derive(input.password, salt)).toString('hex')
  }
  db.transaction(() => {
    check(
      db.one(
        "SELECT 1 FROM sessions WHERE digest=? AND actor='admin' AND expires>?",
        admin,
        db.now(),
      ),
      'Reconnectez-vous.',
      401,
    )
    if (!own)
      check(
        db.one("SELECT 1 FROM staff WHERE name=? AND role='superadmin'", user.name),
        'Accès refusé.',
        403,
      )
    if (!old)
      db.run(
        'INSERT INTO staff(name,role,salt,verifier,legacy) VALUES(?,?,?,?,0)',
        name,
        'admin',
        salt,
        verifier,
      )
    else if (verifier)
      check(
        db.run(
          'UPDATE ' +
            table +
            ' SET salt=?,verifier=?' +
            (staffMode ? ',legacy=0' : '') +
            ' WHERE name=? AND verifier=?',
          salt,
          verifier,
          name,
          old.verifier,
        ).changes,
        'Compte modifié.',
        409,
      )
    if (!own) {
      check(
        access(db, { name, role: 'admin' }).revision === input.revision,
        'Compte modifié. Actualisez.',
        409,
      )
      db.run(
        'INSERT OR REPLACE INTO staff_access VALUES(?,?,?,?)',
        name,
        JSON.stringify(input.rights),
        Number(input.paused),
        input.revision + 1,
      )
    }
    if (staffMode)
      db.run(
        'DELETE FROM sessions WHERE digest IN (SELECT digest FROM staff_sessions WHERE name=? COLLATE NOCASE)',
        name,
      )
    else db.run("DELETE FROM sessions WHERE actor='admin'")
    db.event(user.name, 'staff-' + input.action, name)
  })
}
module.exports = { access, prepare, restrict, change, checkRoute }
