const { chromium } = require('playwright')
const assert = require('node:assert/strict'),
  fs = require('node:fs')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  try {
    const p = await browser.newPage({ viewport: { width: 1440, height: 940 } })
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    p.setDefaultTimeout(4000)
    await p.route('https://**/*', (r) => r.abort())
    await p.goto(
      require('node:url').pathToFileURL(__dirname + '/../../dist/admin-portable.html').href + '#stock',
    )
    const click = (s) => p.locator(s).first().click()
    const read = (s) => p.locator(s).first().innerText()
    const download = async (s) => {
      const event = p.waitForEvent('download')
      await click(s)
      return fs.readFileSync(await (await event).path(), 'utf8')
    }
    for (const width of [1440, 390, 320]) {
      await p.setViewportSize({ width, height: 940 })
      await p.waitForTimeout(220)
      assert(
        await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        'overflow at ' + width,
      )
      if (process.env.CAPTURE) await p.screenshot({ path: '/tmp/inventory-' + width + '.png' })
      for (const [trigger, panel] of [
        ['stockActions', 'stockActionMenu'],
        ['warehouseCategory', 'categoryChoices'],
      ]) {
        await click('#' + trigger)
        const rect = await p.locator('#' + panel).boundingBox()
        assert(rect.x >= 0 && rect.x + rect.width <= width)
        if (process.env.CAPTURE) await p.screenshot({ path: '/tmp/' + trigger + width + '.png' })
        await p.keyboard.press('Escape')
        assert(await p.isHidden('#' + panel))
        assert.equal(await p.evaluate(() => document.activeElement.id), trigger)
      }
    }
    await p.setViewportSize({ width: 390, height: 860 })
    await click('#warehouseCategory')
    await p.keyboard.press('ArrowDown')
    await p.keyboard.press('ArrowDown')
    await p.keyboard.press('Enter')
    assert.equal(await read('#categoryLabel'), 'Ordinateurs fixes')
    assert.equal(await p.locator('#stockList a').count(), 2)
    await click('#stockActions')
    const csv = await download('#exportFiltered')
    assert.match(csv, /OptiPlex/)
    assert.doesNotMatch(csv, /P2417H/)
    assert(await p.isHidden('#stockActionMenu'))
    await click('a[href="#stock/optiplex7060"]')
    await click('[data-status=free]')
    await click('#units button')
    await p.fill('#moveSerial', 'TEST-001')
    await click('#saveMove')
    await click('[data-status=free]')
    const all = p.locator('#selectVisible')
    const box = p.locator('#units input').first()
    for (const colorScheme of ['dark', 'light']) {
      await p.emulateMedia({ colorScheme })
      assert.equal(await box.evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(255, 255, 255)')
      await box.focus()
      await p.keyboard.press('Space')
      assert(await all.evaluate((e) => e.indeterminate))
      assert.equal(await all.evaluate((e) => getComputedStyle(e, '::after').height), '2px')
      await all.click()
      assert.equal(await p.locator('#units input:not(:checked)').count(), 0)
      assert.equal(await box.evaluate((e) => getComputedStyle(e, '::after').borderBottomWidth), '2px')
      await all.click()
      assert.equal(await p.locator('#units input:checked').count(), 0)
    }
    await click('#units input')
    await p.locator('#units input').nth(1).check()
    await click('#bulkChange')
    await p.selectOption('#moveType', 'hold')
    await click('#saveMove')
    assert(await p.isVisible('#movementDialog'))
    await p.selectOption('#moveReason', 'Incomplet')
    await click('#saveMove')
    await click('[data-status=hold]')
    assert.equal(await p.locator('#units .unit').count(), 3)
    await click('#units button')
    await p.selectOption('#moveType', 'transfer')
    await p.selectOption('#moveTarget', 'optiplex7060-16')
    await click('#saveMove')
    await click('[data-variant="16"]')
    await click('[data-status=hold]')
    await click('#units button')
    await p.selectOption('#moveType', 'exit')
    await p.selectOption('#moveReason', 'Don')
    await click('#saveMove')
    await click('#stockDetail .back-link')
    await click('#stockActions')
    await click('#historyBtn')
    await p.fill('#historyQuery', 'Test-001')
    assert.match(await read('#historyRows'), /corrigé/)
    await p.fill('#historyQuery', 'Don')
    assert.match(await read('#historyRows'), /Sortie/)
    await click('#closeWarehouse')
    await click('#stockActions')
    const full = await download('#exportStock')
    assert.match(full, /TEST-001/)
    assert.match(full, /P2417H/)
    await click('#warehouseCategory')
    await click('#categoryChoices button')
    assert(await p.isHidden('#exportFiltered'))
    await click('a[href="#stock/epson585w"]')
    await p.waitForSelector('#units [data-deadline]')
    assert.match(await read('#units'), /Libération/)
    await p.evaluate(() => {
      records.find((o) => o.payment === 'failed').expires = Date.now() - 1000
      expireReservations()
    })
    assert.equal(await p.locator('#units a').count(), 0)
    assert.deepEqual(errors, [])
    console.log('Inventory browser checks passed')
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
