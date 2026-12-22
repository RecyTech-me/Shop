const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  try {
    const p = await browser.newPage({ viewport: { width: 390, height: 860 } })
    p.setDefaultTimeout(3500)
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.route('https://**/*', (r) => r.abort())
    const url = (name) => pathToFileURL(path.join(__dirname, '../dist/', name + '.html')).href
    await p.goto(url('index'))
    await p.keyboard.press('Tab')
    assert.equal(await p.evaluate(() => document.activeElement.className), 'jump')
    await p.keyboard.press('Enter')
    assert.equal(await p.evaluate(() => document.activeElement.id), 'listing')
    await p.click('[href="#produit/noel"]')
    await p.click('#thumbnails button:nth-child(2)')
    await p.click('#detailVisual')
    await p.keyboard.press('ArrowRight')
    assert.match(await p.getAttribute('#detailVisual', 'aria-label'), /P2417H/)
    await p.keyboard.press('Escape')
    await p.goBack()
    await p.click('[href="#produit/p2417h"]')
    await p.click('#videoCable')
    await p.click('#increaseQty')
    await p.click('#addButton')
    await p.waitForSelector('#cartLayout')
    assert.equal(await p.innerText('#cartTotal'), '95.00 CHF')
    await p.click('#orderButton')
    for (const [id, value] of Object.entries({
      firstName: 'Li',
      lastName: 'Test',
      contactEmail: 'test@example.org',
      street: 'Test 1',
      postal: '1234',
      town: 'Test',
    }))
      await p.fill('#' + id, value)
    await p.click('#reviewButton')
    await p.context().setOffline(true)
    await p.click('#simulateButton')
    await p.waitForSelector('#submitState:text("Connexion perdue")')
    assert.equal(await p.evaluate(() => sessionOrders.size), 0)
    await p.context().setOffline(false)
    await p.click('#simulateButton')
    await p.click('#followOrder')
    await p.waitForSelector('#tracking')
    assert(!(await p.evaluate(() => JSON.stringify(sessionStorage).includes('test@example.org'))))
    // Inject server outcomes without adding switches to the public interface.
    await p.evaluate(() => {
      order.payment = 'failed'
      renderOrder()
    })
    await p.click('#resolvePayment')
    const retryOptions = p.locator('#actionFields .co-methods label:visible')
    assert((await retryOptions.count()) > 0)
    assert(
      await retryOptions.evaluateAll((labels) =>
        labels.every((label) => getComputedStyle(label).display === 'flex'),
      ),
    )
    await p.click('input[name=retry][value=transfer]')
    await p.click('#saveAction')
    await p.waitForSelector('#transferInfo')
    assert.equal(await p.evaluate(() => sessionOrders.size), 1)
    await p.evaluate(() => {
      order.payment = 'paid'
      order.stage = 3
      renderOrder()
    })
    await p.click('#askWarranty')
    await p.fill('#supportReason', 'Défaut de dalle')
    await p.click('#saveAction')
    assert.match(await p.innerText('#requestHistory'), /Garantie/)
    const old = p.url()
    const ref = await p.evaluate(() => order.ref)
    await p.goto(url('index') + '#suivi/invalide')
    await p.waitForSelector('#lookupHeading:text("expiré")')
    await p.fill('#lookupRef', ref)
    await p.fill('#lookupEmail', 'test@example.org')
    await p.click('#findMyOrder')
    await p.waitForSelector('#lookupResult:text("renouvelé")')
    await p.click('#recentOrders a')
    await p.waitForSelector('#tracking')
    assert.notEqual(p.url(), old)
    await p.goto(url('admin') + '#dossier/RT-1007')
    assert.equal(await p.locator('#adminNav a[href="#emails"]').count(), 0)
    await p.click('#editDispatch')
    await p.fill('#parcelRef', 'ABC')
    await p.click('#addParcel')
    const ref2 = p.locator('#parcelRows input').last()
    await ref2.fill('abc')
    await p.click('#dispatchForm .basket-save')
    assert.match(await p.innerText('#parcelError'), /différent/)
    await ref2.fill('DEF')
    await p.click('#dispatchForm .basket-save')
    assert.match(await p.innerText('#dispatchInfo'), /Colis 2 · DEF/)
    await p.click('#parcelLabels button:last-child')
    assert.match(await p.innerText('#addressRef'), /2\/2/)
    await p.keyboard.press('Escape')
    await p.click('#processOrder')
    await p.click('#processOrder')
    await p.click('#notifyCustomer')
    assert.match(await p.innerText('#composeDetails'), /Colis 2 · DEF/)
    await p.context().setOffline(true)
    await p.click('#composeSend')
    await p.waitForSelector('#mailHistory .failed')
    await p.context().setOffline(false)
    await p.click('#mailHistory button:first-child')
    await p.click('#resend')
    await p.click('#composeSend')
    await p.waitForSelector('#mailHistory button:first-child:has-text("Renvoi simulé")')
    await p.goto(url('admin') + '#nouvelle')
    await p.fill('#saleSearch', 'OptiPlex')
    await p.locator('.sale-hit').first().click()
    await p.click('#manualToggle')
    await p.fill('#manualAmount', '51')
    assert(await p.isDisabled('#saleSave'))
    await p.fill('#manualAmount', '10')
    assert.equal(await p.innerText('#saleTotal'), '36.00 CHF')
    await p.click('#saleSave')
    await p.click('#applyAction')
    await p.click('#invoiceDoc')
    assert.match(await p.innerText('#paper'), /Remise manuelle/)
    assert.match(await p.innerText('#paper'), /36.00 CHF/)
    assert.deepEqual(errors, [])
    console.log('Keyboard, delivery, cable, retry, warranty and manual discount OK')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
