const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { database } = require('../db.cjs'),
  { configure, issue } = require('../account.cjs')
const { start } = require('../server.cjs')
const { once } = require('node:events')
const password = crypto.randomUUID()

async function setup(t) {
  const db = database(':memory:')
  await configure(db, password)
  const server = start(db, 0)
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  t.after(async () => {
    server.close()
    await once(server, 'close')
    db.close()
  })
  return { db, origin }
}
test('public landing, origin checks, private sessions, one-time links and logout', async (t) => {
  const { db, origin } = await setup(t)
  const get = (path, cookie = '') => fetch(origin + path, { headers: { cookie } })
  const post = (path, body, cookie = '', source = origin) =>
    fetch(origin + '/api/' + path, {
      method: 'POST',
      headers: { cookie, origin: source, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const list = await get('/api/products')
  assert.equal(list.headers.get('access-control-allow-origin'), '*')
  assert.equal(list.headers.get('cache-control'), 'public, max-age=120')
  const data = await list.json()
  assert.deepEqual(await (await get('/wp-json/wc/v3/products')).json(), data)
  const pc = data.find((p) => p.slug === 'optiplex7060')
  assert.equal(pc.price, '50.00')
  assert.deepEqual(pc.price_range, { min_price: '50.00', max_price: '65.00' })
  assert.equal(pc.stock_quantity, 13)
  assert.equal((await fetch(pc.images[0].src)).status, 200)
  assert.equal(
    (await fetch(pc.permalink, { redirect: 'manual' })).headers.get('location'),
    '/#produit/optiplex7060',
  )
  assert.equal((await get('/api/admin/dashboard')).status, 401)
  const cookie = (r) => r.headers.get('set-cookie').split(';')[0]
  assert.equal((await post('admin/product', {})).status, 401)
  const a = cookie(await get('/api/session')),
    b = cookie(await get('/api/session'))
  const input = {
    key: crypto.randomUUID(),
    contact: { firstName: 'Test', lastName: 'Local', contactEmail: 'test@example.org' },
    lines: [{ product: 'noel', variant: 'base', accessory: false, quantity: 1 }],
    method: 'cash',
    pickup: true,
    expected: 7200,
  }
  assert.equal((await post('orders', input, a, 'https://other.invalid')).status, 403)
  const saved = await (await post('orders', input, a)).json()
  assert.equal(saved.totalCents, 7200)
  assert.equal(
    (await (await post('orders/pending', { key: input.key }, a)).json()).order.ref,
    saved.ref,
  )
  assert.equal((await (await post('orders/pending', { key: input.key }, b)).json()).order, null)
  assert.equal((await (await post('orders', input, a)).json()).ref, saved.ref)
  const orders = async (key) => (await (await get('/api/session', key)).json()).orders
  assert.equal((await orders(b)).length, 0)
  assert.equal(
    (await post('order', { ref: saved.ref, version: 1, action: 'cancelOrder' }, b)).status,
    404,
  )
  assert.equal((await post('order', { ref: saved.ref, version: 1, action: 'paid' }, a)).status, 400)
  const token = db.transaction(() => issue(db, saved.ref, input.contact.contactEmail))
  assert.equal((await post('exchange', { key: token }, b)).status, 200)
  assert.equal((await post('exchange', { key: token }, a)).status, 404)
  assert.equal((await orders(a)).length, 0)
  assert.equal((await orders(b)).length, 1)
  assert.equal((await post('admin/login', { password: 'incorrect' })).status, 401)
  const login = await post('admin/login', { password })
  assert.match(login.headers.get('set-cookie'), /HttpOnly; SameSite=Strict/)
  const admin = cookie(login)
  assert.equal((await get('/api/admin/dashboard', admin)).status, 200)
  assert.equal((await post('admin/logout', {}, admin)).status, 200)
  assert.equal((await get('/api/admin/dashboard', admin)).status, 401)
  assert.equal((await post('admin/logout', {}, admin)).status, 200)
  assert.equal((await get('/data/sandbox.sqlite')).status, 404)
})
test('Chromium checkout → reload → edit → admin → tracking', async (t) => {
  const { db, origin } = await setup(t)
  db.run('CREATE TABLE legacy_records(kind TEXT, id TEXT, data TEXT)')
  const specs = [
    { label: 'Processeur', value: '<test> & CPU' },
    { label: 'Poids', value: '999 kg' },
  ]
  db.run(
    `INSERT INTO legacy_records SELECT 'products', CAST(id AS TEXT), ? FROM products WHERE slug='optiplex7060'`,
    JSON.stringify({ info_rows_json: JSON.stringify(specs), admin_notes: 'private-note' }),
  )
  const listing = await (await fetch(origin + '/api/products')).json()
  assert.deepEqual(listing.find((p) => p.slug === 'optiplex7060').specs, [
    ['Processeur', '<test> & CPU'],
  ])
  assert(!JSON.stringify(listing).includes('private-note'))
  const { chromium } = require(
    require.resolve('playwright', {
      paths: [require('node:path').resolve(__dirname, '../../front')],
    }),
  )
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 850 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('console', (m) => {
      if (m.text().includes('Content Security Policy')) errors.push(m.text().slice(0, 200))
    })
    page.setDefaultTimeout(4000)
    await page.route('https://**/*', (r) => r.abort())
    try {
      await page.goto(origin + '/#produit/optiplex7060')
      await page.waitForSelector('#specList dt:has-text("Processeur")')
      assert.equal(await page.locator('#specList dd').first().textContent(), '<test> & CPU')
      assert.equal(await page.locator('#specList dt:has-text("Poids")').count(), 1)
      assert(!(await page.innerText('#specList')).includes('999 kg'))
      await page.click('#addButton')
      await page.click('#pickup')
      await page.click('#orderButton')
      for (const [k, v] of Object.entries({
        firstName: 'Demo',
        lastName: 'Local',
        contactEmail: 'demo@example.org',
      }))
        await page.fill('#' + k, v)
      await page.click('#cashPay')
      await page.click('#reviewButton')
      // Commit the order, then lose both the response and the immediate reconciliation.
      await page.route('**/api/orders/pending', (r) => r.abort())
      await page.route('**/api/orders', async (r) => {
        await r.fetch()
        await r.abort()
      })
      await page.click('#simulateButton')
      await page.waitForSelector('#simulateButton:not([disabled])')
      assert.equal(db.one('SELECT count(*) n FROM orders').n, 1)
      await page.unroute('**/api/orders')
      await page.unroute('**/api/orders/pending')
      await page.reload()
      await page.waitForSelector('#tracking')
      const ref = await page.innerText('#orderRef')
      assert.equal(db.one('SELECT count(*) n FROM orders').n, 1)
      await page.reload()
      await page.waitForSelector('#tracking')
      assert.equal(await page.innerText('#orderRef'), ref)
      // Simulate provider completion while the authoritative record is still unpaid.
      await page.evaluate(() => pollStripePaid(order.ref, 8))
      assert.match(await page.innerText('#orderNote'), /Vérification/)
      await page.waitForSelector('#refreshPayment:visible')
      assert.match(await page.innerText('#orderNote'), /pas encore confirmé/)
      assert.notEqual(await page.innerText('#paymentBadge'), 'Payé')
      await page.reload()
      await page.waitForSelector('#tracking')
      await page.click('#editContact')
      await page.fill('#track-firstName', 'Amélie')
      await page.click('#saveAction')
      await page.waitForSelector('#orderContact:has-text("Amélie")')
      const admin = await browser.newPage()
      admin.setDefaultTimeout(5000)
      try {
        await admin.goto(origin + '/admin')
        await admin.fill('#password', password)
        await admin.click('#accountForm button')
        await admin.waitForSelector('#dashboard')
        await admin.click('#dashAll')
        await admin.fill('#findOrder', 'amelie')
        await admin.click('.order-row:has-text("Amélie")')
        await admin.getByText('Commencer la préparation', { exact: true }).click()
        await admin.getByRole('button', { name: 'Confirmer', exact: true }).click()
        await admin.waitForSelector('h2:has-text("En préparation")')
        await page.reload()
        await page.waitForSelector('#orderState:has-text("En préparation")')
        assert(await page.isHidden('#cancelOrder'))
        assert.equal(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          true,
        )
        const code = db.transaction(() =>
          issue(db, page.url().split('/').at(-1), 'demo@example.org'),
        )
        assert.ok(code)
        const recovery = await browser.newPage()
        await recovery.goto(origin + '/#suivi')
        await recovery.waitForSelector('#lookup')
        // Continue in the already open shop, then try the same single-use link again.
        await recovery.evaluate((token) => (location.hash = 'acces/' + token), code)
        await recovery.waitForSelector('#tracking:visible')
        assert.equal(await recovery.innerText('#orderRef'), ref)
        await recovery.evaluate((token) => (location.hash = 'acces/' + token), code)
        await recovery.waitForSelector('#lookupHeading:has-text("Lien expiré ou invalide")')
        await recovery.close()
        const incoming = {
          lines: [{ product: 'hp240c', variant: 'base', quantity: 1, accessory: false }],
          method: 'transfer',
          pickup: false,
          expected: 4700,
          key: crypto.randomUUID(),
          contact: {
            firstName: 'Client',
            lastName: 'Test',
            contactEmail: 'parcel@example.org',
            street: 'Rue Exemple 1',
            town: 'Lausanne',
            postal: '1000',
          },
        }
        const { create } = require('../orders.cjs')
        const parcelOrder = db.transaction(() => create(db, 'parcel-check', incoming))
        const longRef = 'RCT-123ABC456DEF7890'
        db.run("UPDATE orders SET ref=?,parcels='[]' WHERE ref=?", longRef, parcelOrder.ref)
        await admin.setViewportSize({ width: 320, height: 850 })
        await admin.reload()
        await admin.waitForSelector('#adminNav')
        await admin.goto(origin + '/admin#dossier/' + longRef)
        await admin.waitForSelector('#orderRef:has-text("' + longRef + '")')
        assert(await admin.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
        await admin.click('#editDispatch')
        await admin.click('#addParcel')
        await admin.getByLabel('Colis 1 · Transporteur', { exact: true }).fill('La Poste')
        await admin.getByLabel('N° de suivi', { exact: true }).fill('AUDIT-123')
        await admin.click('#dispatchForm .basket-save')
        await admin.waitForSelector('#dispatchInfo:has-text("AUDIT-123")')
        assert.deepEqual(errors, [])
      } catch (e) {
        console.log('admin', (await admin.innerText('body')).slice(0, 300))
        throw e
      }
    } catch (e) {
      console.log('client', errors, (await page.innerText('body')).slice(0, 580))
      throw e
    }
  } finally {
    await browser.close()
  }
})
test('admin creates a draft, adds stock, publishes it and checks the storefront', async (t) => {
  const { origin, db } = await setup(t)
  const { chromium } = require(
    require.resolve('playwright', {
      paths: [require('node:path').resolve(__dirname, '../../front')],
    }),
  )
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  t.after(() => browser.close())
  const page = await browser.newPage()
  page.setDefaultTimeout(8000)
  await page.route('https://**/*', (r) => r.abort())
  await page.goto(origin + '/admin#produits')
  await page.fill('#password', password)
  await page.click('#accountForm button')
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  await page.setViewportSize({ width: 360, height: 780 })
  await page.click('#newProduct')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  for (const [label, value] of [
    ['Nom du produit', 'Modèle local'],
    ['Libellé court', 'Portable'],
    ['Description', 'Test <local>'],
    ['Adresse du produit', 'modele-local'],
    ['Prix en CHF', '45.50'],
  ])
    await page.getByLabel(label).fill(value)
  await page.waitForSelector('#missingProductWeight')
  const files = page.locator('#productPhotos')
  await files.setInputFiles({
    name: 'invalid.png',
    mimeType: 'image/png',
    buffer: Buffer.from('invalid'),
  })
  await click('Enregistrer')
  const errorNotice = page.locator('#notice.error-notice:has-text("Photo invalide")')
  await errorNotice.waitFor()
  assert.equal(await errorNotice.evaluate((node) => getComputedStyle(node).position), 'fixed')
  const image = require('sharp')({
    create: { width: 24, height: 18, channels: 4, background: '#19875480' },
  })
  await files.setInputFiles([
    { name: 'a.png', mimeType: 'image/png', buffer: await image.png().toBuffer() },
    { name: 'b.jpg', mimeType: 'image/jpeg', buffer: await image.jpeg().toBuffer() },
  ])
  await click('Enregistrer')
  const row = page.locator('#results section').filter({ hasText: 'Modèle local' })
  const productRow = page.locator('#catalogRows .catalog-row').filter({ hasText: 'Modèle local' })
  await productRow.getByText(/Brouillon/).waitFor()
  const saved = page.locator('#notice.saved-notice')
  await saved.waitFor()
  assert.equal(await saved.evaluate((node) => getComputedStyle(node).position), 'fixed')
  await saved.waitFor({ state: 'hidden', timeout: 5000 })
  const url = origin + '/products/modele-local'
  assert.equal((await fetch(url)).status, 404)
  await page.getByRole('link', { name: 'Stock', exact: true }).click()
  await page.waitForSelector('#warehouseCategory')
  assert.equal(await page.locator('#migrationIssues').count(), 0)
  await page.click('#stockList a[href="#stock/modele-local"]')
  await page.waitForSelector('.inventory .rt-trigger')
  assert.equal(await page.locator('.inventory summary').count(), 0)
  await row.getByText('Ajouter un exemplaire').click()
  await row.getByLabel('Service Tag').fill('SERIAL-01')
  await click('Enregistrer')
  await row.getByText(/1 disponible/).waitFor()
  await page.getByRole('searchbox').fill('serial-01')
  await row.getByText('SERIAL-01').waitFor()
  await click('Bloquer')
  await row.getByText(/0 disponibles/).waitFor()
  await click('Débloquer')
  await row.getByText(/1 disponible/).waitFor()
  await row.getByText('Ajouter un lot').click()
  await page.getByLabel('Numéros de série').fill('TEST-A\nTEST-B')
  await click('Enregistrer le lot')
  await row.getByText(/3 disponibles/).waitFor()
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.getByRole('link', { name: 'Produits' }).click()
  await productRow.locator('.product-link').click()
  await page.getByLabel('Publier dans la boutique').check()
  await click('Enregistrer')
  await productRow.getByText(/Publié/).waitFor()
  const listing = (await (await fetch(origin + '/api/products')).json()).find(
    (p) => p.slug === 'modele-local',
  )
  assert.equal(listing.stock_quantity, 3)
  assert(!JSON.stringify(listing).includes('SERIAL-01'))
  assert.equal(listing.price, '45.50')
  assert.equal(listing.images.length, 2)
  for (const image of listing.images) {
    const res = await fetch(image.src)
    assert.equal(res.headers.get('content-type'), 'image/webp')
    assert.equal(res.headers.get('cache-control'), 'public, max-age=300')
    const etag = res.headers.get('etag')
    assert.ok(etag)
    assert.equal((await fetch(image.src, { headers: { 'If-None-Match': etag } })).status, 304)
    const meta = await require('sharp')(Buffer.from(await res.arrayBuffer())).metadata()
    assert.equal(meta.format, 'webp')
    assert.equal(meta.width, 24)
    assert.equal(meta.hasAlpha, image.position === 0)
  }
  const adminHtmlRes = await fetch(origin + '/admin')
  assert.equal(adminHtmlRes.headers.get('cache-control'), 'no-store')
  const adminHtml = await adminHtmlRes.text()
  const adminJsUrl = adminHtml.match(/src="(\/admin\.js\?v=[0-9a-f]{10})"/)?.[1]
  assert.ok(adminJsUrl)
  const adminJsRes = await fetch(origin + adminJsUrl)
  assert.equal(adminJsRes.headers.get('cache-control'), 'public, max-age=31536000, immutable')
  const adminJsEtag = adminJsRes.headers.get('etag')
  assert.ok(adminJsEtag)
  assert.equal(
    (await fetch(origin + adminJsUrl, { headers: { 'If-None-Match': adminJsEtag } })).status,
    304,
  )
  await page.click('#adminNav a[href="#promos"]')
  await page.click('#createPromo')
  await page.fill('#promoName', 'LOCAL10')
  await page.fill('#promoValue', '10')
  await page.press('#promoValue', 'Enter')
  await page.waitForSelector('#promoList:has-text("LOCAL10")')
  await page.reload()
  await page.waitForSelector('#promoList:has-text("LOCAL10")')
  await page.click('#adminNav a[href="#accueil"]')
  await page.click('#dashboard a[href="#nouvelle"]')
  const selectedMode = page.locator('#saleModes [aria-pressed=true]')
  assert.equal(await selectedMode.evaluate((n) => getComputedStyle(n).color), 'rgb(255, 255, 255)')
  await page.click('#salePay + .rt-trigger')
  await page.keyboard.press('Escape')
  await page.fill('#saleSearch', 'TEST-B')
  await page.waitForSelector('#saleHits .sale-hit b')
  await page.locator('#saleHits button').first().click()
  await page.fill('#saleFirst', 'Test')
  await page.fill('#saleLast', 'Local')
  await page.fill('#saleEmail', 'local@example.org')
  await page.selectOption('#salePaid', 'paid')
  await page.fill('#saleMemo', 'Interne uniquement')
  await page.click('#saleSave')
  await page.waitForSelector('#tracking:has-text("Modèle local")')
  await page.waitForSelector('#assigned:has-text("TEST-B")')
  await page.waitForSelector('#dispatchInfo:has-text("Interne uniquement")')
  await page.click('#editDispatch')
  await page.fill('#handoff', 'Mardi matin')
  await page.click('#dispatchForm .basket-save')
  await page.waitForSelector('#orderAddress:has-text("Mardi matin")')
  await page.click('#invoiceDoc')
  await page.waitForSelector('#docTotals:has-text("40.95 CHF")')
  const ref = page.url().split('/').pop()
  const file = origin + '/api/admin/documents/' + ref + '/facture-0.pdf'
  assert.equal((await fetch(file)).status, 401)
  const invoice = await page.request.get(file)
  assert.equal(invoice.headers()['content-type'], 'application/pdf')
  assert.equal((await invoice.body()).subarray(0, 5).toString(), '%PDF-')
  await page.click('#closeDoc')
  await page.click('#contactClient')
  await page.selectOption('#composeKind', 'support')
  assert.equal(
    await page
      .locator('#composeKind')
      .evaluate((n) => n.offsetWidth === document.getElementById('composeSubject').offsetWidth),
    true,
  )
  await page.fill('#composeSubject', 'Suivi local')
  await page.click('#composeSend')
  await page.waitForSelector('#mailHistory:has-text("Suivi local")')
  await page.reload()
  await page.waitForSelector('#orderAddress:has-text("Mardi matin")')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.click('#adminNav a[href="#accueil"]')
  await page.click('#dashboard a[href="#statistiques"]')
  await page.waitForSelector('#statsPanels:has-text("40.95 CHF")')
  await page.click('#statsPeriod + .rt-trigger')
  await page.getByRole('option', { name: '7 derniers jours' }).click()
  assert.equal(await page.inputValue('#statsPeriod'), '7')
  await page.waitForSelector('#statsMethod + .rt-trigger')
  await page.click('#openShop')
  await page.waitForSelector('#products')
  await page.waitForSelector('body.has-shop-admin')
  await page.goto(url)
  await page.waitForSelector('#detailTitle:has-text("Modèle local")')
  await page.waitForSelector('#editProductLink:not([hidden])')
  assert.equal(await page.getAttribute('#editProductLink', 'href'), '/admin#produits/modele-local')
  assert.equal(listing.description, 'Test <local>')
  assert.equal(await page.innerText('#productDescription p'), listing.description)
  assert.equal(await page.locator('#detailType, #detailDescription, #products .type').count(), 0)
  assert(!(await page.innerText('.product-intro')).includes(listing.description))
  await page.click('#addButton')
  await page.waitForSelector('#cartItems:has-text("Modèle local")')
  await page.waitForSelector('#estimatedDelivery:has-text("Poids manquant")')
  assert(await page.locator('#orderButton').isEnabled())
  const { quote } = require('../catalog.cjs')
  const delivery = quote(db, {
    pickup: false,
    method: 'transfer',
    lines: [{ product: 'modele-local', variant: 'base', quantity: 1, accessory: false }],
  })
  assert.equal(delivery.fee, 2100)
  assert.deepEqual(delivery.parcels, [{ grams: 30000, estimated: true }])
  await page.goto(url)
  await page.click('#editProductLink')
  await page.waitForSelector('#productEditor')
  assert.equal((await page.request.get(origin + '/api/admin/dashboard')).status(), 200)
  assert.ok(page.url().endsWith('#produits/modele-local'))
})
test('migrated staff login, rejected password, reload, logout and re-login', async (t) => {
  const db = database(':memory:')
  db.run(
    'CREATE TABLE staff(name TEXT PRIMARY KEY COLLATE NOCASE,role TEXT,salt TEXT,verifier TEXT,legacy INTEGER)',
  )
  db.run(
    'CREATE TABLE staff_sessions(digest TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,name TEXT REFERENCES staff)',
  )
  const salt = crypto.randomUUID().replaceAll('-', '')
  db.run(
    "INSERT INTO staff VALUES('Equipe','admin',?,?,1)",
    salt,
    require('node:crypto').scryptSync(password, salt, 64).toString('hex'),
  )
  const server = start(db, 0)
  await once(server, 'listening')
  t.after(() => {
    server.close()
    db.close()
  })
  const { chromium } = require(
    require.resolve('playwright', {
      paths: [require('node:path').resolve(__dirname, '../../front')],
    }),
  )
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  t.after(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  page.setDefaultTimeout(8000)
  await page.goto('http://127.0.0.1:' + server.address().port + '/admin')
  await page.waitForSelector('#username:focus')
  assert.equal(await page.innerText('#notice'), '')
  assert.equal(await page.textContent('#loginError'), '')
  assert(
    await page.evaluate(
      () =>
        document.querySelector('#signIn').getBoundingClientRect().top -
          document.querySelector('#password').getBoundingClientRect().bottom >=
        16,
    ),
  )
  await page.fill('#username', ' equipe ')
  await page.fill('#password', 'incorrect')
  await page.press('#password', 'Enter')
  await page.waitForSelector('#loginError:has-text("Identifiants invalides")')
  for (let i = 0; i < 2; i++) {
    await page.fill('#username', ' equipe ')
    await page.fill('#password', password)
    await page.click('#signIn')
    await page.waitForSelector('#dashboard')
    await page.reload()
    await page.waitForSelector('#dashboard')
    const origin = new URL(page.url()).origin
    await page.waitForFunction(() => !busy)
    if (i === 0) {
      // A failed storefront logout must retain an explicit retry and lock other tabs.
      const shop = await page.context().newPage()
      await shop.setViewportSize({ width: 1280, height: 850 })
      try {
        await shop.goto(origin + '/#catalogue')
        await shop.waitForSelector('#shopAdminLogout:visible')
        await shop.route('**/api/admin/logout', (route) =>
          route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"offline"}' }))
        await shop.click('#shopAdminLogout')
        await shop.waitForSelector('#shopAdminLogout:has-text("non confirmée")')
        await page.waitForSelector('#retryLogout:visible')
        assert.equal((await page.request.get(origin + '/api/admin/dashboard')).status(), 200)
        await shop.unroute('**/api/admin/logout')
        await shop.click('#shopAdminLogout')
        await shop.waitForSelector('#shopAdminLogout', { state: 'hidden' })
        await page.waitForSelector('#retryLogout', { state: 'hidden' })
        assert.equal((await page.request.get(origin + '/api/admin/dashboard')).status(), 401)
      } finally { await shop.close() }
    } else {
      // Hold a dashboard response while signing out, then let the stale response arrive.
      let release, fetched, finished
      const gate = new Promise((resolve) => { release = resolve })
      const started = new Promise((resolve) => { fetched = resolve })
      const delivered = new Promise((resolve) => { finished = resolve })
      await page.route('**/api/admin/dashboard', async (route) => {
        const response = await route.fetch()
        fetched()
        await gate
        try { await route.fulfill({ response }) } finally { finished() }
      })
      try {
        await page.evaluate(() => { api('dashboard') })
        await started
        await page.click('#logout')
        await page.waitForSelector('#accountForm')
        await page.waitForSelector('#retryLogout', { state: 'hidden' })
      } finally { release() }
      await delivered
      await page.unroute('**/api/admin/dashboard')
      assert.equal((await page.request.get(origin + '/api/admin/dashboard')).status(), 401)
      assert.equal(await page.textContent('#loginError'), '')
      assert(await page.isHidden('#adminNav'))
    }
  }
})

test('multi-criteria picker, shared limits, different lines and cart editing', async (t) => {
  const { db, origin } = await setup(t)
  db.run('CREATE TABLE shared_stock(variant INTEGER PRIMARY KEY,pool INTEGER)')
  db.run('CREATE TABLE cable_options(product INTEGER PRIMARY KEY)')
  const product = Number(
    db.run(
      "INSERT INTO products(slug,name,category,label,description,pack) VALUES('portable-test','Portable',1,'Test','Description',0)",
    ).lastInsertRowid,
  )
  const variants = [
    'Bon · Batterie : Bonne',
    'Bon · Batterie : Moyenne',
    'Moyen · Batterie : Bonne',
    'Mauvais · Batterie : Bonne',
  ].map((config, i) =>
    Number(
      db.run(
        'INSERT INTO variants(product,code,label,cents,grams) VALUES(?,?,?,?,2000)',
        product,
        'v' + i,
        'État : ' + config,
        5000 - i * 500,
      ).lastInsertRowid,
    ),
  )
  for (const id of variants.slice(0, 3))
    db.run('INSERT INTO shared_stock VALUES(?,?)', id, variants[0])
  for (let i = 0; i < 2; i++)
    db.run(
      "INSERT INTO units(variant,identifier,kind) VALUES(?,?,'internal')",
      variants[0],
      'demo-unit-' + i,
    )
  const { quote } = require('../catalog.cjs')
  const line = (i, quantity = 1) => ({
    product: 'portable-test',
    variant: 'v' + i,
    quantity,
    accessory: false,
  })
  const sum = (...lines) => quote(db, { lines, method: 'transfer', pickup: true }).total
  assert.throws(() => sum(line(0, 2)), /configuration/)
  assert.equal(sum(line(0), line(1)), 9500)
  assert.throws(() => sum(line(0), line(1), line(2)), /Stock insuffisant/)
  const { chromium } = require(
    require.resolve('playwright', {
      paths: [require('node:path').resolve(__dirname, '../../front')],
    }),
  )
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 390, height: 850 } })
  page.setDefaultTimeout(7500)
  await page.route('https://**/*', (r) => r.abort())
  await page.goto(origin + '/products/portable-test')
  await page.waitForSelector('#variantOptions .rt-trigger')
  assert(await page.isDisabled('#increaseQty'))
  assert(await page.locator('#variantOptions option[value="Mauvais"]').isDisabled())
  await page.click('#addButton')
  await page.click('.other-config')
  await page.waitForSelector('#productPage:not([hidden])')
  assert(await page.locator('#variantOptions option[value="Bonne"]').isDisabled())
  await page.click('#addButton')
  await page.waitForSelector('#cartItems article:nth-child(2)')
  await page.reload()
  await page.waitForSelector('#cartItems article:nth-child(2)')
  await page.locator('[data-action=edit]').last().click()
  await page.locator('#cartConfiguration').getByRole('combobox', { name: 'État' }).click()
  await page.getByRole('option', { name: 'Moyen', exact: true }).click()
  await page.click('[data-action=save]')
  await page.waitForSelector('#cartItems article:has-text("Moyen")')
  assert.equal(await page.textContent('#cartTotal'), '90.00 CHF')
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  db.run('DELETE FROM shared_stock')
  assert.equal(sum(line(0, 2)), 10000)
})

test('staff-only discounts, fulfilment notes, immediate handover and document settings', async (t) => {
  const { db } = await setup(t)
  const { sale } = require('../staff-sale.cjs')
  const { dashboard, operate } = require('../admin.cjs')
  const { read, create } = require('../orders.cjs')
  const { issuer, saveIssuer } = require('../admin-settings.cjs')
  const user = { name: 'Local', role: 'admin' }
  const input = {
    key: crypto.randomUUID(),
    contact: { firstName: 'Test', lastName: 'Local', contactEmail: 'test@example.org' },
    lines: [{ product: 'noel', variant: 'base', accessory: false, quantity: 1 }],
    method: 'cash',
    pickup: true,
    paid: true,
    immediate: true,
    manualCents: 1000,
    expected: 6300,
    memo: 'interne',
  }
  assert.throws(() => db.transaction(() => create(db, 'client', input)), /prix/)
  const ref = db.transaction(() => sale(db, user, input))
  assert.equal(
    db.transaction(() => sale(db, user, input)),
    ref,
  )
  const [order] = dashboard(db).orders
  assert.equal(order.staffNote, 'interne')
  assert.equal(order.stage, 3)
  assert.equal(order.totalCents, 6300)
  assert.equal(order.immediate, true)
  const publicOrder = read(db, db.one('SELECT * FROM orders WHERE ref=?', ref))
  assert.equal(publicOrder.staffNote, undefined)
  assert.equal(publicOrder.lines[0].units, undefined)
  db.transaction(() =>
    operate(db, user.name, {
      ref,
      version: order.version,
      action: 'open-case',
      index: 0,
      kind: 'Garantie',
      reason: 'Test',
    }),
  )
  assert.equal(dashboard(db).orders[0].requests.length, 1)
  const update = { revision: issuer(db).revision, name: 'Test' }
  assert.throws(() => saveIssuer(db, user, update), /réservé/)
  user.role = 'superadmin'
  db.transaction(() => saveIssuer(db, user, update))
  assert.equal(issuer(db).name, 'Test')
  assert.throws(() => saveIssuer(db, user, update), /modifiés/)
})

test('release probes serve storefront, admin, selector assets and catalogue', async (t) => {
  const { origin } = await setup(t)
  const suffix = '?release=' + 'a'.repeat(40)
  const get = async (path) => {
    const response = await fetch(origin + path + suffix)
    assert.equal(response.status, 200, path)
    return response
  }
  assert.match(await (await get('/')).text(), /data-connected/)
  assert.match(await (await get('/admin')).text(), /id="accountForm"/)
  assert.match(await (await get('/admin.js')).text(), /rt-trigger/)
  assert.match(await (await get('/admin.css')).text(), /\.rt-trigger/)
  assert.ok(Array.isArray(await (await get('/api/products')).json()))
})

test('connected admin screens render dashboard, promos, stats tabs, settings and categories', async (t) => {
  const { origin } = await setup(t)
  const { chromium } = require(
    require.resolve('playwright', {
      paths: [require('node:path').resolve(__dirname, '../../front')],
    }),
  )
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(7500)
  await page.route('https://**/*', (r) => r.abort())
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(origin + '/admin')
  await page.fill('#password', password)
  await page.click('#accountForm button')
  await page.waitForSelector('#dashboard:not([hidden])')
  await page.goto(origin + '/admin#promos')
  await page.waitForSelector('#promotions:not([hidden])')
  await page.click('#createPromo')
  await page.waitForSelector('#promoDialog[open]')
  await page.click('#cancelPromo')
  await page.goto(origin + '/admin#statistiques')
  await page.waitForSelector('#statsTabs')
  await page.click('#statsTabs button[data-tab="traffic"]')
  await page.waitForSelector('#trafficView:not([hidden])')
  await page.click('#statsTabs button[data-tab="links"]')
  await page.waitForSelector('#linksView:not([hidden])')
  await page.goto(origin + '/admin#parametres')
  await page.waitForSelector('#settings:not([hidden])')
  await page.goto(origin + '/admin#produits')
  await page.waitForSelector('#manageCategories')
  await page.click('#manageCategories')
  await page.waitForSelector('#categoriesDialog[open]')
  await page.click('#closeTags')
  assert.deepEqual(errors, [])
})
