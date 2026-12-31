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
  const variant = db.run(
    "INSERT INTO variants(product,code,label,cents,grams) SELECT product,'ram16','16 Go RAM · 512 Go SSD',cents,grams FROM variants WHERE id=2",
  ).lastInsertRowid
  db.run('UPDATE units SET variant=? WHERE id IN (1,2)', variant)
  const { configure } = require('../account.cjs')
  const { start } = require('../server.cjs')
  const { once } = require('node:events')
  const { chromium } = require('../../front/node_modules/playwright')
  const password = crypto.randomUUID()
  await configure(db, password)
  const server = start(db, 0)
  await once(server, 'listening')
  const url = 'http://127.0.0.1:' + server.address().port
  let browser
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      chromiumSandbox: true,
    })
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, locale: 'fr-CH' })
    page.setDefaultTimeout(5000)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    const navigation = { waitUntil: 'domcontentloaded', timeout: 15000 }
    await page.goto(url, navigation)
    await page.click('#rentLink')
    const all = page.locator('[data-rent-all=product-example]')
    assert.equal(await page.locator('[data-rent-all=p2417h]').isVisible(), false)
    await all.click()
    const modal = page.locator('.rent-all-dialog')
    assert.deepEqual(await modal.locator('li strong').allTextContents(), ['× 6', '× 2'])
    await page.keyboard.press('Escape')
    assert.equal(await page.locator('.rentQty').count(), 0)
    await all.click()
    db.run("UPDATE rental_modes SET mode='sale' WHERE unit=1")
    await modal.locator('.primary').click()
    await page.waitForSelector('#savedNotice:text("Aucun appareil ajouté")')
    assert.equal(await page.locator('.rentQty').count(), 0)
    db.run("UPDATE rental_modes SET mode='both' WHERE unit=1")
    await page.reload(navigation)
    await page.click('[data-add=product-example]')
    await page.waitForSelector('.rentQty')
    await all.click()
    assert.deepEqual(await modal.locator('li strong').allTextContents(), ['× 5', '× 2'])
    await modal.locator('.primary').click()
    await page.waitForFunction(() =>
      document.querySelector('#rentBasket')?.textContent.includes('320.00 CHF'),
    )
    assert.equal(await all.isVisible(), false)
    assert.deepEqual(await page.locator('.rentQty').evaluateAll((els) => els.map((el) => el.value)), ['1', '5', '2'])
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
    await page.goto(url + '/' + path, navigation)
    await page.click('[data-answer=accept]')
    await page.getByRole('dialog', { name: 'Confirmer la location ?' }).getByText('Confirmer', { exact: true }).click()
    await page.waitForSelector('#rentalPage .badge:text("Confirmée")')
    await admin.reload(navigation)
    await admin.click('#rentJump')
    const unit = admin.locator('.rent-op-unit').first()
    const check = unit.locator('.rent-check-chip input').first()
    await check.check()
    assert(await unit.locator('[name=unit]').isChecked())
    assert(await admin.locator('[data-all]').evaluate((box) => box.indeterminate))
    await admin.click('#rentalAdmin .back-link')
    const leave = admin.getByRole('dialog', { name: 'Quitter sans enregistrer ?' })
    await leave.getByText('Rester', { exact: true }).click()
    await admin.waitForURL('**/admin#locations/dossiers/1')
    assert(await check.isChecked())
    await admin.click('#rentalAdmin .back-link')
    await leave.getByText('Quitter', { exact: true }).click()
    await admin.waitForSelector('#rentSearch')
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
      true,
    )
    await page.goto(url + '/#catalogue', navigation)
    await page.reload(navigation)
    await page.click('#products [href="#produit/product-example"]')
    await page.waitForSelector('#rentDetail [type=email]')
    assert.equal(await page.isDisabled('#addButton'), true)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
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

