const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  try {
    for (const width of [390, 1440, 320]) {
      const p = await browser.newPage({ viewport: { width, height: 870 } })
      p.setDefaultTimeout(3800)
      const errors = []
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.log(e.message)
      })
      await p.route('https://**/*', (r) => r.abort())
      const click = (s) => p.locator(s).first().click()
      const read = (s) => p.locator(s).first().innerText()
      async function check(name) {
        await p.waitForTimeout(240)
        if (process.env.CAPTURE)
          await p.screenshot({ path: '/tmp/codes-' + name + width + '.png', fullPage: true })
        assert(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          name + ' overflow',
        )
      }
      const choose = async (id, label) => {
        await click('#' + id + ' + button')
        await p.getByRole('option', { name: label, exact: true }).click()
      }
      await p.goto(pathToFileURL(__dirname + '/../../dist/admin-portable.html').href + '#promos')
      await check('list')
      await click('#createPromo')
      await p.fill('#promoName', 'TEST20')
      await p.fill('#promoValue', '20')
      await choose('promoScope', 'Uniquement ces produits')
      await click('#promoTarget input[value=optiplex7060]')
      await check('editor')
      await p.fill('#promoLimit', '1')
      await click('#savePromo')
      await p.waitForSelector('#promoDialog', { state: 'hidden' })
      const math = await p.evaluate(() => {
        const line = (product, unit) => ({ product, unit, quantity: 1 })
        const pc = line('optiplex7060', 50),
          screen = line('p2417h', 45)
        const c = campaigns[0]
        const values = []
        for (const scope of ['only', 'except', 'categories', 'all']) {
          const test = {
            ...c,
            scope,
            include: scope === 'categories' ? ['3', '2'] : scope === 'only' ? ['optiplex7060'] : [],
            exclude: ['except', 'categories'].includes(scope) ? ['p2417h'] : [],
          }
          values.push([promoEligible(test, itemProduct(pc)), promoEligible(test, itemProduct(screen))])
        }
        values.push(offer('TEST20', [screen]).error, offer('test20', [pc, screen]).cents)
        values.push(offer('ECRAN5', [line('p2417h', 2), pc]).cents)
        values.push(
          campaignState({ ...c, end: '2020-01-01' }),
          campaignState({ ...c, start: '2099-01-01' }),
        )
        return values
      })
      assert.deepEqual(math, [
        [true, false],
        [true, false],
        [true, false],
        [true, true],
        'Ce code ne s’applique à aucun de ces articles.',
        1000,
        200,
        'Expiré',
        'Planifié',
      ])
      await click('.promo-link')
      await choose('promoScope', 'Tous sauf ces produits')
      await click('#promoTarget input[value=p2417h]')
      await p.fill('#promoMinimum', '50')
      await click('#savePromo')
      assert.deepEqual(
        await p.evaluate(() => {
          const pc = { product: 'optiplex7060', unit: 50, quantity: 1 },
            screen = { product: 'p2417h', unit: 45, quantity: 1 }
          return [
            offer('TEST20', [pc, screen]).cents,
            offer('TEST20', [{ ...pc, unit: 49 }, screen]).error,
          ]
        }),
        [1000, 'Minimum de 50.00 CHF sur les articles éligibles.'],
      )
      await click('.promo-actions button:last-child')
      assert.equal(await read('#promoList .stage'), 'Désactivé')
      await click('.promo-actions button:last-child')
      assert.equal(await p.locator('#promotions a[href="#catalogue"], #returnPromos').count(), 0)
      const campaign = await p.evaluate(() => campaigns[0])
      await p.goto(pathToFileURL(__dirname + '/../../dist/index-portable.html').href + '#catalogue')
      await p.evaluate((c) => campaigns.unshift(c), campaign)
      await click('a[href="#produit/optiplex7060"]')
      await click('#addButton')
      await click('#continueShopping')
      await click('a[href="#produit/p2417h"]')
      await click('#addButton')
      await click('#cartToggle')
      await p.fill('#cartCode', 'test20')
      await click('#cartApply')
      assert.equal(await read('#grandTotal'), '106.00 CHF')
      await check('cart')
      await click('#pickup')
      await click('#orderButton')
      await click('#bitcoinPay')
      assert.equal(await read('#coTotal'), '76.50 CHF')
      await click('#cashPay')
      assert.equal(await read('#coTotal'), '76.50 CHF')
      for (const [key, v] of Object.entries({
        firstName: 'Alex',
        lastName: 'Test',
        contactEmail: 'alex@example.org',
      }))
        await p.fill('#' + key, v)
      await click('#reviewButton')
      await click('#simulateButton')
      await click('#followOrder')
      await p.waitForSelector('#tracking:not([hidden])')
      assert.equal(await read('#trackTotal'), '76.50 CHF')
      assert.equal(await read('#trackPromoAmount'), '−10.00 CHF')
      const consumed = await p.evaluate(() => campaigns[0])
      await p.goto(pathToFileURL(__dirname + '/../../dist/admin-portable.html').href + '#promos')
      await p.evaluate((c) => {
        campaigns.unshift(c)
        showCampaigns()
      }, consumed)
      await p.waitForSelector('#promotions:not([hidden])')
      assert.equal(await read('.promo-uses'), '1 / 1')
      assert.equal(await read('#promoList .stage'), 'Épuisé')
      await click('#adminNav a[href="#commandes"]')
      await click('#newSale')
      await p.fill('#saleSearch', 'OptiPlex')
      await click('.sale-hit')
      await click('#saleToggle')
      await p.fill('#saleCode', 'TEST20')
      await click('#saleApply')
      assert.match(await read('#saleMessage'), /épuisé/)
      await p.fill('#saleCode', 'RECY10')
      await click('#saleApply')
      assert.equal(await read('#saleTotal'), '40.50 CHF')
      await click('#saleSave')
      await click('#applyAction')
      await p.waitForSelector('#tracking:not([hidden])')
      assert.equal(await read('#trackTotal'), '40.50 CHF')
      assert.deepEqual(errors, [])
      console.log('Promo passed', width)
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
