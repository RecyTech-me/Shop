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
  const app = createApp({
    rootDir,
    databasePath: ':memory:',
    startBackgroundTasks: false,
    env: {
      NODE_ENV: 'test',
      ADMIN_USERNAME: 'admin',
      ADMIN_PASSWORD: secret(),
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
  assert.equal(await page.locator('#products .product').count(), 2)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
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
})
