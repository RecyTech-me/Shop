const { test } = require('node:test')
const assert = require('node:assert/strict')
const { database, digest } = require('../db.cjs')
const { sale } = require('../staff-sale.cjs')
const { dashboard, operate, stock } = require('../admin.cjs')
const { quote, catalog } = require('../catalog.cjs')
const provider = require('../providers.cjs')
const user = { name: 'Local', role: 'superadmin', rights: ['settings'] }
const input = () => ({
  lines: [{ product: 'hp240c', variant: 'base', quantity: 1, accessory: false }],
  method: 'transfer',
  contact: { firstName: 'Test', lastName: 'Local', contactEmail: 'test@example.org' },
  key: crypto.randomUUID(),
  pickup: true,
  immediate: true,
  paid: true,
  expected: 3500,
})

function setup(t) {
  const db = database(':memory:')
  db.run(
    "INSERT INTO units(variant,identifier,kind) SELECT v.id,'SECOND-TEST','serial' FROM variants v JOIN products p ON p.id=v.product WHERE p.slug='hp240c' AND v.code='base'",
  )
  t.after(() => db.close())
  return db
}

function action(db, ref, action, fields = {}) {
  const row = db.one('SELECT version FROM orders WHERE ref=?', ref)
  db.transaction(() => operate(db, user.name, { ref, action, version: row.version, ...fields }))
}
test('SAV retains serial and history, prevents duplicate restock and excessive refunds', (t) => {
  const db = setup(t)
  const available = () => catalog(db).get('hp240c').variants[0].stock
  const before = available()
  const ref = db.transaction(() => sale(db, user, input()))
  action(db, ref, 'open-case', { kind: 'Retour', index: 0, reason: 'Test' })
  const o = dashboard(db).orders[0]
  const serial = o.lines[0].units[0]
  const step = (step, args = {}) =>
    action(db, ref, 'service', { step, claim: o.requests[0].id, ...args })
  assert.throws(() => step('accept', { serial: 'inconnu' }))
  step('accept', { serial })
  step('receive')
  assert.equal(available(), before - 1)
  step('dispose', { destination: 'stock' })
  assert.equal(available(), before)
  assert.throws(() => step('dispose', { destination: 'stock' }))
  assert.throws(() => step('plan', { cents: 3501 }))
  step('plan', { cents: 1200 })
  assert.throws(() => step('close'))
  step('record')
  assert.throws(() => step('record'))
  step('close')
  const result = dashboard(db).orders[0].requests[0]
  assert.equal(result.serial, serial)
  assert.equal(result.status, 'Clôturée')
  assert.equal(result.history.length, 6)
  assert.equal(result.refund, 1200)
})
test('attachments queue stores a snapshot and produces two actual PDF files', async (t) => {
  const db = setup(t)
  provider.prepare(db)
  const ref = db.transaction(() => sale(db, user, input()))
  action(db, ref, 'message', { subject: 'Test', body: 'Message', invoice: true, delivery: true })
  const messages = []
  const fake = {
    from: 'local@example.org',
    transport: {
      sendMail: async (m) => {
        messages.push(m)
        return { accepted: [m.to] }
      },
    },
  }
  for (let i = 0; i < 3; i++) await provider.sendNext(db, fake)
  const m = messages.find((m) => m.subject === 'Test')
  assert.equal(m.attachments.length, 2)
  for (const a of m.attachments) assert.equal(a.content.subarray(0, 5).toString(), '%PDF-')
  assert.equal(dashboard(db).orders[0].mail.length, 3)
  const walkIn = input()
  walkIn.contact = {}
  db.transaction(() => sale(db, user, walkIn))
  assert.equal(db.one("SELECT count(*) n FROM mail WHERE recipient=''").n, 0)
})
test('private shop rules are versioned and only change new quotes', (t) => {
  const db = setup(t)
  const { rules, save } = require('../shop-rules.cjs')
  const cfg = rules(db)
  const order = { ...input(), method: 'cash', expected: 3150 }
  db.transaction(() => sale(db, user, order))
  save(db, user, { revision: cfg.revision, cashRate: 5, lightFee: 9, heavyFee: 20 })
  assert.throws(() => save(db, user, cfg))
  assert.equal(quote(db, order).total, 3325)
  assert.equal(dashboard(db).orders[0].totalCents, 3150)
  assert.throws(() =>
    save(db, user, { revision: rules(db).revision, card: false, transfer: false }),
  )
})
test('inventory movements reject stale changes and protect retired stock', (t) => {
  const db = setup(t)
  const g = dashboard(db).stock.find((g) => g.available)
  const unit = g.units.find((u) => !u.blocked)
  const move = (operation, opts) =>
    db.transaction(() =>
      stock(db, user.name, { variant: g.id, action: 'move', units: [unit], operation, ...opts }),
    )
  const target = db.run(
    "INSERT INTO variants(product,code,label,cents,grams) VALUES(?,'archived-test','Archivée',100,1)",
    g.product,
  ).lastInsertRowid
  db.run('CREATE TABLE archived_options(variant INTEGER PRIMARY KEY REFERENCES variants)')
  db.run('INSERT INTO archived_options VALUES(?)', target)
  assert.throws(() => move('transfer', { target }), /Configuration indisponible/)
  assert.equal(db.one('SELECT variant FROM units WHERE id=?', unit.id).variant, g.id)
  move('serial', { serial: 'REAL-TEST' })
  assert.throws(() => move('exit', { reason: 'Don' }))
  unit.identifier = 'REAL-TEST'
  move('exit', { reason: 'Don' })
  assert.throws(() => stock(db, user.name, { variant: g.id, unit: unit.id, action: 'unblock' }))
  assert.equal(db.one('SELECT count(*) n FROM available WHERE id=?', unit.id).n, 0)
})
test('role changes revoke live sessions and deny suspended staff', async (t) => {
  const db = setup(t),
    roles = require('../staff-access.cjs'),
    { authenticate } = require('../identities.cjs')
  db.run(
    'CREATE TABLE staff(name TEXT PRIMARY KEY COLLATE NOCASE,role TEXT,salt TEXT,verifier TEXT,legacy INTEGER)',
  )
  db.run(
    'CREATE TABLE staff_sessions(digest TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,name TEXT REFERENCES staff)',
  )
  db.run('INSERT INTO staff(name,role) VALUES(?,?)', user.name, user.role)
  db.run("INSERT INTO sessions VALUES('owner','admin',?)", db.now() + 300000)
  roles.prepare(db)
  const data = {
    name: 'Assistant',
    revision: 0,
    rights: ['catalog'],
    paused: false,
    password: crypto.randomUUID(),
  }
  await roles.change(db, 'owner', user, { action: 'create', ...data }, true)
  const session = await authenticate(db, data.name, data.password)
  const account = roles.access(db, { name: data.name, role: 'admin' })
  assert.throws(() => roles.checkRoute(account, '/api/admin/order'))
  assert.throws(() => roles.checkRoute(account, '/api/admin/rules'))
  roles.checkRoute(account, '/api/admin/stock')
  await roles.change(
    db,
    'owner',
    user,
    { ...data, action: 'update', revision: 1, paused: true, password: '' },
    true,
  )
  assert(!db.one('SELECT 1 FROM sessions WHERE digest=?', digest(session)))
  await assert.rejects(authenticate(db, data.name, data.password))
})