test('phase 2: photos sur disque, PDF devis/contrat et statistiques comptables', async (t) => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const sharp = require('sharp')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-rent-p2-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const dbPath = path.join(dir, 'test.sqlite')
  let now = Date.parse('2027-02-01T10:00Z')
  const db = database(dbPath, () => now)
  t.after(() => db.close())
  db.transaction(() => rent.prepare(db))
  const staff = (x, ctx = {}) => db.transaction(() => rent.staff(db, x, { name: 'admin' }, ctx))
  const client = (x, ctx = {}) => db.transaction(() => rent.publicApi(db, x, ctx))
  const modes = Object.fromEntries(
    staff({}).units.filter((u) => u.slug === 'product-example').map((u) => [u.id, 'both']),
  )
  staff({
    action: 'product',
    slug: 'product-example',
    modes,
    pc: true,
    rates: [1000, 4000, 12000],
    deposit: 10000,
  })
  const created = staff({
    action: 'create',
    start: '2027-02-10',
    end: '2027-02-16',
    lines: [
      {
        slug: 'product-example',
        qty: 2,
        os: 'Fedora',
        language: 'Français',
        keyboard: 'CH',
        apps: ['Firefox'],
      },
    ],
    name: 'École Pilote',
    email: 'ecole@example.invalid',
    phone: '+41 21 000 00 00',
  })
  assert.ok(created.createdId > 0)
  assert.match(created.createdRef, /^L-[0-9A-F]{8}$/)
  const rid = created.createdId
  staff({
    action: 'quote',
    id: rid,
    version: 1,
    total: 8000,
    deposit: 20000,
    hours: 72,
    terms: 'pickup',
    methods: ['transfer', 'cash'],
    message: 'Devis manuel',
  })
  const tok = db.one('select token from rentals where id=?', rid).token
  const quotePdf = await rent.document(db, { token: tok })
  assert.ok(Buffer.isBuffer(quotePdf) && quotePdf.subarray(0, 5).toString() === '%PDF-')
  assert.ok(quotePdf.length > 1000)

  client({ action: 'accept', token: tok, version: 2, method: 'transfer' })
  const contractPdf = await rent.document(db, { id: rid })
  assert.ok(Buffer.isBuffer(contractPdf) && contractPdf.subarray(0, 5).toString() === '%PDF-')

  // Disk-backed inspection photo upload, read, and unlink on delete
  const slot = db.one('select unit from rental_slots where rental=? limit 1', rid)
  const sample = await sharp({
    create: { width: 8, height: 8, channels: 3, background: { r: 20, g: 120, b: 60 } },
  })
    .png()
    .toBuffer()
  const up = await rent.photo(
    db,
    { id: rid, unit: slot.unit, image: sample.toString('base64') },
    { name: 'admin' },
  )
  assert.ok(up.ok && up.id > 0)
  assert.equal(db.one('select content from rental_photos where id=?', up.id).content, null)
  const rec = db.one('select filename from rental_photo_files where id=?', up.id)
  const diskFile = path.join(dir, 'rental-photos', rec.filename)
  assert.equal(fs.existsSync(diskFile), true)
  const fetched = await rent.photo(db, { action: 'get', id: up.id }, { name: 'admin' })
  assert.match(fetched.image, /^data:image\/webp;base64,/)
  await rent.photo(db, { action: 'delete', id: up.id }, { name: 'admin' })
  assert.equal(fs.existsSync(diskFile), false)

  // Accounting stats aggregation
  staff({ action: 'payment', id: rid, version: 3, amount: 8000, method: 'transfer', note: 'Solde' })
  staff({ action: 'receive', id: rid, version: 4, amount: 20000, method: 'cash', note: 'Caution' })
  staff({ action: 'retain', id: rid, version: 5, amount: 3000, method: 'cash', note: 'Chargeur' })
  const st = rent.stats(db)
  assert.equal(st.dossiers.length, 1)
  assert.equal(st.dossiers[0].paid, 8000)
  assert.equal(st.dossiers[0].balance, 17000)
  assert.equal(st.dossiers[0].retained, 3000)
  assert.equal(st.dossiers[0].units, 2)
})

