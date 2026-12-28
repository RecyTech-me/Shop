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
module.exports = { staff, prepare }
