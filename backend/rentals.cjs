const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { check } = require('./db.cjs')
const ops = require('./rental-operations.cjs')
const day = 86400000
const today = (db) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(db.now())
const plus = (date, n) => new Date(Date.parse(date) + n * day).toISOString().slice(0, 10)
const defaults = {
  gap: 1,
  onlineHours: 48,
  transferDays: 5,
  quoteHours: 72,
  systems: ['Fedora|0'],
  apps: ['Firefox|0', 'LibreOffice|0'],
  delivery: 0,
  collection: 0,
  setup: 0,
  lateFee: 0,
  reminders: [2, 1, 3],
  templates: {},
}
function prepare(db) {
  db.run(
    'CREATE TABLE IF NOT EXISTS rental_photos(id INTEGER PRIMARY KEY,rental INTEGER REFERENCES rentals,unit INTEGER REFERENCES units,content BLOB,created INTEGER) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS rental_photo_files(id INTEGER PRIMARY KEY REFERENCES rental_photos ON DELETE CASCADE,filename TEXT NOT NULL) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS rental_checkout(session TEXT PRIMARY KEY,rental INTEGER NOT NULL REFERENCES rentals,url TEXT NOT NULL,amount INTEGER NOT NULL,version INTEGER NOT NULL,expires INTEGER NOT NULL,created INTEGER NOT NULL) STRICT',
  )
  db.run(
    "CREATE TABLE IF NOT EXISTS rental_sattleme(id INTEGER PRIMARY KEY,rental INTEGER NOT NULL REFERENCES rentals,ref TEXT NOT NULL,invoice TEXT NOT NULL CHECK(json_valid(invoice)),url TEXT NOT NULL,amount INTEGER NOT NULL,version INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'open',created INTEGER NOT NULL) STRICT",
  )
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
  db.run(
    'CREATE TABLE IF NOT EXISTS rental_mail_delivery(id INTEGER PRIMARY KEY REFERENCES rental_mail,sent INTEGER,tries INTEGER NOT NULL DEFAULT 0,due INTEGER,lease TEXT) STRICT',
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
function makeRef(db) {
  for (let i = 0; i < 8; i++) {
    const candidate = 'L-' + randomUUID().slice(0, 8).toUpperCase()
    if (!db.one("SELECT 1 FROM rentals WHERE json_extract(body,'$.ref')=?", candidate))
      return candidate
  }
  return 'L-' + randomUUID().slice(0, 12).toUpperCase()
}
function staff(db, x, user, ctx = {}) {
  let skipped = [],
    createdId = null,
    createdRef = null
  if (x.action === 'create') {
    const { groups, start, end, services, total, deposit, valid } = estimate(db, x)
    check(valid, 'Vérifiez les quantités disponibles pour cette période.', 409)
    const contact = {
      name: str(x.name, 100),
      email: email(x.email),
      phone: str(x.phone || '', 40, true),
      address: str(x.address || '', 400, true),
      note: str(x.note || '', 600, true),
    }
    createdRef = makeRef(db)
    const body = {
      ref: createdRef,
      groups,
      start,
      end,
      services,
      total,
      deposit,
      contact,
      history: [{ at: db.now(), actor: user.name, action: 'create' }],
    }
    const token = require('./account.cjs').token()
    createdId = db.run(
      "insert into rentals(token,status,created,body) values(?,'request',?,?)",
      token,
      db.now(),
      JSON.stringify(body),
    ).lastInsertRowid
  } else if (x.action === 'product') {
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
  } else if (x.action === 'catalog') {
    for (const key of ['systems', 'apps']) {
      const list = x[key]
      check(Array.isArray(list) && list.length <= 100 && (key === 'apps' || list.length))
      const names = new Set()
      save(
        db,
        key,
        list.map((row) => {
          const name = str(row.name, 64)
          check(!name.includes('|') && !names.has(name), 'Nom vide, en double ou invalide.')
          names.add(name)
          const rules =
            key === 'apps'
              ? row.rules.filter(
                  (rule) =>
                    ['-', '?'].includes(rule[0]) && x.systems.some((o) => o.name === rule.slice(1)),
                )
              : []
          return [name, number(row.price), ...rules].join('|')
        }),
      )
    }
  } else if (x.action === 'template') {
    const templates = config(db).templates
    const list = (k) => x[k].map((t) => ({ name: str(t.name, 120), required: !!t.required }))
    const before = list('before'),
      after = list('after')
    check(before.length && after.length, 'Ajoutez un contrôle par étape.')
    templates[number(x.category, 40, 1)] = { before, after }
    save(db, 'templates', templates)
  } else if (x.action === 'rules') {
    save(db, 'onlineHours', number(x.onlineHours, 720, 1))
    save(db, 'transferDays', number(x.transferDays, 90, 1))
    for (const k of ['delivery', 'collection', 'setup', 'lateFee']) save(db, k, number(x[k]))
    check(x.reminders.length === 3)
    save(
      db,
      'reminders',
      x.reminders.map((n) => number(n, 60, 1)),
    )
    save(db, 'gap', number(x.gap, 60))
    save(db, 'quoteHours', number(x.quoteHours, 720, 1))
  } else if (x.action) skipped = change(db, x, user, ctx) || []
  if (x.action) db.event(user.name, 'rental-' + x.action, createdId ?? (x.slug || 'rules'))
  const hasDelivery = !!db.one("select 1 from sqlite_master where name='rental_mail_delivery'")
  return {
    skipped,
    ...(createdId != null ? { createdId, createdRef } : {}),
    external: !!ctx.external,
    card: !!ctx.card,
    bitcoin: !!ctx.bitcoin,
    ...ops.delays(db, config(db), today(db)),
    today: today(db),
    photos: db.all('select id,rental,unit from rental_photos'),
    records: db.all('select * from rentals order by id desc').map(load),
    labels,
    messages: db.all(
      `select m.*,${hasDelivery ? 'd.sent,d.tries' : 'null sent,0 tries'} from rental_mail m ${hasDelivery ? 'left join rental_mail_delivery d on d.id=m.id' : ''} order by m.id desc limit 50`,
    ),
    categories: require('../front/shared/fixtures.js').categories.map((c) => c[0]),
    settings: config(db),
    units: units(db),
    slots: ops.list(db, config(db)),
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
function takeUnits(item, qty, variantId = null) {
  if (!item) return []
  const picked = []
  for (let i = 0; i < item.unitList.length && picked.length < qty; ) {
    if (!variantId || item.unitList[i].variant === variantId) {
      picked.push(item.unitList.splice(i, 1)[0].id)
    } else i++
  }
  if (picked.length) {
    const taken = new Set(picked)
    item.ids = item.ids.filter((id) => !taken.has(id))
  }
  return picked
}
function schedule(db, s, start, end) {
  const items = new Map(),
    slots = db.all(
      "SELECT unit,start,end,state FROM rental_slots WHERE state!='done' OR end>=?",
      plus(start, -s.gap),
    )
  const current = today(db),
    until = plus(end, s.gap)
  const archived = new Set(
    db.one("select 1 from sqlite_master where name='archived_options'")
      ? db.all('select variant from archived_options').map((x) => x.variant)
      : [],
  )
  for (const u of units(db)) {
    const p = s['p:' + u.slug]
    if (!u.published || !p || u.mode === 'sale' || archived.has(u.variant)) continue
    if (!items.has(u.slug))
      items.set(u.slug, {
        ...p,
        slug: u.slug,
        name: u.name,
        ids: [],
        unitList: [],
        variants: new Map(),
        returns: [],
      })
    const item = items.get(u.slug),
      busy = slots.filter((v) => v.unit === u.id)
    if (!item.variants.has(u.variant))
      item.variants.set(u.variant, { id: u.variant, label: u.label, count: 0 })
    if (
      !busy.some(
        (v) =>
          v.state === 'repair' ||
          (v.end < current && v.state !== 'done') ||
          (v.start <= until && plus(v.end, s.gap) >= start),
      )
    ) {
      item.ids.push(u.id)
      item.unitList.push({ id: u.id, variant: u.variant, label: u.label })
      item.variants.get(u.variant).count++
    }
    const held = busy.filter((a) => a.state !== 'done')
    if (u.mode === 'both' && held.length)
      item.returns.push(
        held.some((v) => v.state === 'repair' || v.end < current)
          ? ''
          : held
              .map((v) => plus(v.end, s.gap + 1))
              .sort()
              .at(-1),
      )
  }
  return items
}
function availability(db) {
  const t = today(db)
  return [...schedule(db, config(db), t, t).values()].map(({ slug, returns, rates }) => ({
    dayRate: rates[0],
    slug,
    eta: returns.length ? returns.filter((d) => d > t).sort()[0] || 'pending' : null,
  }))
}
function option(row) {
  const [name, price, ...rules] = row.split('|')
  return { name, price: Number(price), rules }
}
function estimate(db, x) {
  const s = config(db),
    now = today(db),
    start = x.start ?? plus(now, 1),
    end = x.end ?? (Number.isFinite(Date.parse(start)) ? plus(start, 6) : '')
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
  const offers = [...items.values()].map(({ ids, unitList, variants, returns, ...p }) => ({
    ...p,
    count: ids.length,
    variants: [...variants.values()],
    price: cheapest(days, p.rates),
  }))
  const lines = x.lines ?? []
  check(Array.isArray(lines) && lines.length <= 60)
  let total = 0,
    deposit = 0,
    valid = true
  const groups = new Array(lines.length)
  const allocOrder = lines
    .map((g, i) => ({ g, i }))
    .sort((a, b) => (b.g?.variant ? 1 : 0) - (a.g?.variant ? 1 : 0))
  for (const { g, i } of allocOrder) {
    check(g && typeof g === 'object')
    const p = offers.find((p) => p.slug === g?.slug)
    check(p, 'Ce modèle ne fait plus partie du parc. Retirez-le du panier.')
    const qty = number(g.qty, 500, 1)
    let vid = null,
      vlabel = null
    if (g.variant != null && g.variant !== '') {
      vid = number(Number(g.variant), 100000000, 1)
      const vinfo = p.variants.find((v) => v.id === vid)
      check(vinfo, 'Configuration indisponible pour ce modèle.')
      vlabel = vinfo.label
    }
    const assigned = takeUnits(items.get(g.slug), qty, vid)
    if (assigned.length !== qty) valid = false
    const line = {
      slug: p.slug,
      name: p.name,
      qty,
      deposit: p.deposit * qty,
      ...(vid ? { variant: vid, variantLabel: vlabel } : {}),
    }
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
    groups[i] = line
  }
  // Include automatic allocations in the remaining quantities shown by “Louer tout”.
  for (const offer of offers) {
    const units = items.get(offer.slug).unitList
    for (const v of offer.variants)
      v.remaining = units.filter((u) => u.variant === v.id).length
  }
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
function originOf(ctx) {
  return String(ctx?.origin || (ctx?.external ? 'https://shop.recytech.me' : '')).replace(/\/$/, '')
}
function publicApi(db, x, ctx = {}) {
  if (['view', 'accept', 'decline', 'submitted', 'cancel'].includes(x.action))
    return customer(db, x, ctx)
  if (x.action === 'request') return request(db, x, ctx)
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
function stats(db) {
  if (!db.one("select 1 from sqlite_master where name='rentals'")) return { dossiers: [] }
  const swissDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' })
  const dossiers = db.all('select * from rentals order by id desc').map((row) => {
    const r = load(row)
    const retained = (r.ledger || [])
      .filter((l) => l.kind === 'retain')
      .reduce((n, l) => n + (l.amount || 0), 0)
    const day = swissDay.format(r.created)
    const movements = (r.ledger || []).map(({ at, kind, amount, method, fee }) => ({
      day: swissDay.format(at),
      kind,
      amount,
      ...(method ? { method } : {}),
      ...(Number.isSafeInteger(fee) ? { fee } : {}),
    }))
    return {
      movements,
      id: r.id,
      ref: r.ref,
      created: r.created,
      day,
      start: r.start,
      end: r.end,
      status: r.status,
      label: labels[r.status] || r.status,
      client: r.contact?.name || '',
      total: r.total || 0,
      paid: r.paid || 0,
      deposit: r.deposit || 0,
      balance: r.balance || 0,
      penalty: r.penalty || 0,
      retained,
      units: (r.groups || []).reduce((n, g) => n + (g.qty || 0), 0),
    }
  })
  return { dossiers }
}

async function document(db, { id, token }) {
  const row =
    token != null
      ? db.one('select * from rentals where token=?', str(token, 64))
      : db.one('select * from rentals where id=?', number(id))
  const r = loadRequired(row)
  const slots = db
    .all(
      'select a.body,u.identifier,v.label variantLabel from rental_slots a join units u on u.id=a.unit join variants v on v.id=u.variant where a.rental=? order by a.unit',
      r.id,
    )
    .map((s) => ({ ...JSON.parse(s.body), identifier: s.identifier, variantLabel: s.variantLabel }))
  const issuer = require('./admin-settings.cjs').issuer(db)
  return require('./paper.cjs').rentalPdf({
    rental: r,
    issuer,
    slots,
    label: labels[r.status] || r.status,
  })
}

function settleOnline(db, rentalId, method, amount, providerRef, ctx = {}) {
  const row = db.one('select * from rentals where id=?', rentalId)
  if (!row) return 'missing'
  const r = load(row)
  if ((r.ledger || []).some((l) => l.ref && l.ref === providerRef)) return 'duplicate'
  const actor = method === 'card' ? 'stripe' : 'bitcoin'
  r.paid = (r.paid || 0) + amount
  ;(r.ledger ??= []).push({
    at: db.now(),
    amount,
    method,
    note: 'Paiement en ligne · ' + providerRef,
    kind: 'payment',
    ref: providerRef,
    ...(Number.isSafeInteger(ctx.fee) ? { fee: ctx.fee } : {}),
  })
  const onTime =
    ['due', 'review'].includes(r.status) &&
    r.method === method &&
    (!r.expires || r.expires > db.now())
  if (onTime) {
    const clear = r.paid >= (r.upfront || r.total)
    record(
      db,
      r,
      clear ? 'confirmed' : r.status,
      actor,
      clear ? 'online-paid' : 'online-partial',
      clear ? null : r.expires,
      ctx,
    )
    return clear ? 'paid' : 'partial'
  }
  const nextStatus = r.status === 'due' ? 'review' : r.status
  record(db, r, nextStatus, actor, 'online-late', null, ctx)
  const teamEmail = require('./notifications.cjs').options(db).notifyEmail
  if (teamEmail) {
    mail(
      db,
      teamEmail,
      'Paiement en ligne tardif · Location ' + r.ref,
      'Un règlement en ligne (' +
        (amount / 100).toFixed(2) +
        ' CHF via ' +
        actor +
        ', réf. ' +
        providerRef +
        ') a été reçu sur le dossier ' +
        r.ref +
        ' (statut : ' +
        (labels[nextStatus] || nextStatus) +
        '). Vérifiez le dossier dans l’administration : ' +
        originOf(ctx) +
        '/admin#locations/dossiers/' +
        r.id,
    )
  }
  return 'review'
}

function partialBitcoin(db, id, ref, received, ctx) {
  const r = loadRequired(db.one('SELECT * FROM rentals WHERE id=?', id))
  // Keep the native amount for reconciliation. Only staff can book the CHF equivalent.
  ;(r.bitcoinReceipts ??= []).push({ ref, received, at: db.now() })
  const status = r.status === 'due' ? 'review' : r.status
  record(db, r, status, 'bitcoin', 'bitcoin-partial', null, ctx)
}

module.exports = {
  partialBitcoin,
  staff,
  prepare,
  publicApi,
  availability,
  estimate,
  cheapest,
  stats,
  document,
  settleOnline,
}

function request(db, x, ctx = {}) {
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
    phone: str(x.phone || '', 40, true),
    address: str(x.address || '', 400, !(x.delivery || x.collection || x.setup)),
    note: str(x.note, 600, true),
  }
  const ref = makeRef(db)
  const body = { ref, groups, start, end, services, total, deposit, contact, history: [] }
  const token = require('./account.cjs').token()
  const id = db.run(
    "insert into rentals(token,status,created,body) values(?,'request',?,?)",
    token,
    db.now(),
    JSON.stringify(body),
  ).lastInsertRowid
  db.event('customer', 'rental-request', id)
  if (ctx.owner) require('./share-links.cjs').attributeRental(db, ctx.owner, id)
  const link = originOf(ctx) + '/#devis/' + token
  const fmt = (d) => d.split('-').reverse().join('.')
  mail(
    db,
    contact.email,
    'Demande de location ' + ref,
    'Bonjour ' +
      contact.name +
      ',\n\nVotre demande de location ' +
      ref +
      ' (du ' +
      fmt(start) +
      ' au ' +
      fmt(end) +
      ') a bien été enregistrée.\nRecyTech va vérifier votre configuration et vous envoyer un devis définitif.\n\nSuivre ma demande : ' +
      link +
      '\n\nBien à vous,\nL’équipe RecyTech',
  )
  const teamEmail = require('./notifications.cjs').options(db).notifyEmail
  if (teamEmail) {
    mail(
      db,
      teamEmail,
      'Nouvelle demande de location ' + ref,
      contact.name +
        ' (' +
        contact.email +
        (contact.phone ? ' · ' + contact.phone : '') +
        ')\nPériode : du ' +
        fmt(start) +
        ' au ' +
        fmt(end) +
        '\nEstimation : ' +
        (total / 100).toFixed(2) +
        ' CHF\n\nOuvrir dans l’administration : ' +
        originOf(ctx) +
        '/admin#locations/dossiers/' +
        id,
    )
  }
  return { id, ref, token }
}

function mail(db, to, subject, body) {
  const id = db.run(
    'insert into rental_mail(recipient,subject,body,created) values(?,?,?,?)',
    to,
    subject,
    body,
    db.now(),
  ).lastInsertRowid
  if (db.one("select 1 from sqlite_master where name='rental_mail_delivery'"))
    db.run('insert into rental_mail_delivery(id,due) values(?,?)', id, db.now())
}
function load(row) {
  const parsed = JSON.parse(row.body)
  return { ...row, ...parsed, ref: parsed.ref || 'L-' + row.id, body: undefined }
}
function record(db, r, status, actor, action, expires = null, ctx = {}, forceMail = false) {
  const { id, created, token, version, status: old, expires: prev, ...body } = r
  const ref = body.ref || 'L-' + id
  body.history.push({ at: db.now(), actor, action })
  db.run(
    'update rentals set body=?,version=version+1,status=?,expires=? where id=?',
    JSON.stringify(body),
    status,
    expires,
    id,
  )
  db.event(actor, 'rental-' + action, id)
  if (['cancelled', 'expired', 'declined'].includes(status))
    db.run('delete from rental_slots where rental=?', id)
  if (status !== old || forceMail) {
    const link = originOf(ctx) + '/#devis/' + token
    const lines = [
      'Bonjour ' + (r.contact?.name || '') + ',',
      '',
      'Statut de votre dossier ' + ref + ' : ' + labels[status] + '.',
    ]
    if (status === 'quote') {
      lines.push(
        'Total : ' +
          (r.total / 100).toFixed(2) +
          ' CHF · Caution remboursable : ' +
          (r.deposit / 100).toFixed(2) +
          ' CHF.',
      )
      if (r.message) lines.push('', r.message)
    } else if (status === 'due' && r.method === 'transfer') {
      const bank = require('./admin-settings.cjs').issuer(db)
      if (bank.iban)
        lines.push(
          '',
          'Coordonnées de virement :',
          'Titulaire : ' + bank.holder,
          'Banque : ' + bank.bank,
          'IBAN : ' + bank.iban,
          'Référence : ' + ref,
        )
    }
    lines.push('', 'Consulter votre dossier : ' + link, '', 'Bien à vous,', 'L’équipe RecyTech')
    mail(
      db,
      r.contact.email,
      'Location ' + ref + ' · ' + (forceMail && status === 'quote' ? 'Devis mis à jour' : labels[status]),
      lines.join('\n'),
    )
  }
}
const labels = {
  request: 'Demande reçue',
  quote: 'Devis à valider',
  expired: 'Devis expiré',
  declined: 'Devis refusé',
  cancelled: 'Annulée',
  confirmed: 'Confirmée',
  due: 'Paiement attendu',
  review: 'Paiement à vérifier',
  out: 'En location',
  done: 'Terminée',
}
function change(db, x, user, ctx = {}) {
  const r = loadRequired(db.one('select * from rentals where id=?', number(x.id)))
  check(r.version === x.version, 'Dossier modifié, actualisez la page.', 409)
  if (x.action === 'operate') {
    const out = ops.operate(db, config(db), r, x, user, today(db))
    record(db, r, out.status, user.name, 'operate', null, ctx)
    return out.skipped
  }
  if (x.action === 'swap') {
    check(['confirmed', 'quote', 'due', 'review', 'out'].includes(r.status))
    ops.reassign(db, r, x, user, schedule(db, config(db), r.start, r.end))
    return record(db, r, r.status, user.name, 'swap', r.expires, ctx)
  }
  if (x.action === 'penalty') {
    const max = ops.delays(db, config(db), today(db)).fees[r.id]
    check(max > 0 && r.penalty == null)
    r.penalty = number(x.amount, max)
    r.total += r.penalty
    record(db, r, r.status, user.name, 'penalty', r.expires, ctx)
    return
  }
  if (x.action === 'quote' || x.action === 'revise') {
    const revising = x.action === 'revise'
    check(
      r.status === (revising ? 'quote' : 'request') && r.start >= today(db),
      'Demande expirée ou déjà traitée.',
    )
    const s = config(db)
    if (!revising) {
      const items = schedule(db, s, r.start, r.end)
      if (x.quantities) {
        check(Array.isArray(x.quantities) && x.quantities.length === r.groups.length)
        r.groups = r.groups
          .map((g, i) => {
            const qty = number(x.quantities[i], g.qty)
            return {
              ...g,
              qty,
              deposit: Math.round((g.deposit / g.qty) * qty),
              price: Math.round((g.price / g.qty) * qty),
            }
          })
          .filter((g) => g.qty)
        check(r.groups.length, 'Conservez au moins un appareil.')
        r.total =
          r.groups.reduce((n, g) => n + g.price, 0) +
          Object.values(r.services).reduce((a, b) => a + b, 0)
      }
      const allocOrder = r.groups
        .map((g, i) => ({ g, i }))
        .sort((a, b) => (b.g.variant ? 1 : 0) - (a.g.variant ? 1 : 0))
      for (const { g, i } of allocOrder) {
        const ids = takeUnits(items.get(g.slug), g.qty, g.variant)
        check(
          ids.length === g.qty,
          'Quantité insuffisante pour ' + g.name + '. Aucun appareil bloqué.',
          409,
        )
        for (const id of ids)
          db.run(
            'insert into rental_slots(unit,rental,start,end,body) values(?,?,?,?,?)',
            id,
            r.id,
            r.start,
            r.end,
            JSON.stringify({
              group: i,
              tasks: ops.tasks(
                s,
                db.one('select p.category from products p where slug=?', g.slug).category,
                g,
              ),
            }),
          )
      }
      r.estimate = r.total
      r.paid = 0
      r.balance = 0
      r.ledger = []
    }
    r.total = number(x.total)
    r.deposit = number(x.deposit)
    r.message = str(x.message, 1000, true)
    check(['advance', 'part', 'pickup', 'invoice'].includes(x.terms))
    r.terms = x.terms
    if (x.terms === 'part')
      check(r.total >= 2, 'Un acompte nécessite un montant total supérieur à 0.01 CHF.')
    r.upfront =
      x.terms === 'part' ? number(x.advance, r.total - 1, 1) : x.terms === 'advance' ? r.total : 0
    check(
      Array.isArray(x.methods) &&
        x.methods.length &&
        x.methods.every((m) => ['cash', 'card', 'bitcoin', 'transfer'].includes(m)),
    )
    r.methods = x.methods.filter((m) => {
      if (r.upfront && m === 'cash') return false
      if (ctx.external && r.upfront && m === 'card' && !ctx.card) return false
      if (ctx.external && r.upfront && m === 'bitcoin' && !ctx.bitcoin) return false
      return true
    })
    check(
      r.methods.length,
      ctx.external && r.upfront
        ? 'Activez un moyen de paiement en ligne disponible (virement, Stripe ou Bitcoin).'
        : 'Activez un moyen de paiement à distance.',
    )
    r.onlineHours = s.onlineHours
    r.transferDays = s.transferDays
    let expires = db.now() + number(x.hours, 720, 1) * 3600000
    // A quote can never be accepted after the first rental day in Zurich.
    const cutoff = Date.parse(plus(r.start, 1))
    const localHour = Number(
      new Intl.DateTimeFormat('fr-CH', {
        timeZone: 'Europe/Zurich',
        hour: '2-digit',
        hourCycle: 'h23',
      })
        .format(cutoff)
        .slice(0, 2),
    )
    expires = Math.min(expires, cutoff - localHour * 3600000)
    record(db, r, 'quote', user.name, x.action, expires, ctx, revising)
  } else if (
    ['payment', 'refund-payment', 'receive', 'refund', 'retain', 'extend', 'retry'].includes(
      x.action,
    )
  ) {
    const lateRefund = r.status === 'cancelled' && x.action === 'refund-payment'
    check(lateRefund || ['confirmed', 'out', 'done', 'due', 'review'].includes(r.status))
    if (x.action === 'extend' || x.action === 'retry') {
      check(r.status === (x.action === 'extend' ? 'due' : 'review'))
      r.reminded = false
      return record(
        db,
        r,
        'due',
        user.name,
        x.action,
        Math.max(db.now(), r.expires || 0) + number(x.hours, 720, 1) * 3600000,
        ctx,
      )
    }
    const amount = number(x.amount, 100000000, 1)
    const note = str(x.note, 300, !['retain', 'refund', 'refund-payment'].includes(x.action))
    check(['cash', 'card', 'bitcoin', 'transfer'].includes(x.method))
    if (x.action === 'payment') {
      check(
        r.methods.includes(x.method) && amount <= r.total - (r.paid || 0),
        'Vérifiez le montant et le mode de paiement.',
      )
      r.paid = (r.paid || 0) + amount
    } else if (x.action === 'refund-payment') {
      check(amount <= (r.paid || 0), 'Montant supérieur au paiement encaissé.')
      r.paid = (r.paid || 0) - amount
    } else {
      r.balance = (r.balance || 0) + (x.action === 'receive' ? amount : -amount)
      check(r.balance >= 0 && r.balance <= r.deposit, 'Montant supérieur au solde de caution.')
    }
    ;(r.ledger ??= []).push({ at: db.now(), amount, method: x.method, note, kind: x.action })
    const clear =
      x.action === 'payment' && ['review', 'due'].includes(r.status) && r.paid >= r.upfront
    record(db, r, clear ? 'confirmed' : r.status, user.name, x.action, clear ? null : r.expires, ctx)
  } else if (x.action === 'cancel') {
    check(['request', 'quote', 'confirmed', 'due', 'review'].includes(r.status))
    check(!r.paid && !r.balance, 'Régularisez les montants encaissés avant annulation.')
    record(db, r, 'cancelled', user.name, 'cancel', null, ctx)
  } else check(false)
}
function loadRequired(row) {
  check(row, 'Dossier introuvable.', 404)
  return load(row)
}
function customer(db, x, ctx = {}) {
  const get = () => loadRequired(db.one('select * from rentals where token=?', str(x.token, 64)))
  let r = get()
  if (x.action === 'cancel') {
    check(r.status === 'request' && r.version === x.version, 'Demande déjà traitée.', 409)
    record(db, r, 'cancelled', 'customer', 'cancel', null, ctx)
    r = get()
  } else if (x.action === 'submitted') {
    check(r.status === 'due' && r.version === x.version && r.expires > db.now())
    if (ctx.external) check(r.method === 'transfer', 'Déclaration réservée aux virements.')
    record(db, r, 'review', 'customer', 'submitted', null, ctx)
    r = get()
  } else if (x.action !== 'view') {
    check(
      r.version === x.version &&
        r.status === 'quote' &&
        r.expires > db.now() &&
        r.start >= today(db),
      'Devis expiré ou déjà traité.',
      409,
    )
    if (x.action === 'accept') {
      check(r.methods.includes(x.method))
      r.method = x.method
      let deadline = db.now() + (r.onlineHours || 48) * 3600000
      if (x.method === 'transfer') {
        deadline = db.now()
        let left = r.transferDays || 5
        while (left) {
          deadline += day
          if (![0, 6].includes(new Date(today({ now: () => deadline })).getUTCDay())) left--
        }
      }
      record(
        db,
        r,
        r.upfront ? 'due' : 'confirmed',
        'customer',
        'accept',
        r.upfront ? deadline : null,
        ctx,
      )
    } else record(db, r, 'declined', 'customer', 'decline', null, ctx)
    r = get()
  }
  const { contact, history, token, ledger, bitcoinReceipts, ...safe } = r
  return { ...safe, label: labels[r.status] }
}
function tick(db, ctx = {}) {
  const base = originOf(ctx)
  ops.delays(db, config(db), today(db), mail, base)
  for (const row of db.all(
    "select * from rentals where status='due' and expires>? and expires<=?",
    db.now(),
    db.now() + day,
  )) {
    const r = load(row)
    if (!r.reminded) {
      mail(
        db,
        r.contact.email,
        'Rappel de paiement ' + r.ref,
        'Bonjour,\n\nVotre règlement pour la location ' +
          r.ref +
          ' est attendu.\n\nConsulter votre dossier : ' +
          base +
          '/#devis/' +
          r.token,
      )
      db.run("update rentals set body=json_set(body,'$.reminded',1) where id=?", r.id)
    }
  }
  for (const row of db.all(
    "select * from rentals where (status in ('quote','due') and expires<=?) or (status='quote' and json_extract(body,'$.start')<?)",
    db.now(),
    today(db),
  )) {
    // Wait for the provider's final result, even if polling runs after the deadline.
    if (row.status === 'due' && db.one(
      "SELECT 1 FROM rental_sattleme WHERE rental=? AND state='open'", row.id,
    )) continue
    if (row.status === 'due' && load(row).paid) {
      record(db, load(row), 'review', 'system', 'partial', null, ctx)
      continue
    }
    record(
      db,
      load(row),
      row.status === 'quote' ? 'expired' : 'cancelled',
      'system',
      'timeout',
      null,
      ctx,
    )
  }
  for (const x of db.all(
    `select a.*,p.name from rental_alerts a join products p on p.slug=a.slug where p.published and exists(select 1 from variants v join available f on f.variant=v.id where v.product=p.id)`,
  )) {
    mail(
      db,
      x.email,
      x.name + ' est de retour',
      'Bonjour,\n\n' +
        x.name +
        ' est à nouveau disponible en boutique : ' +
        base +
        '/#produit/' +
        x.slug,
    )
    db.run('delete from rental_alerts where slug=? and email=?', x.slug, x.email)
  }
}
module.exports.tick = tick
function photoDir(db) {
  if (!db.file || db.file === ':memory:') return null
  const dir = path.join(path.dirname(db.file), 'rental-photos')
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  return dir
}
module.exports.photo = async (db, input, user) => {
  const { id, unit } = input
  const hasFiles = !!db.one("select 1 from sqlite_master where name='rental_photo_files'")
  if (input.action === 'get') {
    const pid = number(id)
    const file = db.one('select content from rental_photos where id=?', pid)
    check(file, 'Photo inconnue.', 404)
    let buf = file.content ? Buffer.from(file.content) : null
    if ((!buf || !buf.length) && hasFiles) {
      const rec = db.one('select filename from rental_photo_files where id=?', pid)
      const dir = photoDir(db)
      if (rec && dir) {
        const target = path.join(dir, path.basename(rec.filename))
        check(fs.existsSync(target), 'Photo introuvable sur le disque.', 404)
        buf = fs.readFileSync(target)
      }
    }
    check(buf && buf.length, 'Photo inconnue.', 404)
    return { image: 'data:image/webp;base64,' + buf.toString('base64') }
  }
  if (input.action === 'delete') {
    const pid = number(id)
    const rec = hasFiles ? db.one('select filename from rental_photo_files where id=?', pid) : null
    const out = db.transaction(() => {
      if (hasFiles) db.run('delete from rental_photo_files where id=?', pid)
      check(db.run('delete from rental_photos where id=?', pid).changes, 'Photo inconnue.', 404)
      db.event(user.name, 'rental-photo-delete', pid)
      return { ok: true }
    })
    const dir = photoDir(db)
    if (rec && dir) {
      const target = path.join(dir, path.basename(rec.filename))
      try {
        if (fs.existsSync(target)) fs.unlinkSync(target)
      } catch {}
    }
    return out
  }
  check(db.one('select 1 from rental_slots where rental=? and unit=?', number(id), number(unit)))
  const image = await require('./photos.cjs').encode(
    Buffer.from(str(input.image, 225000), 'base64'),
  )
  const dir = photoDir(db)
  let filename = null
  if (dir) {
    filename = `r${id}-u${unit}-${randomUUID().slice(0, 12)}.webp`
    fs.writeFileSync(path.join(dir, filename), image, { mode: 0o600 })
  }
  try {
    return db.transaction(() => {
      check(
        db.one('select count(*) n from rental_photos where rental=? and unit=?', id, unit).n < 8,
        'Limite de huit photos par appareil.',
      )
      const pid = db.run(
        'insert into rental_photos(rental,unit,content,created) values(?,?,?,?)',
        id,
        unit,
        filename ? null : image,
        db.now(),
      ).lastInsertRowid
      if (filename && hasFiles) db.run('insert into rental_photo_files values(?,?)', pid, filename)
      db.event(user.name, 'rental-photo', id)
      return { ok: true, id: pid }
    })
  } catch (err) {
    if (filename && dir) {
      try {
        fs.unlinkSync(path.join(dir, filename))
      } catch {}
    }
    throw err
  }
}
