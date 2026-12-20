const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  try {
    for (const width of [1440, 320, 390]) {
      const p = await browser.newPage({ viewport: { width, height: 880 } })
      const errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      p.setDefaultTimeout(4000)
      await p.route('https://**/*', (r) => r.abort())
      const url = pathToFileURL(__dirname + '/../../dist/admin-portable.html').href + '#dossier/RT-'
      await p.goto(url + 1009)
      await p.waitForSelector('#invoiceDoc')
      await p.evaluate(() =>
        Object.assign(order, { billStreet: 'Rue du Test 1', billPostal: '1000', billTown: 'Lausanne' }),
      )
      await p.click('#invoiceDoc')
      const paper = p.locator('#paper')
      const verify = async () => {
        assert(await p.locator('#docDialog').evaluate((d) => d.scrollWidth <= d.clientWidth))
        assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      }
      await verify()
      if (process.env.CAPTURE) await p.screenshot({ path: '/tmp/invoice' + width + '.png' })
      assert.match(await paper.innerText(), /Lausanne/)
      assert.match(await paper.innerText(), /136.00 CHF/)
      assert.match(await paper.innerText(), /Câble vidéo/)
      if (width === 1440) await p.pdf({ format: 'A4', path: '/tmp/rt-invoice.pdf' })
      await p.click('#closeDoc')
      await p.click('#deliveryDoc')
      await verify()
      assert.match(await paper.innerText(), /Neuchâtel/)
      assert.doesNotMatch(await paper.innerText(), /CHF|Lausanne|Carte bancaire/)
      await p.keyboard.press('Escape')
      await p.click('#addressDoc')
      await verify()
      const label = await p.locator('#addressPaper').innerText()
      assert.match(label, /Léa Morel/)
      assert.match(label, /2000 Neuchâtel/)
      assert.match(label, /RT-1009/)
      assert.doesNotMatch(label, /CHF|Lausanne|@/)
      if (width === 1440) await p.pdf({ preferCSSPageSize: true, path: '/tmp/rt-address.pdf' })
      if (process.env.CAPTURE) await p.screenshot({ path: '/tmp/label' + width + '.png' })
      await p.click('#closeDoc')
      await p.goto(url + 1008)
      await p.waitForFunction(() => order.ref === 'RT-1008')
      assert(await p.locator('#addressDoc').isHidden())
      await p.click('#invoiceDoc')
      assert.match(await paper.innerText(), /Remise de 10 %/)
      assert.match(await paper.innerText(), /31.50 CHF/)
      assert.doesNotMatch(await paper.innerText(), /Neuchâtel/)
      await p.click('#closeDoc')
      await p.evaluate(() => {
        order.promo = { code: 'TEST5', cents: 500 }
        renderOrder()
        drawOperations()
      })
      await p.click('#invoiceDoc')
      assert.match(await paper.innerText(), /Code TEST5/)
      assert.match(await paper.innerText(), /27.00 CHF/)
      if (width === 1440) {
        await p.click('#closeDoc')
        await p.evaluate(() => {
          order.lines = Array.from({ length: 75 }, (_, i) => ({
            ...order.lines[0],
            name: 'Article ' + (i + 1),
          }))
        })
        await p.click('#invoiceDoc')
        await p.pdf({ format: 'A4', path: '/tmp/rt-multi.pdf' })
      }
      await p.goto(url + 1005)
      await p.waitForFunction(() => order.ref === 'RT-1005')
      assert(await p.locator('#orderDocs').isHidden())
      assert(await p.locator('#docDialog').isHidden())
      assert.deepEqual(errors, [])
      console.log('Documents OK', width)
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