test('historical orders survive restart without checkout, new stock allocations or confirmation mail', (t) => {
  const db = setup(t)
  provider.prepare(db)
  db.run('DROP TRIGGER notify_created')
  db.run(
    "CREATE TRIGGER notify_created AFTER INSERT ON orders BEGIN INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(new.id,'notice',0,'test@example.org','test','test'); END",
  )
  const { importOrders } = require('../import-orders.cjs')
  const old = {
    id: 51,
    ref: 'OLD-51',
    provider: 'stripe',
    created: '2025-11-25 19:47:43',
    status: 'paid',
    email: 'client@example.org',
    amount: 1350,
    subtotalCents: 1500,
    fee: 1.5,
    promo: { code: 'OLD', cents: 300 },
    manualCents: 0,
    parcels: [],
    lines: [{ name: 'Modèle retiré', quantity: 3, amount: 1500 }],
  }
  const snapshot = () =>
    ['units', 'available', 'allocations', 'mail', 'attempts', 'tickets'].map((table) =>
      db.all('SELECT * FROM ' + table),
    )
  const before = snapshot()
  const run = () => db.transaction(() => importOrders(db, [old]))
  run()
  const view = () => require('../admin.cjs').dashboard(db)
  const sale = () => view().orders.find((o) => o.ref === old.ref)
  assert.equal(sale().totalCents, 1350)
  assert.equal(sale().promo.code, 'OLD')
  assert.equal(sale().lines[0].unit, 5)
  assert.equal(sale().lines[0].name, 'Modèle retiré')
  assert(!view().products.some((p) => p.id === -1))
  assert(!require('../account.cjs').issue(db, old.ref, old.email))
  for (let i = 0; i < 3; i++) action(db, old.ref, 'advance')
  run()
  assert.equal(sale().stage, 3)
  assert.equal(view().orders.length, 1)
  action(db, old.ref, 'open-case', { kind: 'Garantie', index: 0, reason: 'Panne' })
  const claim = sale().requests[0].id
  const step = (step, fields = {}) => action(db, old.ref, 'service', { claim, step, ...fields })
  step('accept')
  step('receive')
  assert.throws(() => step('dispose', { destination: 'stock' }))
  step('dispose', { destination: 'client' })
  assert.deepEqual(snapshot(), before)
  assert.throws(() => db.transaction(() => importOrders(db, [{ ...old, id: 52 }])))
  assert.equal(view().orders.length, 1)
})

