const assert = require('node:assert/strict')
const path = require('node:path')
const { once } = require('node:events')
const { test } = require('node:test')
const { chromium } = require(
  require.resolve('playwright', { paths: [path.resolve(__dirname, '../front')] }),
)
const rootDir = path.resolve(process.argv[2])
const { createApp } = require(path.join(rootDir, 'app'))
const { createProduct } = require(path.join(rootDir, 'lib/db'))
const secret = () => require('node:crypto').randomBytes(32).toString('hex')
test('production catalogue uses live routes and retains cart through checkout', async (t) => {
  const password = secret()
  const app = createApp({
    rootDir,
    databasePath: ':memory:',
    startBackgroundTasks: false,
    env: {
      NODE_ENV: 'test',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: password,
      SESSION_SECRET: secret(),
      ORDER_VIEW_TOKEN_SECRET: secret(),
    },
  })
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    app.locals.runtime.stop()
  })
  const url = 'http://127.0.0.1:' + server.address().port
  for (const [name, category, cost, n] of [
    ['Écran <Test>', 'Écran', '45', 2],
    ['Test PC', 'Laptop', '100', 1],
    ['Absent', 'Laptop', '10', 0],
  ]) {
    createProduct(app.locals.runtime.db, {
      product_kind: 'product',
      name,
      categories: category,
      price_chf: cost,
      inventory: String(n),
      short_description: 'Local',
      description: 'Test',
      published: '1',
    })
  }
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } })
  page.setDefaultTimeout(5000)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (e) => {
    if (e.type() === 'error') errors.push(e.text())
  })
  await page.route('https://**/*', (r) => r.abort())
  assert.equal((await page.goto(url)).status(), 200)
  assert.equal(await page.locator('.staff').count(), 0)
  assert.equal(await page.locator('#products .product').count(), 2)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await page.locator('a.cart').focus()
  await page.keyboard.press('Tab')
  const search = page.locator('#searchInput')
  assert(await search.evaluate((el) => el.matches(':focus-visible')))
  assert.equal(await search.evaluate((el) => getComputedStyle(el).outlineStyle), 'none')
  assert.equal(
    await page.locator('.search').evaluate((el) => getComputedStyle(el).outlineStyle),
    'solid',
  )
  await page.fill('#searchInput', 'ecran')
  assert.equal(await page.locator('.product:visible .title').innerText(), 'Écran <Test>')
  await page.fill('#searchInput', '')
  await page.click('#filterButton')
  await page.fill('#minPrice', '50')
  assert.equal(await page.locator('.product:visible .title').innerText(), 'Test PC')
  await page.click('#reset')
  await page.locator('[data-cat="Laptop"]').click()
  assert.equal(await page.locator('.product:visible').count(), 1)
  assert.deepEqual(errors, [])
  await page.locator('.product:visible').click()
  await page.getByRole('button', { name: 'Ajouter au panier' }).click()
  await page.waitForSelector('.flash')
  await page.setViewportSize({ width: 1440, height: 940 })
  await page.goto(url)
  assert.equal(await page.locator('.cart .count').innerText(), '1')
  await page.click('a.cart')
  await page.getByRole('link', { name: 'Passer au paiement' }).click()
  await page.waitForURL('**/checkout')
  assert.match(await page.innerText('#checkout-order-total'), /111/)
  await page.goto(url + '/admin/login')
  await page.fill('input[name=username]', 'admin')
  await page.fill('input[name=password]', password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await page.waitForURL(url + '/')
  await page.reload()
  const nav = page.locator('.staff')
  await nav.waitFor()
  await nav.locator('.staff-plus').click()
  await nav.getByRole('link', { name: 'Mon compte' }).waitFor()
  await page.keyboard.press('Escape')
  assert.equal(await nav.getByRole('link', { name: 'Mon compte' }).isVisible(), false)
  for (const width of [1440, 1211, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 })
    if (width <= 1210) await nav.locator('.staff-toggle').click()
    await nav.getByText('Commandes').waitFor()
    if (width <= 1210) await nav.getByRole('link', { name: 'Mon compte' }).waitFor()
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    if (process.env.PREVIEW_DIR)
      await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, width + '.png') })
    if (width <= 1210) await page.keyboard.press('Escape')
  }
  await nav.locator('.staff-toggle').click()
  await nav.getByRole('button', { name: 'Déconnexion' }).click()
  await page.waitForURL('**/admin/login')
  await page.goto(url)
  assert.equal(await page.locator('.staff').count(), 0)
})