test('phase 2: attribution par variante matérielle et création manuelle', (t) => {
  const { db, staff, client } = setup(t)
  const prod = db.one("select id from products where slug='product-example'")
  const vid = db.run(
    'insert into variants(product,code,label,cents,grams) values(?,?,?,?,?)',
    prod.id,
    'ram16-ssd512',
    '16 Go RAM · 512 Go SSD',
    45000,
    1800,
  ).lastInsertRowid
  const u1 = db.run("insert into units(variant,identifier,kind) values(?,'SPEC-1','internal')", vid)
    .lastInsertRowid
  const u2 = db.run("insert into units(variant,identifier,kind) values(?,'SPEC-2','internal')", vid)
    .lastInsertRowid
  const modes = Object.fromEntries(
    staff({}).units.filter((u) => u.slug === 'product-example').map((u) => [u.id, 'both']),
  )
  staff({
    action: 'product',
    slug: 'product-example',
    modes,
    pc: true,
    rates: [1000, 4000, 12000],
    deposit: 10000,
  })

  const est = client({
    action: 'estimate',
    start: '2027-01-10',
    end: '2027-01-16',
    lines: [
      { slug: 'product-example', qty: 1, os: 'Fedora', language: 'Français', keyboard: 'CH', apps: [] },
      {
        slug: 'product-example',
        qty: 2,
        variant: vid,
        os: 'Fedora',
        language: 'Français',
        keyboard: 'CH',
        apps: [],
      },
    ],
  })
  assert.equal(est.valid, true)
  const offer = est.offers.find((o) => o.slug === 'product-example')
  assert.equal(offer.variants.find((v) => v.id === vid).count, 2)

  // Requesting more than available for that specific variant fails validity
  const over = client({
    action: 'estimate',
    start: '2027-01-10',
    end: '2027-01-16',
    lines: [
      {
        slug: 'product-example',
        qty: 3,
        variant: vid,
        os: 'Fedora',
        language: 'Français',
        keyboard: 'CH',
        apps: [],
      },
    ],
  })
  assert.equal(over.valid, false)

  // Manual admin create with both unconstrained and variant-constrained lines allocates exact variant units
  const res = staff({
    action: 'create',
    start: '2027-01-10',
    end: '2027-01-16',
    lines: [
      { slug: 'product-example', qty: 1, os: 'Fedora', language: 'Français', keyboard: 'CH', apps: [] },
      {
        slug: 'product-example',
        qty: 2,
        variant: vid,
        os: 'Fedora',
        language: 'Français',
        keyboard: 'CH',
        apps: [],
      },
    ],
    name: 'Atelier Variante',
    email: 'var@example.invalid',
  })
  staff({
    action: 'quote',
    id: res.createdId,
    version: 1,
    total: 12000,
    deposit: 0,
    hours: 72,
    terms: 'invoice',
    methods: ['transfer'],
    message: '',
  })
  const slots = staff({}).slots.filter((s) => s.rental === res.createdId)
  const specSlots = slots.filter((s) => s.group === 1)
  assert.deepEqual(
    specSlots.map((s) => s.unit).sort((a, b) => a - b),
    [u1, u2],
  )
  assert.equal(specSlots[0].variantLabel, '16 Go RAM · 512 Go SSD')
  const target = staff({}).units.find((u) =>
    u.slug === 'product-example' && u.variant !== vid && !slots.some((s) => s.unit === u.id),
  ).id
  const swap = { action: 'swap', id: res.createdId, version: 2, target }
  assert.throws(() => staff({ ...swap, unit: u1 }), /configuration réservée/)
  const after = staff({ ...swap, unit: slots.find((s) => s.group === 0).unit })
  assert.ok(after.slots.some((s) => s.unit === target && s.group === 0))
})