test('staff manual sale records per-unit universal add-ons', (t) => {
  const db = setup(t)
  const { saveProduct, productList } = require('../products.cjs')
  const kb = productList(db).find((p) => p.slug === 'keyboard')
  db.transaction(() => {
    saveProduct(db, user.name, {
      id: kb.id,
      revision: kb.revision,
      name: kb.name,
      label: kb.label,
      description: kb.description,
      grams: kb.variants[0].grams,
      published: true,
      addons: [{ label: 'Repose-poignet', cents: 100 }],
      variants: kb.variants.map((v) => ({
        code: v.code,
        label: v.label,
        cents: v.cents,
        grams: v.grams,
      })),
    })
  })
  const ref = db.transaction(() =>
    sale(db, user, {
      lines: [
        {
          product: 'hp240c',
          variant: 'base',
          quantity: 2,
          accessory: true,
          addons: ['Câble vidéo'],
        },
        {
          product: 'keyboard',
          variant: 'base',
          quantity: 2,
          accessory: false,
          addons: ['Repose-poignet'],
        },
      ],
      method: 'transfer',
      contact: { firstName: 'Test', lastName: 'Addons', contactEmail: 'addons@example.org' },
      key: crypto.randomUUID(),
      pickup: true,
      immediate: false,
      paid: false,
      expected: (3500 + 500) * 2 + (kb.variants[0].cents + 100) * 2,
    }),
  )
  const order = dashboard(db).orders.find((o) => o.ref === ref)
  assert.deepEqual(order.lines[0].addons, [{ label: 'Câble vidéo', cents: 500 }])
  assert.deepEqual(order.lines[1].addons, [{ label: 'Repose-poignet', cents: 100 }])
})

