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
      p.setDefaultTimeout(3500)
      await p.route('https://**/*', (r) => r.abort())
      const choose = async (id, label) => {
        await p.click('#' + id + ' + button')
        await p.getByRole('option', { name: label, exact: true }).click()
      }
      await p.goto(
        pathToFileURL(__dirname + '/../../dist/admin-portable.html').href + '#parametres/messagerie',
      )
      await p.click('#editModels')
      await p.waitForSelector('#mailSubject')
      await p.waitForTimeout(250)
      if (process.env.CAPTURE) await p.screenshot({ path: '/tmp/mail' + width + '.png', fullPage: true })
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      assert.match(await p.innerText('#mailSummary'), /136.00 CHF/)
      await choose('mailPayment', 'Bitcoin')
      assert.match(await p.innerText('#mailSummary'), /124.50 CHF/)
      await choose('mailPayment', 'Espèces au retrait')
      assert.match(await p.innerText('#mailSummary'), /31.50 CHF/)
      await choose('mailPayment', 'Virement bancaire')
      assert.match(await p.innerText('#mailSummary'), /Virement en attente/)
      await p.fill('#mailSubject', 'Test ')
      await choose('mailToken', 'Prénom')
      assert.equal(await p.innerText('#mailPreviewSubject'), 'Test Thomas')
      await p.fill('#mailBody', '{inconnu}')
      assert(await p.isDisabled('#mailSave'))
      await p.fill('#mailBody', '<b>Bonjour</b> {commande}')
      assert.equal(await p.innerText('#mailText'), '<b>Bonjour</b> RT-1006')
      await p.click('#mailSave')
      await choose('mailKind', 'Réponse SAV')
      assert.match(await p.innerText('#mailContext'), /manuelle/)
      await choose('mailKind', 'Confirmation de commande')
      await p.click('#mailRestore')
      await p.click('#mailCancel')
      assert.equal(await p.inputValue('#mailSubject'), 'Test {prenom}')
      await p.click('#closeTemplates')
      await p.click('#adminNav a[href="#commandes"]')
      await p.waitForSelector('#orders')
      await p.evaluate(() => (location.hash = 'parametres/messagerie'))
      await p.click('#editModels')
      await p.waitForSelector('#mailSubject')
      assert.equal(await p.inputValue('#mailSubject'), 'Test {prenom}')
      assert.deepEqual(errors, [])
      console.log('Mail OK', width)
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