test('phase 2: paiement en ligne Stripe et Sattle.me (checkout, webhook, polling, idempotence)', async (t) => {
  const { db, ask } = setup(t)
  const providers = require('../providers.cjs')
  const bitcoin = require('../bitcoin.cjs')
  providers.prepare(db)
  bitcoin.prepare(db)
  const extCtx = { origin: 'https://shop.recytech.me', external: true, card: true, bitcoin: true }
  const staffExt = (x) => db.transaction(() => rent.staff(db, x, { name: 'admin' }, extCtx))
  const clientExt = (x) => db.transaction(() => rent.publicApi(db, x, extCtx))

  // 1) Stripe Checkout + Webhook + Idempotency
  const r1 = ask()
  assert.match(r1.ref, /^L-[0-9A-F]{8}$/)
  staffExt({
    action: 'quote',
    id: r1.id,
    version: 1,
    total: 32000,
    deposit: 0,
    hours: 72,
    terms: 'advance',
    methods: ['card', 'transfer'],
    message: '',
  })
  const due1 = clientExt({ action: 'accept', token: r1.token, version: 2, method: 'card' })
  assert.equal(due1.status, 'due')
  // Customer cannot self-declare card payment in external mode
  assert.throws(
    () => clientExt({ action: 'submitted', token: r1.token, version: due1.version }),
    /virements/,
  )
  let stripeCalls = 0
  let lastParams = null
  const mockProvider = {
    origin: 'https://shop.recytech.me',
    live: false,
    secret: 'whsec_test',
    stripe: {
      checkout: {
        sessions: {
          create: async (params) => {
            stripeCalls++
            lastParams = params
            return { id: 'cs_test_rental_1', url: 'https://checkout.stripe.com/c/pay/cs_test_rental_1' }
          },
        },
      },
      webhooks: {
        constructEvent: (raw) => JSON.parse(raw.toString()),
      },
    },
  }
  const c1 = await providers.rentalCheckout(db, mockProvider, r1.token)
  const c1Again = await providers.rentalCheckout(db, mockProvider, r1.token)
  assert.equal(c1.url, 'https://checkout.stripe.com/c/pay/cs_test_rental_1')
  assert.equal(c1Again.url, c1.url)
  assert.equal(stripeCalls, 1)
  // Stripe expires_at must be clamped <= 24h even though rental onlineHours is 48h
  assert.ok(lastParams.expires_at - Math.floor(db.now() / 1000) <= 86400)

  const evt = (id) =>
    Buffer.from(
      JSON.stringify({
        id,
        type: 'checkout.session.completed',
        livemode: false,
        data: {
          object: {
            id: 'cs_test_rental_1',
            payment_status: 'paid',
            mode: 'payment',
            currency: 'chf',
            amount_total: 32000,
            client_reference_id: r1.ref,
          },
        },
      }),
    )
  providers.webhook(db, mockProvider, evt('evt_1'), 'sig')
  providers.webhook(db, mockProvider, evt('evt_1'), 'sig')
  providers.webhook(db, mockProvider, evt('evt_2'), 'sig')
  const v1 = clientExt({ action: 'view', token: r1.token })
  assert.equal(v1.status, 'confirmed')
  assert.equal(v1.paid, 32000)

  // 2) Sattle.me Bitcoin Checkout + Polling
  const r2 = ask({
    start: '2027-01-20',
    end: '2027-01-26',
    lines: [
      { slug: 'p2417h', qty: 1 },
    ],
  })
  staffExt({
    action: 'quote',
    id: r2.id,
    version: 1,
    total: 10000,
    deposit: 0,
    hours: 72,
    terms: 'part',
    advance: 4000,
    methods: ['bitcoin', 'transfer'],
    message: '',
  })
  const due2 = clientExt({ action: 'accept', token: r2.token, version: 2, method: 'bitcoin' })
  assert.equal(due2.status, 'due')
  let btcCalls = 0
  let btcState = 'pending'
  const mockBtc = {
    kind: 'sattleme',
    origin: 'https://shop.recytech.me',
    client: {
      createInvoice: async (opts) => {
        btcCalls++
        return {
          id: 'inv_1',
          ref: opts.ref,
          checkoutUrl: 'https://pay.sattle.me/i/inv_1',
        }
      },
      getStatus: async () => ({ state: btcState }),
    },
  }
  const b1 = await bitcoin.rentalCheckout(db, mockBtc, r2.token)
  const b1Again = await bitcoin.rentalCheckout(db, mockBtc, r2.token)
  assert.equal(b1.url, 'https://pay.sattle.me/i/inv_1')
  assert.equal(b1Again.url, b1.url)
  assert.equal(btcCalls, 1)
  await bitcoin.pollPending(db, mockBtc)
  assert.equal(clientExt({ action: 'view', token: r2.token }).status, 'due')
  btcState = 'paid'
  await bitcoin.pollPending(db, mockBtc)
  const v2 = clientExt({ action: 'view', token: r2.token })
  assert.equal(v2.status, 'confirmed')
  assert.equal(v2.paid, 4000)
  assert.equal(db.one('select state from rental_sattleme where rental=?', r2.id).state, 'paid')

  // 3) Embedded Stripe Checkout (ui_mode: embedded_page) creation, reuse, and completion
  const r3 = ask({
    start: '2027-02-01',
    end: '2027-02-05',
    lines: [{ slug: 'p2417h', qty: 1 }],
  })
  staffExt({
    action: 'quote',
    id: r3.id,
    version: 1,
    total: 5000,
    deposit: 0,
    hours: 72,
    terms: 'advance',
    methods: ['card'],
    message: '',
  })
  clientExt({ action: 'accept', token: r3.token, version: 2, method: 'card' })
  let embCreates = 0
  let embStatus = 'open'
  const embProvider = {
    origin: 'https://shop.recytech.me',
    live: false,
    publishableKey: 'pk_test_123',
    secret: 'whsec_test',
    stripe: {
      checkout: {
        sessions: {
          create: async (params) => {
            embCreates++
            assert.equal(params.ui_mode, 'elements')
            assert.equal(params.redirect_on_completion, undefined)
            return { id: 'cs_emb_rental_1', client_secret: 'cs_test_secret_123' }
          },
          retrieve: async (id) => ({
            id,
            status: embStatus,
            client_secret: 'cs_test_secret_123',
          }),
        },
      },
      webhooks: { constructEvent: (raw) => JSON.parse(raw.toString()) },
    },
  }
  assert.deepEqual(await providers.rentalCheckout(db, embProvider, r3.token), {
    clientSecret: 'cs_test_secret_123',
  })
  assert.deepEqual(await providers.rentalCheckout(db, embProvider, r3.token), {
    clientSecret: 'cs_test_secret_123',
  })
  assert.equal(embCreates, 1)
  embStatus = 'complete'
  assert.deepEqual(await providers.rentalCheckout(db, embProvider, r3.token), { complete: true })
})