test('tracked share links count human clicks, ignore bots and attribute customer orders', (t) => {
  const db = setup(t)
  const links = require('../share-links.cjs')
  const { create } = require('../orders.cjs')
  db.transaction(() => {
    links.save(db, user.name, {
      action: 'save',
      label: 'Instagram bio',
      slug: 'instagram',
      target: 'hp240c',
    })
    assert.equal(links.resolve(db, 'instagram').target, 'hp240c')
    assert.equal(links.recordClick(db, 'instagram', 'cust-1', 'Mozilla/5.0'), true)
    assert.equal(links.recordClick(db, 'instagram', 'cust-2', 'Googlebot/2.1'), false)
    assert.equal(links.recordClick(db, 'discord', 'cust-3', 'Mozilla/5.0'), true)
    const { ref } = create(db, 'cust-1', {
      lines: [{ product: 'hp240c', variant: 'base', quantity: 1, accessory: false }],
      method: 'transfer',
      pickup: true,
      expected: 3500,
      key: crypto.randomUUID(),
      contact: { firstName: 'Link', lastName: 'Buyer', contactEmail: 'buyer@example.org' },
    })
    const view = dashboard(db).shareLinks
    assert.equal(view.links.length, 1)
    assert.equal(view.clicks.find((c) => c.slug === 'instagram').clicks, 1)
    assert.equal(view.clicks.find((c) => c.slug === 'discord').clicks, 1)
    assert.equal(view.sources[ref], 'instagram')
    links.save(db, user.name, { action: 'delete', slug: 'instagram' })
    assert.equal(links.resolve(db, 'instagram'), null)
  })
})

test('traffic tracking deduplicates daily unique visitors, ignores bots and records referrers and product views', (t) => {
  const db = setup(t)
  const traffic = require('../traffic.cjs')
  const makeReq = (ip, ua = 'Mozilla/5.0') => ({
    headers: { 'cf-connecting-ip': ip, 'user-agent': ua, host: 'shop.recytech.me' },
    socket: { remoteAddress: '127.0.0.1' },
  })
  db.transaction(() => {
    assert.equal(
      traffic.recordVisit(db, makeReq('198.51.100.10'), {
        initial: true,
        referrer: 'https://www.recytech.me/boutique',
        product: 'hp240c',
        ownHost: 'shop.recytech.me',
      }),
      true,
    )
    // Same visitor viewing another page the same day is not a second unique visitor.
    assert.equal(
      traffic.recordVisit(db, makeReq('198.51.100.10'), {
        initial: false,
        product: 'hp240c',
        ownHost: 'shop.recytech.me',
      }),
      false,
    )
    // Different visitor IP counts as a new unique visitor.
    assert.equal(
      traffic.recordVisit(db, makeReq('198.51.100.20'), {
        initial: true,
        referrer: '',
        ownHost: 'shop.recytech.me',
      }),
      true,
    )
    // Bots are ignored.
    assert.equal(
      traffic.recordVisit(db, makeReq('198.51.100.30', 'Googlebot/2.1'), {
        initial: true,
        referrer: 'https://google.ch',
      }),
      false,
    )
    const view = dashboard(db).traffic
    assert.equal(view.daily.length, 1)
    assert.equal(view.daily[0].visitors, 2)
    assert.equal(view.daily[0].views, 3)
    assert.equal(view.referrers.find((r) => r.host === 'recytech.me').visits, 1)
    assert.equal(view.referrers.find((r) => r.host === 'direct').visits, 1)
    assert.equal(view.products.find((p) => p.slug === 'hp240c').views, 2)
  })
})

