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
      const p = await browser.newPage({ viewport: { width, height: 860 } })
      const errors = []
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.error(e.message)
      })
      p.setDefaultTimeout(3000)
      await p.route('https://**/*', (r) => r.abort())
      const click = (s) => p.locator(s).first().click()
      const read = (s) => p.locator(s).first().innerText()
      const view = async (n) => {
        await p.waitForTimeout(210)
        if (process.env.CAPTURE)
          await p.screenshot({ path: '/tmp/sale-' + width + '-' + n + '.png', fullPage: true })
        assert(
          await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          'overflow ' + width + ' ' + n,
        )
      }
      const scan = async (tag) => {
        await p.fill('#saleSearch', tag)
        await p.press('#saleSearch', 'Enter')
      }
      const create = async () => {
        await click('#saleSave')
        await click('#applyAction')
        await p.waitForSelector('#tracking:not([hidden])')
      }
      await p.goto(pathToFileURL(__dirname + '/../../dist/admin-portable.html').href + '#commandes')
      await view('list')
      await click('#newSale')
      await p.waitForSelector('#sale:not([hidden])')
      await view('empty')
      const [a, b] = await p.evaluate(() =>
        inventory
          .find((g) => g.key === 'optiplex7060-8')
          .units.filter((u) => unitState(u) === 'free' && u.serial)
          .map((u) => u.serial),
      )
      await scan(a)
      await scan(a)
      assert.match(await read('#saleStatus'), /déjà/)
      await p.selectOption('#saleRows select', { index: 2 })
      await p.fill('.sale-price input', '40')
      assert.equal(await read('#saleTotal'), '36.00 CHF')
      await view('now')
      await click('#saleSave')
      await click('#abortAction')
      assert.equal(await p.evaluate(() => records.length), 9)
      await click('#saleCancel')
      await click('#applyAction')
      await click('#newSale')
      await p.waitForSelector('#sale:not([hidden])')
      assert.equal(await p.locator('.sale-line').count(), 0)
      await scan(b)
      await create()
      assert.equal(await read('#trackTotal'), '45.00 CHF')
      assert.equal(await p.evaluate(() => order.assigned[0].unit.serial), b)
      assert.equal(await p.evaluate(() => unitState(order.assigned[0].unit)), 'gone')
      await view('done')
      await click('#tracking .back-link')
      await click('#newSale')
      await p.waitForSelector('#sale:not([hidden])')
      await click('[data-mode=ship]')
      await scan(b)
      assert.match(await read('#saleStatus'), /indisponible/)
      await scan(a)
      await p.fill('#saleSearch', 'P2417H')
      await click('.sale-hit')
      await click('#saleRows .co-check')
      for (const [k, v] of Object.entries({
        First: 'Alex',
        Last: 'Test',
        Email: 'test@example.org',
        Street: 'Rue A 1',
        Postal: '2000',
        Town: 'Neuchâtel',
      }))
        await p.fill('#sale' + k, v)
      await view('ship')
      assert.equal(await read('#saleTotal'), '121.00 CHF')
      await create()
      assert.equal(await read('#trackTotal'), '121.00 CHF')
      assert.deepEqual(await p.evaluate(() => order.assigned.map((x) => unitState(x.unit))), [
        'reserved',
        'reserved',
      ])
      assert.equal(await p.evaluate(() => order.payment), 'due')
      await click('#processOrder')
      await click('#processOrder')
      assert.equal(await p.evaluate(() => order.payment), 'paid')
      await click('#tracking .back-link')
      await click('#newSale')
      await p.waitForSelector('#sale:not([hidden])')
      await p.fill('#saleSearch', 'Noël')
      await click('.sale-hit')
      await p.fill('.sale-qty input', '2')
      assert(await p.isDisabled('#saleSave'))
      await p.fill('.sale-qty input', '1')
      await p.fill('#saleSearch', 'p2417h')
      assert(await p.isDisabled('.sale-hit'))
      await create()
      assert.equal(await p.evaluate(() => order.assigned.length), 4)
      await click('#tracking .back-link')
      await click('#newSale')
      await click('[data-mode=later]')
      await p.fill('#saleSearch', 'OptiPlex')
      await click('.sale-hit')
      await click('#saleSave')
      assert(await p.isHidden('#variantDialog'))
      for (const [k, v] of Object.entries({ First: 'Alex', Last: 'Test', Email: 'test@example.org' }))
        await p.fill('#sale' + k, v)
      await create()
      assert.equal(await p.evaluate(() => order.payment), 'due')
      assert.equal(await p.evaluate(() => unitState(order.assigned[0].unit)), 'reserved')
      for (let i = 0; i < 4; i++) {
        await click('#processOrder')
        await click('#processOrder')
      }
      assert.equal(await p.evaluate(() => order.payment), 'paid')
      assert.equal(await p.evaluate(() => unitState(order.assigned[0].unit)), 'gone')
      assert.deepEqual(errors, [])
      console.log('Sale passed', width)
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