test('paiement tardif remboursable sans rouvrir la location annulée', (t) => {
  const { db, staff, client, ask, quote, tick } = setup(t)
  const { id, token } = ask()
  quote(id, { methods: ['card'], terms: 'advance' })
  client({ action: 'accept', version: 2, method: 'card', token })
  tick(4)
  db.transaction(() => rent.settleOnline(db, id, 'card', 32000, 'cs_late'))
  const { records: [r], warnings } = staff({})
  assert.equal(r.status, 'cancelled')
  assert.ok(warnings.some((w) => w.id === id))
  const op = { id, version: r.version, method: 'card', amount: 32000, note: 'Retour Stripe' }
  assert.throws(() => staff({ ...op, action: 'receive' }))
  assert.throws(() => staff({ ...op, action: 'refund-payment', amount: 32001 }))
  const after = staff({ ...op, action: 'refund-payment' })
  assert.equal(after.records[0].paid, 0)
  assert.equal(after.records[0].status, 'cancelled')
  assert.equal(after.slots.length, 0)
  assert.equal(after.warnings.length, 0)
})

for (const received of ['123', '0']) {
  test('échéance avant réponse Bitcoin, montant reçu ' + received, async (t) => {
    const { db, staff, client, ask, quote, tick } = setup(t)
    const bitcoin = require('../bitcoin.cjs')
    const { id, token } = ask()
    quote(id, { methods: ['bitcoin'], terms: 'advance' })
    client({ action: 'accept', version: 2, method: 'bitcoin', token })
    const service = {
      kind: 'sattleme', origin: 'https://example.invalid',
      client: {
        createInvoice: async () => ({ checkoutUrl: 'https://example.invalid/pay' }),
        getStatus: async () => ({ state: 'expired', received }),
      },
    }
    await bitcoin.rentalCheckout(db, service, token)
    tick(4)
    assert.equal(staff({}).slots.length, 8)
    await bitcoin.pollPending(db, service)
    await bitcoin.pollPending(db, service)
    tick(1)
    const { records: [r], slots } = staff({})
    assert.equal(r.status, received === '0' ? 'cancelled' : 'review')
    assert.equal(slots.length, received === '0' ? 0 : 8)
    assert.equal(r.paid, 0)
    if (received !== '0') assert.deepEqual(r.bitcoinReceipts.map((b) => b.received), [received])
  })
}

