const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const path = require('node:path'),
  fs = require('node:fs')
const { pathToFileURL } = require('node:url')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  const server = require('../serve.cjs')(0)
  await require('node:events').once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  try {
    const widths = [1440, 320, 390, 768, 1024]
    async function checkWidth(width) {
      const portable = width === 390
      const errors = []
      const p = await browser.newPage({ viewport: { width, height: 880 }, reducedMotion: 'reduce' })
      p.setDefaultTimeout(3600)
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.error(e.stack?.slice(0, 240))
      })
      await p.route('https://**/*', (r) => r.abort())
      const url = (key) =>
        [768, 1440].includes(width)
          ? origin + '/' + key + '.html'
          : pathToFileURL(
              path.join(__dirname, '../dist/', key + (portable ? '-portable' : '') + '.html'),
            ).href
      const click = (s) => p.locator(s).first().click()
      const text = (s) => p.locator(s).first().innerText()
      const view = async (id) => {
        await p.waitForSelector('#' + id + ':not([hidden])')
        await p.evaluate(() => document.fonts.ready)
        await p.waitForTimeout(65)
        const info = await p.evaluate(() => {
          const shown = (el) => el.getClientRects().length && !el.closest('[hidden]')
          const visible = (selector) => Array.from(document.querySelectorAll(selector)).filter(shown)
          const unlabeled = visible('button,input,select,textarea,a[href]')
            .filter(
              (el) =>
                !el.textContent.trim() &&
                !el.getAttribute('aria-label') &&
                !el.getAttribute('aria-labelledby') &&
                !el.labels?.length &&
                !el.getAttribute('title') &&
                !el.closest('[aria-hidden=true]'),
            )
            .map((el) => el.outerHTML.slice(0, 75))
          return {
            main: visible('main').length,
            over: Math.max(
              0,
              document.documentElement.scrollWidth - document.documentElement.clientWidth,
            ),
            unlabeled,
          }
        })
        if (info.main !== 1 || info.over || info.unlabeled.length) console.log(width, id, info)
        if (process.env.CAPTURE && [1440, 320, 390].includes(width))
          await p.screenshot({ path: '/tmp/rt-front-' + id + width + '.png', fullPage: true })
        assert.deepEqual(info.unlabeled, [])
        assert.equal(info.main, 1)
        assert.equal(info.over, 0, id)
      }
      await p.goto(url('index'))
      await view('listing')
      await p.fill('#searchInput', 'ecran')
      assert((await p.locator('.product').count()) >= 2)
      await p.fill('#searchInput', 'aucun résultat')
      await click('[data-clear]')
      await click('#filterButton')
      await p.fill('#minPrice', '100')
      await p.fill('#maxPrice', '10')
      assert.match(await text('#priceError'), /dépasse/)
      await click('#reset')
      await p.fill('#minPrice', '60')
      await click('[href="#produit/optiplex7060"]')
      await p.waitForSelector('#unitPrice')
      assert.equal(await text('#unitPrice'), '65.00 CHF')
      await click('#productPage .back-link')
      await click('#reset')
      await click('#filterButton')
      await click('[href="#produit/noel"]')
      await view('productPage')
      await click('#packContents a')
      await p.waitForSelector('#configuration:not([hidden])')
      await click('#detailVisual')
      await p.keyboard.press('Escape')
      await click('#addButton')
      await view('cartPage')
      await click('#cartToggle')
      await p.fill('#cartCode', 'RECY10')
      await click('#cartApply')
      await click('#pickup')
      await p.reload()
      await view('cartPage')
      assert.equal(await text('#grandTotal'), '45.00 CHF')
      await click('#orderButton')
      await view('checkout')
      for (const [id, value] of Object.entries({
        firstName: 'Alex',
        lastName: 'Test',
        contactEmail: 'alex@example.org',
        phone: '0123456789',
        customerNote: 'Merci de me contacter.',
      }))
        await p.fill('#' + id, value)
      await click('#differentBilling')
      for (const [id, value] of Object.entries({
        billName: 'Démo',
        billStreet: 'Test 3',
        billTown: 'Test',
        billPostal: '2000',
      }))
        await p.fill('#' + id, value)
      await click('#cashPay')
      await click('#reviewButton')
      await p.waitForSelector('#reviewPanel:not([hidden])')
      assert.equal(await text('#coTotal'), '40.50 CHF')
      await click('#termsNotice a')
      await view('information')
      await p.goBack()
      await click('#simulateButton')
      await p.waitForSelector('#checkoutDone:not([hidden])')
      await click('#followOrder')
      await view('tracking')
      assert.match(await text('#orderContact'), /Merci de me contacter/)
      assert.match(await text('#orderBilling'), /Démo/)
      await click('#editContact')
      await p.fill('#track-phone', '0000')
      await click('#saveAction')
      assert.match(await text('#orderContact'), /0000/)
      await click('#cancelOrder')
      await click('#saveAction')
      assert.match(await text('#orderState'), /annulée/)
      await click('footer a[href="#suivi"]')
      await view('lookup')
      await click('#recentOrders a')
      await view('tracking')
      await p.goto(url('index') + '#suivi/9999')
      await view('lookup')
      await p.goto(url('index') + '#politique-confidentialite')
      await view('information')
      await p.goto(url('index') + '#remboursements-retours')
      await view('information')
      await p.goto(url('index') + '#produit/inconnu')
      await view('information')
      await p.goto(url('admin'))
      await view('dashboard')
      await click('a[href="#statistiques"]')
      await view('analytics')
      const file = p.waitForEvent('download')
      await click('#statsExport')
      const csv = fs.readFileSync(await (await file).path(), 'utf8')
      assert(csv.includes('RT-1009') && !csv.includes('@'))
      await p.selectOption('#statsMethod', 'transfer', { force: true })
      assert.match(await text('#statsCount'), /^1 commande /)
      for (const [hash, id] of Object.entries({
        commandes: 'orders',
        'dossier/RT-1009': 'tracking',
        nouvelle: 'sale',
        produits: 'productAdmin',
        'produits/nouveau': 'productEditor',
        stock: 'stockPage',
        promos: 'promotions',
        'parametres/messagerie': 'settings',
        parametres: 'settings',
      })) {
        await p.goto(url('admin') + '#' + hash)
        await view(id)
        if (id === 'tracking') {
          await click('#editDispatch')
          await p.fill('#staffNote', 'Privé')
          await p.fill('#parcelRef', 'CODE123')
          await p.fill('#actualReceived', '130')
          await click('#dispatchForm .basket-save')
          assert.match(await text('#dispatchInfo'), /CODE123/)
          await click('#invoiceDoc')
          assert.doesNotMatch(await text('#paper'), /Privé/)
          await click('#closeDoc')
        }
      }
      await click('a[href="#compte"]')
      await view('access')
      await click('#accessNext')
      await p.waitForSelector('#accessTitle:text("Connexion")')
      assert(await p.isDisabled('#accessSubmit'))
      await click('#accessNext')
      await view('dashboard')
      await click('#adminNav a[href="#produits"]')
      await click('#manageCategories')
      await p.fill('#tagName', 'École')
      await click('#tagsForm .basket-save')
      await click('#closeTags')
      await click('.product-link')
      await p.locator('#extraCategories input').first().check()
      await click('#saveProduct')
      await click('#productEditor .back-link')
      await p.fill('#findProduct', 'École')
      assert.equal(await p.locator('.product-link').count(), 1)
      assert.deepEqual(errors, [])
      console.log('OK', width)
      await p.close()
    }
    // Each newPage has an isolated browser context and its own screenshot names.
    async function worker() {
      while (widths.length) await checkWidth(widths.shift())
    }
    await Promise.all([worker(), worker()])
  } finally {
    server.close()
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
