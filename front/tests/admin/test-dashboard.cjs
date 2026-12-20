const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  try {
    for (const width of [1440, 320, 390, 768, 980]) {
      const p = await browser.newPage({ viewport: { width, height: 900 } })
      const errors = []
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.log(e.message)
      })
      p.setDefaultTimeout(4200)
      await p.route('https://**/*', (r) => r.abort())
      await p.goto(pathToFileURL(__dirname + '/../../dist/admin-portable.html').href + '#accueil')
      const home = async () => {
        await p.click('#adminNav a[href="#accueil"]')
        await p.waitForSelector('#dashboard')
      }
      await p.waitForSelector('#dashRecent a')
      await p.waitForTimeout(250)
      if (process.env.CAPTURE) await p.screenshot({ path: '/tmp/dash' + width + '.png', fullPage: true })
      assert(
        await p.evaluate(
          () =>
            document.documentElement.scrollWidth <= innerWidth &&
            $('adminNav').scrollWidth <= $('adminNav').clientWidth,
        ),
      )
      const read = (s) => p.innerText(s)
      const original = await read('#dashRevenue')
      const value = await read('#dashValue')
      assert.equal(await read('#dashCodes'), '2')
      await p.click('#dashStock')
      await p.waitForSelector('#warehouseStats')
      assert((await read('#warehouseStats')).includes(value))
      await home()
      await p.click('#dashAll')
      await p.fill('#findOrder', 'nobody')
      await home()
      for (const key of ['ready', 'active', 'wait', 'support', 'issue']) {
        const link = '#dashWork [data-filter="' + key + '"]'
        const n = Number(await read(link + ' b'))
        await p.click(link)
        await p.waitForSelector('#orders')
        assert.equal(await p.locator('#orderRows a').count(), n)
        assert.equal(await p.getAttribute('#orderFilters [aria-pressed=true]', 'data-group'), key)
        if (key !== 'issue') await home()
      }
      await p.locator('#orderRows a').first().click()
      await p.click('#processOrder')
      await p.click('#processOrder')
      await home()
      assert.equal(await read('#dashWork [data-filter=issue] b'), '0')
      assert.equal(Number.parseFloat(await read('#dashRevenue')), Number.parseFloat(original) - 52)
      await p.locator('#dashRecent a').first().click()
      await p.waitForSelector('#tracking')
      assert.match(await read('#trackTitle'), /RT-1009/)
      assert.deepEqual(errors, [])
      console.log('Dashboard OK', width)
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
