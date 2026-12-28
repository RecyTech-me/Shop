const { test } = require('node:test')
const assert = require('node:assert/strict')
const { database } = require('../db.cjs')
const rent = require('../rentals.cjs')
const day = 86400000
function setup(t) {
  let now = Date.parse('2027-01-01T10:00Z')
  const db = database(':memory:', () => now)
  t.after(() => db.close())
  db.transaction(() => rent.prepare(db))
  db.run("insert into units(variant,identifier,kind) values(2,'PILOT-8','internal')")
  const staff = (x) => db.transaction(() => rent.staff(db, x, { name: 'test' }))
  const client = (x) => db.transaction(() => rent.publicApi(db, x))
  const tick = (n) => {
    now += n * day
    db.transaction(() => rent.tick(db))
  }
  const slug = 'product-example'
  for (const key of [slug, 'p2417h']) {
    const modes = Object.fromEntries(
      staff({})
        .units.filter((a) => a.slug === key)
        .map((a) => [a.id, 'both']),
    )
    staff({
      action: 'product',
      slug: key,
      modes,
      pc: key === slug,
      rates: [1000, 4000, 12000],
      deposit: 10000,
    })
  }
  const lines = [
    { slug, qty: 6, language: 'Français', keyboard: 'CH', os: 'Fedora', apps: ['Firefox'] },
    { slug, qty: 2, language: 'Anglais', keyboard: 'US', os: 'Fedora', apps: [] },
  ]
  const cart = { start: '2027-01-10', end: '2027-01-16', lines }
  const ask = (c = cart) => {
    const { total, deposit } = client({ action: 'estimate', ...c })
    return client({
      action: 'request',
      ...c,
      total,
      deposit,
      name: 'Test',
      email: 'test@example.invalid',
      note: '',
    })
  }
  const quote = (id, x = {}) =>
    staff({
      action: 'quote',
      version: 1,
      id,
      hours: 72,
      total: 32000,
      deposit: 0,
      terms: 'invoice',
      methods: ['transfer'],
      message: '',
      ...x,
    })
  const accept = (token) => client({ action: 'accept', token, method: 'transfer', version: 2 })
  return { db, client, staff, tick, ask, quote, cart, accept }
}
test('prix minimal, groupes et compatibilité par système', (t) => {
  const { client, staff, cart } = setup(t)
  assert.deepEqual(
    [5, 7, 10, 13, 30, 31].map((n) => rent.cheapest(n, [10, 40, 120])),
    [40, 40, 70, 80, 120, 130],
  )
  staff({
    action: 'catalog',
    systems: [{ name: 'Fedora', price: 0 }],
    apps: [
      { name: 'Firefox', price: 100, rules: [] },
      { name: 'Special', price: 50, rules: ['?Fedora'] },
      { name: 'Interdit', price: 50, rules: ['-Fedora'] },
    ],
  })
  cart.lines[1].apps = ['Special']
  const calc = () => client({ ...cart, action: 'estimate' })
  assert.equal(calc().total, 32600)
  assert.deepEqual(calc().groups[1].review, ['Special'])
  cart.lines[1].apps = ['Interdit']
  assert.throws(calc, /incompatible/)
})
test('concurrence vente, deux devis, marge, expiration et alerte unique', (t) => {
  const { db, client, cart, quote, ask, tick } = setup(t)
  const a = ask(),
    b = ask()
  quote(a.id)
  assert.throws(() => quote(b.id), /insuffisante/)
  assert.equal(db.one('select count(*) n from available where variant=2').n, 0)
  const count = (start) =>
    client({ action: 'estimate', start, end: start }).offers.find(
      (o) => o.slug === cart.lines[0].slug,
    ).count
  assert.equal(count('2027-01-17'), 0)
  assert.equal(count('2027-01-18'), 8)
  for (let i = 0; i < 2; i++)
    client({ action: 'alert', email: 'me@example.invalid', slug: 'product-example' })
  tick(3)
  tick(0)
  assert.equal(db.one('select count(*) n from available where variant=2').n, 8)
  assert.equal(
    db.one("select count(*) n from rental_mail where recipient='me@example.invalid'").n,
    1,
  )
  assert.equal(client({ action: 'view', token: a.token }).status, 'expired')
})
test('panier multi-produits atomique si un écran devient indisponible', (t) => {
  const { db, ask, cart, quote } = setup(t)
  cart.lines.push({ slug: 'p2417h', qty: 2 })
  const a = ask()
  db.run('update units set blocked=1 where variant=5')
  assert.throws(() => quote(a.id), /insuffisante/)
  assert.equal(db.one('select count(*) n from rental_slots').n, 0)
})
test('échéance distincte et suspension pendant la vérification', (t) => {
  const { client, ask, quote, accept, tick, staff } = setup(t)
  const r = ask()
  quote(r.id, { terms: 'part', advance: 10000 })
  const due = accept(r.token)
  assert.equal(due.status, 'due')
  assert.equal(due.expires, Date.parse('2027-01-08T10:00Z'))
  client({ action: 'submitted', token: r.token, version: due.version })
  tick(8)
  const view = () => client({ action: 'view', token: r.token })
  assert.equal(view().status, 'review')
  staff({
    action: 'payment',
    id: r.id,
    version: view().version,
    method: 'transfer',
    amount: 10000,
    note: '',
  })
  assert.equal(view().status, 'confirmed')
  assert.ok(!view().ledger && !view().contact && !view().token)
})
test('huit portables, six contrôlés, un endommagé, un en retard', (t) => {
  const { ask, quote, accept, tick, staff, db } = setup(t)
  db.run("insert into rental_config values('lateFee','500')")
  const r = ask()
  quote(r.id)
  accept(r.token)
  tick(9)
  let state = staff({})
  const act = (action, x) =>
    (state = staff({ action, id: r.id, version: state.records[0].version, ...x }))
  const ids = state.slots.map((a) => a.unit)
  const checked = Object.fromEntries(ids.map((id) => [id, ['0', '1', '2', '3', '4']]))
  act('operate', { units: ids, checked: {} })
  assert.equal(state.skipped.length, 8)
  act('operate', { units: ids, checked })
  act('operate', { units: ids })
  tick(6)
  act('operate', { units: ids.slice(0, 7) })
  act('operate', { units: ids.slice(6, 7), damage: true, note: 'Écran cassé' })
  act('operate', { units: ids.slice(0, 6), checked })
  tick(1)
  state = staff({})
  assert.equal(db.one('select count(*) n from available where variant=2').n, 6)
  assert.equal(state.fees[r.id], 500)
  assert.equal(state.records[0].total, 32000)
  act('penalty', { amount: 500 })
  assert.equal(state.records[0].total, 32500)
})

