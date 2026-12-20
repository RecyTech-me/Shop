const assert = require('node:assert/strict')
const { chromium } = require('playwright')
const { pathToFileURL } = require('node:url')
;(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM_PATH,
    chromiumSandbox: true,
  })
  try {
    for (const width of [1440, 320, 390, 768]) {
      const p = await browser.newPage({ viewport: { width, height: 900 } })
      const errors = []
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.log(e.message)
      })
      p.setDefaultTimeout(3800)
      await p.route('https://**/*', (r) => r.abort())
      const url = pathToFileURL(__dirname + '/../../dist/admin-portable.html').href
      const check = async (key) => {
        await p.waitForTimeout(140)
        assert(
          await p.evaluate(
            () =>
              document.documentElement.scrollWidth <= innerWidth &&
              $('adminNav').clientWidth >= $('adminNav').scrollWidth,
          ),
          key + ' overflow',
        )
        if (process.env.CAPTURE)
          await p.screenshot({ path: '/tmp/pref-' + key + width + '.png', fullPage: true })
      }
      const go = async (key, name) => {
        if (width > 780) await p.click('#settingLinks a[href="#parametres/' + key + '"]')
        else {
          await p.click('#settingPicker + button')
          await p.getByRole('option', { name, exact: true }).click()
        }
        await p.waitForFunction((k) => settingSection === k, key)
        await check(key)
      }
      const save = async () => {
        await p.click('#settingSave')
        assert.match(await p.innerText('#settingStatus'), /enregistrées/)
      }
      await p.goto(url + '#parametres')
      await p.waitForSelector('#pref-name')
      await check('association')
      await p.fill('#pref-billing', 'Rue démo 1, 2000 Neuchâtel')
      await p.uncheck('#pref-sameAddress')
      await p.fill('#pref-sender', 'Rue test 2, 1000 Lausanne')
      await save()
      await go('livraison', 'Livraison')
      await p.fill('#pref-limit', '8')
      await p.click('#settingSave')
      assert.match(await p.innerText('#settingStatus'), /dépasser/)
      await p.click('#settingCancel')
      await p.fill('#pref-lightFee', '13.50')
      await save()
      assert.equal(await p.evaluate(() => quoteDelivery([{ weights: [9000], quantity: 1 }]).fee), 13.5)
      await go('reservations', 'Réservations')
      await p.fill('#pref-transferDays', '3')
      await save()
      assert.equal(await p.evaluate(() => reservationExpiry('transfer', 0)), 3 * 86400000)
      await go('messagerie', 'Messagerie')
      await p.fill('#pref-fromName', 'Exemple')
      await save()
      await go('equipe', 'Équipe et accès')
      await p.click('#settingContent .pref-link')
      await p.fill('#prefTeam input:not([readonly])[type=email]', 'demo@example.org')
      await p.click('#settingSave')
      assert.match(await p.innerText('#settingStatus'), /droit/)
      await p.locator('#prefTeam input[type=checkbox]').first().check()
      await save()
      await go('paiements', 'Paiements')
      await p.fill('#pref-cashRate', '15')
      await p.fill('#pref-bitcoinRate', '150')
      await p.uncheck('#pref-bitcoin')
      await save()
      assert.equal(await p.evaluate(() => shopPreferences.bitcoinRate), 10)
      await p.goto(url + '#dossier/RT-1009')
      await p.click('#addressDoc')
      assert.match(await p.innerText('#addressPaper'), /Lausanne/)
      await p.click('#closeDoc')
      await p.goto(url + '#nouvelle')
      await p.fill('#saleSearch', 'OptiPlex')
      await p.locator('.sale-hit').first().click()
      assert.equal(await p.locator('#salePay option[value=bitcoin]').count(), 0)
      assert.equal(await p.innerText('#saleTotal'), '42.50 CHF')
      await p.click('#saleSave')
      await p.click('#applyAction')
      await p.waitForSelector('#tracking:not([hidden])')
      await p.click('#settingsLink')
      await go('paiements', 'Paiements')
      await p.fill('#pref-cashRate', '25')
      await save()
      await p.goto(url + '#dossier/RT-1010')
      await p.click('#invoiceDoc')
      assert.match(await p.innerText('#paper'), /Remise de 15 %/)
      assert.match(await p.innerText('#paper'), /42.50 CHF/)
      assert.deepEqual(errors, [])
      console.log('Settings OK', width)
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