test('le PDF conserve la nature du document après annulation', async (t) => {
  const { db, staff, ask, quote, accept } = setup(t)
  for (const [version, title] of [[1, 'Demande'], [2, 'Devis'], [3, 'Contrat']]) {
    const { id, token } = ask()
    if (version >= 2) quote(id)
    if (version === 3) accept(token)
    staff({ action: 'cancel', id, version })
    const pdf = await rent.document(db, { token })
    assert.ok(pdf.includes(Buffer.from(title + ' de location', 'utf16le').swap16()))
  }
})

test('statistiques et CSV par date suisse de règlement et solde de caution', async (t) => {
  const { db, staff, ask, quote, accept, tick } = setup(t)
  const { id, token } = ask()
  quote(id, { deposit: 20000 })
  accept(token)
  const post = (action, amount, version) =>
    staff({ id, action, version, method: 'transfer', amount, note: 'Vérifié' })
  post('receive', 20000, 3)
  tick(30 + 13.5 / 24) // January 31, 23:30 UTC is February 1 in Zurich.
  post('payment', 32000, 4)
  post('retain', 3000, 5)
  tick(28)
  post('refund-payment', 5000, 6)
  post('refund', 17000, 7)
  const password = crypto.randomUUID()
  await require('../account.cjs').configure(db, password)
  const server = require('../server.cjs').start(db, 0)
  await require('node:events').once(server, 'listening')
  let browser
  try {
    browser = await require('../../front/node_modules/playwright').chromium.launch({
      executablePath: process.env.CHROMIUM_PATH,
      chromiumSandbox: true,
    })
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.goto('http://127.0.0.1:' + server.address().port + '/admin#statistiques')
    await page.fill('#password', password)
    await page.click('#signIn')
    await page.locator('#statsTabs').getByText('Locations').click()
    await page.selectOption('#statsPeriod', 'custom')
    const period = async (from, to, amounts) => {
      await page.fill('#statsFrom', from)
      await page.fill('#statsTo', to)
      await page.dispatchEvent('#statsTo', 'change')
      const figures = page.locator('#rentalStatsView .links-figures strong')
      assert.deepEqual((await figures.allTextContents()).slice(0, 3), amounts)
    }
    await period('2027-01-01', '2027-01-31', ['0.00 CHF', '0.00 CHF', '200.00 CHF'])
    await period('2027-02-01', '2027-02-28', ['320.00 CHF', '30.00 CHF', '170.00 CHF'])
    const download = page.waitForEvent('download')
    await page.click('#statsExport')
    const csv = require('node:fs').readFileSync(await (await download).path(), 'utf8')
    assert.match(csv, /"320.00";"170.00";"30.00"/)
    await period('2027-03-01', '2027-03-31', ['-50.00 CHF', '0.00 CHF', '0.00 CHF'])
  } finally {
    await browser?.close()
    await new Promise((resolve) => server.close(resolve))
  }
})