test('product option groups create variants on demand in stock and support reconfiguring units', (t) => {
  const db = setup(t)
  const { saveProduct, productList } = require('../products.cjs')
  let productId
  db.transaction(() => {
    productId = saveProduct(db, user.name, {
      name: 'ThinkPad T480',
      label: 'PC portable',
      description: 'Reconditionné',
      slug: 'thinkpad-t480',
      category: 1,
      grams: 1650,
      published: true,
      baseCents: 25000,
      options: [
        { name: 'Stockage', values: ['256 Go', '512 Go'] },
        { name: 'RAM', values: ['8 Go', '16 Go'] },
      ],
    })
  })
  const created = productList(db).find((p) => p.id === productId)
  assert.deepEqual(created.options, [
    { name: 'Stockage', values: ['256 Go', '512 Go'] },
    { name: 'RAM', values: ['8 Go', '16 Go'] },
  ])
  db.transaction(() => {
    stock(db, user.name, {
      product: productId,
      choices: { Stockage: '256 Go', RAM: '16 Go' },
      serial: 'TP-001',
    })
    stock(db, user.name, {
      product: productId,
      choices: { Stockage: '256 Go', RAM: '8 Go' },
      serial: 'TP-002',
    })
  })
  let groups = dashboard(db).stock.filter((g) => g.product === productId && g.units.length > 0)
  assert.equal(groups.length, 2)
  const g16 = groups.find((g) => g.label === 'Stockage : 256 Go · RAM : 16 Go')
  const g8 = groups.find((g) => g.label === 'Stockage : 256 Go · RAM : 8 Go')
  assert(g16 && g8)
  assert.equal(g16.cents, 25000)
  // Upgrade TP-002 from 8 Go to 16 Go
  db.transaction(() => {
    stock(db, user.name, {
      action: 'reconfigure',
      product: productId,
      unit: g8.units[0].id,
      choices: { Stockage: '256 Go', RAM: '16 Go' },
    })
  })
  groups = dashboard(db).stock.filter((g) => g.product === productId && g.units.length > 0)
  assert.equal(groups.length, 1)
  assert.equal(groups[0].label, 'Stockage : 256 Go · RAM : 16 Go')
  assert.equal(groups[0].units.length, 2)
  // Empty orphan 8 Go variant was automatically pruned from variants
  assert.equal(db.one('SELECT 1 FROM variants WHERE id=?', g8.id), undefined)
  // Leaving an option empty omits it from the configuration label
  db.transaction(() => {
    stock(db, user.name, {
      product: productId,
      choices: { Stockage: '512 Go', RAM: '' },
      serial: 'TP-003',
    })
  })
  groups = dashboard(db).stock.filter((g) => g.product === productId && g.units.length > 0)
  assert(groups.some((g) => g.label === 'Stockage : 512 Go'))
  assert(dashboard(db).movements.some((m) => m.action === 'reconfigure-unit'))
})

test('custom categories support rename/delete and superadmin can archive unpaid orders only', (t) => {
  const db = setup(t)
  const { addCategory } = require('../products.cjs')
  const { create } = require('../orders.cjs')
  const { deleteUnpaidOrder } = require('../admin.cjs')
  db.transaction(() => {
    addCategory(db, user, { action: 'add', tag: 'Bureautique' })
    addCategory(db, user, { action: 'rename', tag: 'Bureautique', next: 'Bureau' })
    assert.deepEqual(dashboard(db).tags, ['Bureau'])
    addCategory(db, user, { action: 'delete', tag: 'Bureau' })
    assert.deepEqual(dashboard(db).tags, [])
    const { ref } = create(db, 'cust-del', {
      lines: [{ product: 'hp240c', variant: 'base', quantity: 1, accessory: false }],
      method: 'transfer',
      pickup: true,
      expected: 3500,
      key: crypto.randomUUID(),
      contact: { firstName: 'Test', lastName: 'Delete', contactEmail: 'del@example.org' },
    })
    const row = db.one('SELECT version FROM orders WHERE ref=?', ref)
    assert.throws(
      () => deleteUnpaidOrder(db, { name: 'staff', role: 'admin' }, { ref, version: row.version }),
      /superadmin/,
    )
    deleteUnpaidOrder(db, user, { ref, version: row.version })
    assert.equal(db.one('SELECT cancelled FROM orders WHERE ref=?', ref).cancelled, 1)
    assert.equal(db.one('SELECT count(*) n FROM order_archives').n, 1)
  })
})

