const assert = require('node:assert/strict')
const { once } = require('node:events')
const { chromium } = require('playwright')
const http = require('node:http')
const serve = require('../serve.cjs')
const { pathToFileURL } = require('node:url')
const path = require('node:path')
async function run() {
  const server = serve(0)
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const request = (options = {}) =>
    new Promise((resolve, reject) => {
      http
        .get(origin, options, (response) => {
          response.resume()
          resolve(response)
        })
        .on('error', reject)
    })
  let browser
  try {
    const index = await request()
    assert.equal(index.statusCode, 200)
    assert.equal(index.headers['x-content-type-options'], 'nosniff')
    assert.equal(index.headers['referrer-policy'], 'no-referrer')
    assert.match(index.headers['content-security-policy'], /frame-ancestors 'none'/)
    assert.equal((await request({ method: 'POST' })).statusCode, 405)
    assert.equal((await request({ headers: { host: 'unexpected.test' } })).statusCode, 403)
    for (const file of [
      '/admin.js.map',
      '/package.json',
      '/assets/../index.html',
      '/admin-portable.html',
    ]) {
      assert.equal((await request({ path: file })).statusCode, 404)
    }
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, chromiumSandbox: true })
    const page = await browser.newPage()
    page.setDefaultTimeout(4500)
    const errors = []
    page.on('pageerror', (err) => errors.push(err.message))
    await page.route('https://**/*', (r) => r.abort())
    await page.addInitScript(() => {
      window.violations = []
      document.addEventListener('securitypolicyviolation', (e) => violations.push(e.effectiveDirective))
    })
    await page.goto(origin)
    await page.evaluate(() => {
      sessionStorage.setItem(
        cartKey,
        JSON.stringify({
          lines: [
            null,
            { product: 'missing', quantity: 1 },
            { product: 'optiplex7060', variant: '8', quantity: 999, accessory: true, unit: 0 },
          ],
        }),
      )
    })
    await page.reload()
    assert.deepEqual(
      await page.evaluate(() => cartItems.map((l) => [l.quantity, l.unit, !!l.accessory])),
      [[8, 50, false]],
    )
    const title = 'Écran <test> & "Clavier"'
    await page.evaluate((name) => {
      products[1][0] = name
      render()
    }, title)
    assert.equal(await page.locator('[href="#produit/product-example"] .title').textContent(), title)
    assert.equal(await page.locator('.title test').count(), 0)
    assert.deepEqual(await page.evaluate(() => violations), [])
    for (const [key, id] of [
      ['index', 'listing'],
      ['admin', 'dashboard'],
    ]) {
      await page.goto(pathToFileURL(path.join(__dirname, '../dist', key + '-portable.html')).href)
      await page.waitForSelector('#' + id)
      await page.evaluate(() => document.fonts.ready)
      assert.deepEqual(await page.evaluate(() => violations), [])
    }
    assert.deepEqual(errors, [])
    console.log('Preview policy, portable CSP, text rendering and basket validation OK')
  } finally {
    await browser?.close()
    server.close()
  }
}
run().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