test('deux créneaux futurs partagent les appareils sans remise en vente anticipée', (t) => {
  const { ask, quote, cart, db, client } = setup(t)
  const first = ask()
  quote(first.id)
  const second = ask({ ...cart, start: '2027-01-18', end: '2027-01-23' })
  quote(second.id)
  client({ action: 'decline', version: 2, token: first.token })
  assert.equal(db.one('select count(*) n from available where variant=2').n, 0)
  client({ action: 'decline', version: 2, token: second.token })
  assert.equal(db.one('select count(*) n from available where variant=2').n, 8)
})
test('un paiement non reçu libère les appareils, un rappel unique précède l’échéance', (t) => {
  const { ask, quote, client, tick, db } = setup(t)
  const r = ask()
  quote(r.id, { methods: ['card'], terms: 'advance' })
  client({ action: 'accept', token: r.token, method: 'card', version: 2 })
  tick(1)
  tick(0)
  assert.equal(db.one("select count(*) n from rental_mail where subject like 'Rappel%'").n, 1)
  tick(1)
  assert.equal(client({ action: 'view', token: r.token }).status, 'cancelled')
  assert.equal(db.one('select count(*) n from rental_slots').n, 0)
})
test('caution manuelle indépendante, remboursement et retenue justifiée', (t) => {
  const { ask, quote, accept, staff } = setup(t)
  const r = ask()
  quote(r.id, { deposit: 80000 })
  accept(r.token)
  const apply = (version, action, amount, note = '') =>
    staff({ id: r.id, version, action, method: 'cash', amount, note }).records[0]
  assert.equal(apply(3, 'receive', 80000).balance, 80000)
  assert.throws(() => apply(4, 'retain', 5000))
  assert.equal(apply(4, 'refund', 75000, 'Restitution').balance, 5000)
  const final = apply(5, 'retain', 5000, 'Écran cassé')
  assert.equal(final.balance, 0)
  assert.equal(final.total, 32000)
})
test('navigation mobile, réservation de huit machines et validation admin', async (t) => {
  const { db } = setup(t)
  const { configure } = require('../account.cjs')
  const { start } = require('../server.cjs')
  const { once } = require('node:events')
  const { chromium } = require('../../front/node_modules/playwright')
  const password = crypto.randomUUID()
  await configure(db, password)
  const server = start(db, 0)
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  const browser = await chromium.launch()
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'fr-CH' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.goto(url)
    await page.click('#rentLink')
    await page.click('[data-add=product-example]')
    await page.fill('.rentQty', '8')
    await page.press('.rentQty', 'Tab')
    await page.waitForFunction(() =>
      document.querySelector('#rentBasket')?.textContent.includes('320.00 CHF'),
    )
    await page.click('[data-next]')
    await page.fill('#askQuote [name=name]', 'Pilote')
    await page.fill('#askQuote [name=email]', 'test@example.invalid')
    await page.check('#askQuote [name=acceptTerms]')
    await page.click('#askQuote .primary')
    const path = await page.locator('#rentContent a.primary').getAttribute('href')
    const admin = await browser.newPage()
    admin.setDefaultTimeout(6000)
    await admin.goto(url + '/admin#locations/dossiers/1')
    await admin.fill('#password', password)
    await admin.click('#signIn')
    await admin.click('[data-kind=quote] button.primary')
    await admin.waitForSelector('#rentalAdmin .badge:text("Devis à valider")')
    await page.goto(url + '/' + path)
    page.on('dialog', (d) => d.accept())
    await page.click('[data-answer=accept]')
    await page.waitForSelector('#rentalPage .badge:text("Confirmée")')
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    )
    await page.goto(url + '/#catalogue')
    await page.reload()
    await page.click('#products [href="#produit/product-example"]')
    await page.waitForSelector('#rentDetail [type=email]')
    assert.equal(await page.isDisabled('#addButton'), true)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('réviser la quantité avant envoi et garder la trace du montant ajusté', (t) => {
  const { ask, client, quote, db } = setup(t)
  const r = ask()
  quote(r.id, { quantities: [5, 0], total: 18000 })
  const view = client({ action: 'view', token: r.token })
  assert.equal(view.groups.length, 1)
  assert.equal(view.groups[0].qty, 5)
  assert.equal(view.estimate, 20000)
  assert.equal(view.total, 18000)
  assert.equal(db.one('select count(*) n from rental_slots').n, 5)
})

test('audit fixes: refund-payment unlocks cancel, revise quote, customer cancel, archive guard, and SMTP delivery', async (t) => {
  const { db, ask, quote, accept, staff, client } = setup(t)
  const { lifecycle } = require('../product-life.cjs')
  const { sendNext } = require('../providers.cjs')
  const { productList } = require('../products.cjs')

  // Customer can cancel own pending request
  const rCancel = ask()
  assert.equal(
    client({ action: 'cancel', token: rCancel.token, version: 1 }).status,
    'cancelled',
  )

  // Revise quote without losing allocated slots, then accept, pay, refund-payment, and cancel
  const r = ask()
  quote(r.id, { total: 30000, deposit: 5000, terms: 'part', advance: 10000, methods: ['transfer'] })
  staff({
    action: 'revise',
    id: r.id,
    version: 2,
    total: 28000,
    deposit: 5000,
    hours: 72,
    terms: 'part',
    advance: 10000,
    methods: ['transfer'],
    message: 'Tarif révisé',
  })
  assert.equal(db.one('select count(*) n from rental_slots where rental=?', r.id).n, 8)
  client({ action: 'accept', token: r.token, version: 3, method: 'transfer' })
  staff({ action: 'payment', id: r.id, version: 4, amount: 10000, method: 'transfer', note: 'Acompte' })
  // Cannot cancel while paid > 0
  assert.throws(() => staff({ action: 'cancel', id: r.id, version: 5 }), /Régularisez/)
  // Refunding the payment unlocks cancellation
  staff({
    action: 'refund-payment',
    id: r.id,
    version: 5,
    amount: 10000,
    method: 'transfer',
    note: 'Remboursement annulation',
  })
  staff({ action: 'cancel', id: r.id, version: 6 })
  assert.equal(db.one('select status from rentals where id=?', r.id).status, 'cancelled')
  assert.equal(db.one('select count(*) n from rental_slots where rental=?', r.id).n, 0)

  // Archiving a product with active rental slots is blocked
  const r2 = ask()
  quote(r2.id)
  const prod = productList(db).find((p) => p.slug === 'product-example')
  assert.throws(
    () => db.transaction(() => lifecycle(db, 'admin', { action: 'archive', id: prod.id, revision: prod.revision })),
    /en location/,
  )

  // Queued rental emails deliver via providers.sendNext with branded HTML
  const sent = []
  const provider = {
    origin: 'https://shop.recytech.me',
    from: 'shop@recytech.me',
    transport: { sendMail: async (m) => { sent.push(m); return { messageId: 'ok' } } },
  }
  await sendNext(db, provider)
  assert.equal(sent.length, 1)
  assert.match(sent[0].html, /RecyTech/)
  assert.equal(db.one('select count(*) n from rental_mail_delivery where sent is not null').n, 1)
})