test('P2 regressions: per-unit cable weight, 100% free pickup auto-paid, customer handoff, commission snapshot, and duplicate share-link rejection', (t) => {
  const db = setup(t)
  const { quoteDelivery } = require('../../front/shared/shipping.js')
  const { save: saveCampaign } = require('../campaigns.cjs')
  const { create, read } = require('../orders.cjs')
  const { saveNotes } = require('../admin.cjs')
  const links = require('../share-links.cjs')
  // #08: 2 units of 4400g + 2 cables of 150g + 1000g packaging = 10100g -> 21 CHF
  const ship = quoteDelivery([{ product: 'hp240c', quantity: 2, weights: [4400], accessory: true }])
  assert.deepEqual(ship.parcels, [10100])
  assert.equal(ship.fee, 21)

  db.transaction(() => {
    // #23: duplicate share-link create is rejected
    links.save(db, user.name, { action: 'create', label: 'Flyer', slug: 'flyer', target: '' })
    assert.throws(
      () => links.save(db, user.name, { action: 'create', label: 'Flyer 2', slug: 'flyer', target: '' }),
      /existe déjà/,
    )
    // #10 & #21: 100% promo pickup order auto-completes as paid and snapshots partner commission
    saveCampaign(db, user, {
      code: 'FREE100',
      kind: 'percent',
      amount: 10000,
      enabled: true,
      scope: 'all',
      include: [],
      exclude: [],
      start: '',
      end: '',
      limit: 0,
      minimum: 0,
      partner: 'Alice',
      commission: 1000,
      revision: null,
    })
    const freeOrder = create(db, 'cust-free', {
      lines: [{ product: 'hp240c', variant: 'base', quantity: 1, accessory: false }],
      method: 'card',
      code: 'FREE100',
      pickup: true,
      expected: 0,
      key: crypto.randomUUID(),
      contact: { firstName: 'Free', lastName: 'User', contactEmail: 'free@example.org' },
    })
    assert.equal(freeOrder.payment, 'paid')
    assert.equal(freeOrder.expires, null)
    assert.deepEqual(freeOrder.partnerSnapshot, { partner: 'Alice', commission: 1000 })
    // #12: public handoff appears in customer read(), while internal notes stay excluded
    const row = db.one('SELECT * FROM orders WHERE ref=?', freeOrder.ref)
    saveNotes(db, row.id, { handoff: 'Mardi 14h', preparation: 'Interne', staffNote: 'Secret' })
    const custView = read(db, row, false)
    assert.equal(custView.handoff, 'Mardi 14h')
    assert.equal(custView.preparation, undefined)
    assert.equal(custView.staffNote, undefined)
  })
})

