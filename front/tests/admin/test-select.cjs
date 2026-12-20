const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  try {
    for (const width of [390, 1440, 320]) {
      const page = await browser.newPage({ viewport: { width, height: 870 } })
      const errors = []
      page.on('pageerror', (e) => errors.push(e.message))
      page.setDefaultTimeout(3500)
      await page.route('https://**/*', (r) => r.abort())
      const goto = async (file, hash = '') => {
        await page.goto(
          pathToFileURL(
            __dirname +
              '/../../dist/' +
              (file.startsWith('admin/') ? 'admin' : 'index') +
              '-portable.html',
          ).href + hash,
        )
        await page.waitForTimeout(280)
      }
      const click = (s) => page.locator(s).first().click()
      const key = (k) => page.keyboard.press(k)
      async function check(name) {
        assert(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          name + ' overflow ' + width,
        )
        const rect = await page.locator('.rt-list').boundingBox()
        assert(
          rect &&
            rect.x >= 0 &&
            rect.y >= 0 &&
            rect.x + rect.width <= width &&
            rect.y + rect.height <= 870,
          name + JSON.stringify(rect),
        )
        if (process.env.CAPTURE) await page.screenshot({ path: '/tmp/rt-' + name + width + '.png' })
      }
      await goto('catalogue/catalogue')
      await click('#sortButton')
      await check('sort')
      await key('ArrowDown')
      await key('Enter')
      assert.equal(await page.inputValue('#sortOrderField'), 'priceUp')
      await goto('admin/products', '#produits/noel')
      await click('#productType + button')
      await check('type')
      await key('Escape')
      await click('#partRows .rt-trigger')
      await check('pack')
      await click('.rt-option:has-text("16 Go")')
      assert.equal(await page.locator('#partRows select').first().inputValue(), 'optiplex7060-16')
      await click('#addPart')
      await click('#partRows .component:last-child .rt-trigger')
      await check('extra')
      await key('Escape')
      await goto('admin/orders', '#nouvelle')
      await click('#salePay + button')
      await check('sale')
      await click('.rt-option:has-text("Bitcoin")')
      assert.equal(await page.inputValue('#salePay'), 'bitcoin')
      await goto('admin/stock', '#stock/optiplex7060')
      await click('#units button')
      await click('#moveType + button')
      await check('move')
      assert.equal(
        await page
          .locator('.rt-option[aria-selected=false]')
          .first()
          .evaluate((b) => getComputedStyle(b).color),
        'rgb(16, 47, 36)',
      )
      await click('.rt-option:has-text("Sortir du stock")')
      await click('#moveReason + button')
      await check('reason')
      await key('Escape')
      assert(await page.isVisible('#movementDialog'))
      assert.deepEqual(errors, [])
      console.log('Selectors passed', width)
      await page.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
