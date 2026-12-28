const { check } = require('./db.cjs')
const day = 86400000
const today = (db) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(db.now())
const plus = (date, n) => new Date(Date.parse(date) + n * day).toISOString().slice(0, 10)
const defaults = {
  gap: 1,
  quoteHours: 72,
  systems: ['Fedora|0'],
  apps: ['Firefox|0', 'LibreOffice|0'],
  delivery: 0,
  collection: 0,
  setup: 0,
}
function prepare(db) {
  require('./after-sales.cjs').prepare(db)
  db.run(
    'CREATE TABLE IF NOT EXISTS rental_config(key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS rental_modes(unit INTEGER PRIMARY KEY REFERENCES units ON DELETE CASCADE, mode TEXT NOT NULL) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS rentals(id INTEGER PRIMARY KEY,token TEXT UNIQUE,status TEXT NOT NULL,created INTEGER,expires INTEGER,version INTEGER DEFAULT 1,body TEXT NOT NULL) STRICT',
  )
  db.run(
    "CREATE TABLE IF NOT EXISTS rental_slots(unit INTEGER REFERENCES units,rental INTEGER REFERENCES rentals,start TEXT,end TEXT,state TEXT DEFAULT 'reserved',body TEXT DEFAULT '{}',PRIMARY KEY(unit,rental)) STRICT",
  )
  db.run('CREATE INDEX IF NOT EXISTS rent_by_id ON rental_slots(rental)')
  db.run(
    'CREATE TABLE IF NOT EXISTS rental_alerts(slug TEXT,email TEXT,PRIMARY KEY(slug,email)) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS rental_mail(id INTEGER PRIMARY KEY,recipient TEXT,subject TEXT,body TEXT,created INTEGER) STRICT',
  )
  if (!db.one("select 1 from sqlite_master where name='rental_free'")) {
    const original = db.one("select sql from sqlite_master where name='available'").sql
    db.run(original.replace(/\bavailable\b/i, 'rental_free'))
    db.run('DROP VIEW available')
    db.run(
      `CREATE VIEW available AS SELECT * FROM rental_free f WHERE NOT EXISTS(SELECT 1 FROM rental_modes m WHERE m.unit=f.id AND m.mode='rent') AND NOT EXISTS(SELECT 1 FROM rental_slots s WHERE s.unit=f.id AND s.state!='done')`,
    )
  }
}
const config = (db) => ({
  ...defaults,
  ...Object.fromEntries(
    db.all('SELECT * FROM rental_config').map((x) => [x.key, JSON.parse(x.value)]),
  ),
})
function save(db, key, value) {
  db.run('INSERT OR REPLACE INTO rental_config VALUES(?,?)', key, JSON.stringify(value))
}
function units(db) {
  return db.all(`SELECT f.id,f.identifier,f.variant,v.label,p.name,p.category,p.slug,p.published,coalesce(m.mode,'sale') mode
 FROM rental_free f JOIN variants v ON v.id=f.variant JOIN products p ON p.id=v.product LEFT JOIN rental_modes m ON m.unit=f.id WHERE NOT p.pack AND NOT EXISTS(SELECT 1 FROM retired_units WHERE unit=f.id) ORDER BY p.id,v.id,f.id`)
}
function number(n, max = 100000000, min = 0) {
  check(Number.isSafeInteger(n) && n >= min && n <= max, 'Montant ou quantité invalide.')
  return n
}
function staff(db, x, user) {
  if (x.action === 'product') {
    const rows = units(db).filter((u) => u.slug === x.slug)
    check(
      rows.length && rows.length === Object.keys(x.modes).length,
      'Stock modifié, actualisez la page.',
      409,
    )
    for (const u of rows) {
      const mode = x.modes[u.id]
      check(['sale', 'rent', 'both'].includes(mode))
      if (mode !== u.mode) {
        check(
          !db.one("select 1 from rental_slots where unit=? and state!='done'", u.id),
          'Cet exemplaire est déjà réservé.',
        )
        db.run('insert or replace into rental_modes values(?,?)', u.id, mode)
      }
    }
    save(db, 'p:' + x.slug, {
      rates: x.rates.map((n) => number(n, 10000000, 1)),
      deposit: number(x.deposit),
      pc: !!x.pc,
    })
    check(x.rates.length === 3)
  } else if (x.action === 'rules') {
    save(db, 'gap', number(x.gap, 60))
    save(db, 'quoteHours', number(x.quoteHours, 720, 1))
  } else check(!x.action)
  if (x.action) db.event(user.name, 'rental-' + x.action, x.slug || 'rules')
  return {
    settings: config(db),
    units: units(db),
    slots: db.all("select * from rental_slots where state!='done'"),
  }
}