test('P2 #11 and #13: configurable cash pickup expiry and multi-unit returns', (t) => {
  let now = Date.UTC(2026, 5, 1, 10, 0, 0)
  const db = database(':memory:', () => now)
  t.after(() => db.close())
  const { rules, save: saveRules } = require('../shop-rules.cjs')
  const { create, expire, customer, read } = require('../orders.cjs')
  const { saveNotes } = require('../admin.cjs')
  const { processCase, prepare } = require('../after-sales.cjs')
  // #11: default cashDays is 14 and configurable in settings
  assert.equal(rules(db).cashDays, 14)
  db.transaction(() => {
    const vid = db.one("SELECT v.id FROM variants v JOIN products p ON p.id=v.product WHERE p.slug='hp240c'").id
    stock(db, user.name, { variant: vid, serial: 'HP-EXTRA-1' })
    stock(db, user.name, { variant: vid, serial: 'HP-EXTRA-2' })
    stock(db, user.name, { variant: vid, serial: 'HP-EXTRA-3' })
    saveRules(db, user, { ...rules(db), cashDays: 10 })
    assert.equal(rules(db).cashDays, 10)
    const unconfirmed = create(db, 'cust-cash-1', {
      lines: [{ product: 'hp240c', variant: 'base', quantity: 1, accessory: false }],
      method: 'cash',
      pickup: true,
      expected: 3150,
      key: crypto.randomUUID(),
      contact: { firstName: 'Cash', lastName: 'One', contactEmail: 'c1@example.org' },
    })
    assert.equal(unconfirmed.expires, now + 10 * 24 * 3600000)
    const confirmed = create(db, 'cust-cash-2', {
      lines: [{ product: 'hp240c', variant: 'base', quantity: 1, accessory: false }],
      method: 'cash',
      pickup: true,
      expected: 3150,
      key: crypto.randomUUID(),
      contact: { firstName: 'Cash', lastName: 'Two', contactEmail: 'c2@example.org' },
    })
    const c2Row = db.one('SELECT * FROM orders WHERE ref=?', confirmed.ref)
    saveNotes(db, c2Row.id, { handoff: 'Jeudi 15h', preparation: '', staffNote: '' })
    now += 11 * 24 * 3600000
    expire(db)
    assert.equal(db.one('SELECT cancelled FROM orders WHERE ref=?', unconfirmed.ref).cancelled, 2)
    assert.equal(db.one('SELECT cancelled FROM orders WHERE ref=?', confirmed.ref).cancelled, 0)
  })
  // #13: multi-unit line allows returning unit 1, closing, then returning unit 2
  db.transaction(() => {
    prepare(db)
    const multi = create(db, 'cust-multi', {
      lines: [{ product: 'hp240c', variant: 'base', quantity: 2, accessory: false }],
      method: 'transfer',
      pickup: true,
      expected: 7000,
      key: crypto.randomUUID(),
      contact: { firstName: 'Multi', lastName: 'Unit', contactEmail: 'multi@example.org' },
    })
    db.run("UPDATE orders SET stage=3,payment='paid' WHERE ref=?", multi.ref)
    let row = db.one('SELECT * FROM orders WHERE ref=?', multi.ref)
    const units = read(db, row, true).lines[0].units
    assert.equal(units.length, 2)
    customer(db, row, { action: 'askReturn', index: 0, reason: 'Unité 1', version: row.version })
    row = db.one('SELECT * FROM orders WHERE ref=?', multi.ref)
    const claim1 = read(db, row, true).requests[0].id
    processCase(db, user.name, row, { step: 'accept', claim: claim1, serial: units[0] })
    processCase(db, user.name, row, { step: 'receive', claim: claim1 })
    processCase(db, user.name, row, { step: 'dispose', claim: claim1, destination: 'stock' })
    processCase(db, user.name, row, { step: 'close', claim: claim1 })
    // Second return on same line succeeds for the remaining unit
    customer(db, row, { action: 'askReturn', index: 0, reason: 'Unité 2', version: row.version })
    row = db.one('SELECT * FROM orders WHERE ref=?', multi.ref)
    const reqs = read(db, row, true).requests
    assert.equal(reqs.length, 2)
    const claim2 = reqs[1].id
    // Cannot reuse already-restocked unit 0; must use unit 1
    assert.throws(
      () => processCase(db, user.name, row, { step: 'accept', claim: claim2, serial: units[0] }),
      /indisponible/,
    )
    processCase(db, user.name, row, { step: 'accept', claim: claim2, serial: units[1] })
    // Third simultaneous return is blocked (no remaining capacity)
    assert.throws(
      () => customer(db, row, { action: 'askReturn', index: 0, reason: 'Trop', version: row.version }),
      /déjà enregistrée/,
    )
  })
})

