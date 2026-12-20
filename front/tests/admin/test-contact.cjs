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
      p.on('pageerror', (e) => {
        errors.push(e.message)
        console.log(e.message)
      })
      p.setDefaultTimeout(4000)
      await p.route('https://**/*', (r) => r.abort())
      const choose = async (id, label) => {
        await p.click('#' + id + ' + button')
        await p.getByRole('option', { name: label, exact: true }).click()
      }
      const url = pathToFileURL(__dirname + '/../../dist/admin-portable.html').href
      await p.goto(url + '#parametres/messagerie')
      await p.click('#editModels')
      await choose('mailKind', 'Message au client')
      await p.fill('#mailSubject', 'Question {commande} · {total}')
      await p.click('#mailSave')
      await p.goto(url + '#dossier/RT-1009')
      await p.click('#contactClient')
      assert.equal(await p.inputValue('#composeSubject'), 'Question RT-1009 · 136.00 CHF')
      assert.match(await p.inputValue('#composeBody'), /Léa/)
      const positions = () =>
        p
          .locator('#composeFiles input')
          .evaluateAll((inputs) => inputs.map((el) => el.getBoundingClientRect().top))
      const initial = await positions()
      for (const id of [
        'attachInvoice',
        'attachDelivery',
        'attachInvoice',
        'attachDelivery',
        'attachInvoice',
        'attachDelivery',
      ]) {
        await p.click('#' + id)
        assert.deepEqual(await positions(), initial, 'Attachment checkboxes moved at ' + width + 'px')
      }
      if (process.env.CAPTURE) await p.screenshot({ path: '/tmp/contact' + width + '.png' })
      assert(await p.locator('#contactDialog').evaluate((el) => el.scrollWidth <= el.clientWidth))
      await p.fill('#composeSubject', 'Modifié')
      await choose('composeKind', 'Message vide')
      assert(await p.isDisabled('#composeSend'))
      await choose('composeKind', 'Message au client')
      assert.equal(await p.inputValue('#composeSubject'), 'Modifié')
      await p.click('#composeSend')
      const rows = p.locator('#mailHistory button')
      assert.equal(await rows.count(), 2)
      await rows.first().click()
      assert.equal(await p.inputValue('#composeSubject'), 'Modifié')
      assert(await p.isHidden('#composeSend'))
      await p.click('#sentFiles button:first-child')
      assert.match(await p.innerText('.contact-attachment'), /136.00 CHF/)
      await p.keyboard.press('Escape')
      await p.click('#sentFiles button:last-child')
      assert.doesNotMatch(await p.innerText('.contact-attachment'), /CHF/)
      await p.keyboard.press('Escape')
      await p.click('#composeCancel')
      await p.click('#contactClient')
      assert.equal(await p.inputValue('#composeSubject'), 'Question RT-1009 · 136.00 CHF')
      await p.click('#composeCancel')
      await p.goto(url + '#dossier/RT-1005')
      await p.waitForFunction(() => order.ref === 'RT-1005')
      assert.equal(await rows.count(), 1)
      await p.click('#contactClient')
      assert(await p.isHidden('#composeFiles'))
      await p.goto(url + '#dossier/RT-1007')
      await p.waitForFunction(() => order.ref === 'RT-1007')
      await p.click('#processOrder')
      await p.click('#processOrder')
      await p.click('#notifyCustomer')
      await p.waitForSelector('#composeSubject')
      assert.equal(await rows.count(), 1)
      assert.match(await p.inputValue('#composeSubject'), /expédiée/)
      await p.click('#composeSend')
      assert.equal(await rows.count(), 2)
      assert.match(await rows.first().innerText(), /expédiée/)
      assert.deepEqual(errors, [])
      console.log('Contact OK', width)
      await p.close()
    }
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