function cheapest(days, [d, w, m]) {
  const dp = [0]
  for (let i = 1; i <= days; i++)
    dp[i] = Math.min(d + dp[i - 1], w + dp[Math.max(0, i - 7)], m + dp[Math.max(0, i - 30)])
  return dp[days]
}
function str(v, max = 100, optional = false) {
  check(
    typeof v === 'string' && v.length <= max && (optional || v.trim()),
    'Champ manquant ou trop long.',
  )
  return v.trim()
}
function email(v) {
  check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(str(v, 240)), 'Adresse e-mail invalide.')
  return v.trim().toLowerCase()
}
function schedule(db, s, start, end) {
  const items = new Map(),
    slots = db.all("SELECT unit,start,end,state FROM rental_slots WHERE state!='done'")
  const archived = new Set(
    db.one("select 1 from sqlite_master where name='archived_options'")
      ? db.all('select variant from archived_options').map((x) => x.variant)
      : [],
  )
  for (const u of units(db)) {
    const p = s['p:' + u.slug]
    if (!u.published || !p || u.mode === 'sale' || archived.has(u.variant)) continue
    if (!items.has(u.slug))
      items.set(u.slug, { ...p, slug: u.slug, name: u.name, ids: [], returns: [] })
    const item = items.get(u.slug),
      busy = slots.filter((v) => v.unit === u.id)
    if (
      !busy.some(
        (v) =>
          v.state === 'repair' ||
          (v.end < today(db) && v.state !== 'done') ||
          (v.start <= plus(end, s.gap) && plus(v.end, s.gap) >= start),
      )
    )
      item.ids.push(u.id)
    if (u.mode === 'both' && busy.length)
      item.returns.push(
        busy.some((v) => v.state === 'repair')
          ? ''
          : busy
              .map((v) => plus(v.end, s.gap + 1))
              .sort()
              .at(-1),
      )
  }
  return items
}
function availability(db) {
  const t = today(db)
  return [...schedule(db, config(db), t, t).values()].map(({ slug, returns }) => ({
    slug,
    eta: returns.length ? returns.filter((d) => d > t).sort()[0] || 'pending' : null,
  }))
}
function option(row) {
  const [name, price, ...rules] = row.split('|')
  return { name, price: Number(price), rules }
}
function estimate(db, x, allocate = false) {
  const s = config(db),
    now = today(db),
    start = x.start ?? plus(now, 1),
    end = x.end ?? plus(start, 6)
  for (const d of [start, end])
    check(
      typeof d === 'string' &&
        /^\d{4}-\d\d-\d\d$/.test(d) &&
        Number.isFinite(Date.parse(d)) &&
        plus(d, 0) === d,
      'Date invalide.',
    )
  const days = 1 + (Date.parse(end) - Date.parse(start)) / day
  check(start >= now && days > 0 && days <= 366, 'Choisissez une période à venir de 1 à 366 jours.')
  const items = schedule(db, s, start, end),
    systems = s.systems.map(option),
    apps = s.apps.map(option)
  const offers = [...items.values()].map(({ ids, returns, ...p }) => ({
    ...p,
    count: ids.length,
    price: cheapest(days, p.rates),
  }))
  const lines = x.lines ?? []
  check(Array.isArray(lines) && lines.length <= 60)
  let total = 0,
    deposit = 0,
    valid = true
  const groups = lines.map((g) => {
    const p = offers.find((p) => p.slug === g?.slug)
    check(p, 'Ce modèle ne fait plus partie du parc. Retirez-le du panier.')
    const qty = number(g.qty, 500, 1),
      pool = items.get(g.slug).ids
    const assigned = pool.splice(0, qty)
    if (assigned.length !== qty) valid = false
    const line = { slug: p.slug, name: p.name, qty, deposit: p.deposit * qty }
    let unit = p.price
    if (p.pc) {
      const os = systems.find((o) => o.name === g.os)
      check(os, 'Choisissez un système disponible.')
      unit += os.price
      check(Array.isArray(g.apps) && new Set(g.apps).size === g.apps.length)
      const review = []
      for (const name of g.apps) {
        const app = apps.find((a) => a.name === name)
        check(app && !app.rules.includes('-' + os.name), 'Logiciel incompatible.')
        if (app.rules.includes('?' + os.name)) review.push(name)
        else unit += app.price
      }
      Object.assign(line, {
        os: g.os,
        language: str(g.language),
        keyboard: str(g.keyboard),
        apps: g.apps,
        review,
        extra: str(g.extra || '', 500, true),
      })
    }
    line.price = unit * qty
    total += line.price
    deposit += line.deposit
    if (allocate) line.ids = assigned
    return line
  })
  const services = {}
  for (const k of ['delivery', 'collection', 'setup'])
    if (x[k] === true) {
      services[k] = s[k]
      total += s[k]
    }
  return {
    now,
    start,
    end,
    days,
    offers,
    systems,
    apps,
    groups,
    total,
    deposit,
    services,
    fees: { delivery: s.delivery, collection: s.collection, setup: s.setup },
    valid: valid && !!groups.length,
  }
}
function publicApi(db, x) {
  if (x.action === 'request') return request(db, x)
  if (x.action === 'estimate') return estimate(db, x)
  if (x.action === 'alert') {
    check(
      availability(db).some((p) => p.slug === x.slug && p.eta),
      'Aucun retour prévu.',
    )
    db.run('insert or ignore into rental_alerts values(?,?)', x.slug, email(x.email))
    return { ok: true }
  }
  check(false)
}
module.exports = { staff, prepare, publicApi, availability, estimate, cheapest }

function request(db, x) {
  const { groups, start, end, services, total, deposit, valid } = estimate(db, x)
  check(valid, 'Vérifiez les quantités disponibles.', 409)
  check(
    total === x.total && deposit === x.deposit,
    'Les tarifs ont changé. Actualisez votre estimation.',
    409,
  )
  const contact = {
    name: str(x.name, 100),
    email: email(x.email),
    address: str(x.address || '', 400, !(x.delivery || x.collection || x.setup)),
    note: str(x.note, 600, true),
  }
  const body = { groups, start, end, services, total, deposit, contact, history: [] }
  const token = require('./account.cjs').token()
  const id = db.run(
    "insert into rentals(token,status,created,body) values(?,'request',?,?)",
    token,
    db.now(),
    JSON.stringify(body),
  ).lastInsertRowid
  db.event('customer', 'rental-request', id)
  db.run(
    'insert into rental_mail(recipient,subject,body,created) values(?,?,?,?)',
    contact.email,
    'Demande L-' + id,
    'Votre demande est enregistrée. Suivi : /#devis/' + token,
    db.now(),
  )
  return { id, token }
}