test('statistics reliability: exact Stripe fees, paidDay, prefetch/bot filtering, click dedup, referrer fallback and rental attribution', async (t) => {
  const db = setup(t)
  const links = require('../share-links.cjs')
  const traffic = require('../traffic.cjs')
  const rent = require('../rentals.cjs')
  const { create } = require('../orders.cjs')
  const { prepare: prepareProviders, webhook } = require('../providers.cjs')
  const stripeLib = require('stripe')('sk_test_123')
  const makeReq = (ip, ua = 'Mozilla/5.0', extra = {}) => ({
    headers: { 'user-agent': ua, 'x-forwarded-for': ip, ...extra },
    socket: { remoteAddress: ip },
  })

  // 1. Bot, prefetch, click dedup, referrer fallback, and rental attribution
  db.transaction(() => {
    rent.prepare(db)
    assert.equal(links.recordClick(db, 'insta', 'cust-1', 'Mozilla/5.0', makeReq('1.1.1.1')), true)
    // Duplicate click within 30s from same owner is ignored
    assert.equal(links.recordClick(db, 'insta', 'cust-1', 'Mozilla/5.0', makeReq('1.1.1.1')), false)
    // Prefetch and AI crawlers are ignored
    assert.equal(
      links.recordClick(db, 'insta', 'cust-2', 'Mozilla/5.0', makeReq('1.1.1.2', 'Mozilla/5.0', { 'sec-purpose': 'prefetch' })),
      false,
    )
    assert.equal(links.recordClick(db, 'insta', 'cust-3', 'GPTBot/1.0'), false)
    assert.equal(links.recentSource(db, 'cust-1', 60000), 'insta')
    // Traffic ignores prefetch & falls back to source when referrer is stripped
    assert.equal(
      traffic.recordVisit(db, makeReq('1.1.1.2', 'Mozilla/5.0', { 'sec-purpose': 'prefetch' }), { initial: true }),
      false,
    )
    assert.equal(
      traffic.recordVisit(db, makeReq('1.1.1.1'), { initial: true, referrer: '', source: 'insta', ownHost: 'shop.recytech.me' }),
      true,
    )
    // Attribute rental request to cust-1's share link
    links.attributeRental(db, 'cust-1', 42)
  })
  const tv = traffic.view(db)
  assert.equal(tv.daily[0].visitors, 1)
  assert.equal(tv.referrers[0].host, 'src:insta')
  const lv = links.view(db)
  assert.equal(lv.clicks.find((c) => c.slug === 'insta').clicks, 1)
  assert.equal(lv.rentalSources['42'], 'insta')

  // 2. Exact Stripe fee stored on shop order + paidDay exposed in dashboard
  prepareProviders(db)
  let orderRef
  db.transaction(() => {
    const o = create(db, 'cust-stripe', {
      lines: [{ product: 'hp240c', variant: 'base', quantity: 1, accessory: false }],
      method: 'card',
      pickup: true,
      expected: 3500,
      key: crypto.randomUUID(),
      contact: { firstName: 'Fee', lastName: 'Test', contactEmail: 'fee@example.org' },
    })
    orderRef = o.ref
    const attempt = db.one('SELECT id,amount FROM attempts WHERE sale=(SELECT id FROM orders WHERE ref=?)', orderRef)
    db.run('INSERT INTO checkout(attempt,session,url) VALUES(?,?,?)', attempt.id, 'cs_fee_1', '')
  })
  const secret = 'whsec_test_123'
  const payload = JSON.stringify({
    id: 'evt_fee_1',
    type: 'checkout.session.completed',
    livemode: false,
    data: {
      object: {
        id: 'cs_fee_1',
        payment_status: 'paid',
        mode: 'payment',
        currency: 'chf',
        amount_total: 3500,
        client_reference_id: orderRef,
        payment_intent: 'pi_fee_1',
      },
    },
  })
  const sig = stripeLib.webhooks.generateTestHeaderString({ payload, secret })
  const mockProvider = {
    secret,
    live: false,
    origin: 'https://shop.recytech.me',
    stripe: {
      webhooks: stripeLib.webhooks,
      paymentIntents: {
        retrieve: async (id) => {
          assert.equal(id, 'pi_fee_1')
          return { latest_charge: { balance_transaction: { fee: 112, currency: 'chf' } } }
        },
      },
    },
  }
  await webhook(db, mockProvider, Buffer.from(payload), sig)
  const dashOrder = dashboard(db).orders.find((o) => o.ref === orderRef)
  assert.equal(dashOrder.payment, 'paid')
  assert.equal(dashOrder.stripeFeeCents, 112)
  assert.match(dashOrder.paidDay, /^\d{4}-\d{2}-\d{2}$/)
})
