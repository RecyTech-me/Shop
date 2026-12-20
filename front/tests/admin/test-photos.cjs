const { chromium } = require('playwright')
const assert = require('node:assert/strict'),
  fs = require('node:fs')
;(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH, chromiumSandbox: true })
  try {
    const p = await b.newPage({ viewport: { width: 1440, height: 980 } })
    const errors = []
    p.on('pageerror', (e) => {
      console.error(e.message)
      errors.push(e.message)
    })
    p.setDefaultTimeout(3500)
    await p.route('https://**/*', (r) => r.abort())
    await p.addInitScript(() => {
      window.photoBlobs = new Map()
      const make = URL.createObjectURL.bind(URL)
      URL.createObjectURL = (blob) => {
        const url = make(blob)
        window.photoBlobs.set(url, blob)
        return url
      }
    })
    await p.goto(
      require('node:url').pathToFileURL(__dirname + '/../../dist/admin-portable.html').href +
        '#produits/nouveau',
    )
    const input = p.locator('#uploadPhotos'),
      images = p.locator('#itemPhotos img')
    const files = (
      await p.evaluate(() =>
        ['jpeg', 'webp', 'png'].map((ext, i) => {
          const c = document.createElement('canvas')
          c.width = i === 1 ? 400 : 2000
          c.height = 900
          const ctx = c.getContext('2d')
          ctx.fillStyle = 'white'
          ctx.fillRect(0, 0, c.width, c.height)
          ctx.fillStyle = 'green'
          ctx.fillRect(2, 2, c.width - 4, c.height - 4)
          return {
            name: 'photo.' + ext,
            mimeType: 'image/' + ext,
            encoded: c.toDataURL('image/' + ext).split(',')[1],
          }
        }),
      )
    ).map((f) => ({ name: f.name, mimeType: f.mimeType, buffer: Buffer.from(f.encoded, 'base64') }))
    await input.setInputFiles(files.slice(0, 2))
    await p.waitForSelector('#photoPanel[aria-busy=false]')
    assert.equal(await images.count(), 2)
    const data = await p.evaluateHandle(async (encoded) => {
      const dt = new DataTransfer()
      dt.items.add(
        new File([Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0))], 'mouse.png', {
          type: 'image/png',
        }),
      )
      return dt
    }, files[2].buffer.toString('base64'))
    await p.dispatchEvent('#photoDrop', 'drop', { dataTransfer: data })
    await p.waitForSelector('#photoPanel[aria-busy=false]')
    assert.equal(await images.count(), 3)
    const urls = () => images.evaluateAll((items) => items.map((i) => i.src))
    const orig = await urls()
    const rows = p.locator('.photo-row')
    await rows.nth(2).dragTo(rows.first())
    assert.equal((await urls())[0], orig[2])
    await p.click('.photo-preview')
    const download = p.waitForEvent('download')
    await p.click('#downloadOriginal')
    assert.deepEqual(fs.readFileSync(await (await download).path()), files[2].buffer)
    console.log('Original preserved')
    await p.click('#closePhoto')
    for (const size of [1440, 1024, 390, 320]) {
      await p.setViewportSize({ width: size, height: 950 })
      await p.waitForTimeout(220)
      assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), String(size))
    }
    await p.click('[aria-label="Descendre la photo 1"]')
    assert.equal((await urls())[0], orig[0])
    await p.click('[aria-label="Retirer la photo 3"]')
    await p.fill('#productName', 'Test photo')
    await p.fill('#basePrice', '20')
    await p.click('#saveProduct')
    await p.waitForURL('**#produits/custom1')

    assert.deepEqual(await urls(), [orig[0], orig[2]])
    const meta = await p.evaluate(async () => {
      const img = document.querySelector('.photo-preview img')
      await img.decode()
      const blob = window.photoBlobs.get(img.src)
      const bitmap = await createImageBitmap(blob)
      const c = document.createElement('canvas')
      const ctx = c.getContext('2d')
      ctx.drawImage(bitmap, 0, 0)
      return [blob.type, bitmap.width, bitmap.height, Array.from(ctx.getImageData(0, 0, 1, 1).data)]
    })
    console.log(meta)
    assert.equal(meta[0], 'image/webp')
    assert.equal(meta[1], meta[2])
    assert(meta[1] <= 480)
    assert(meta[3].every((c) => c > 247))
    await p.locator('.photo-preview').first().click()
    await p.locator('#largePhoto img').evaluate(async (el) => {
      await el.decode()
      if (el.naturalWidth !== 1600) throw Error('Unexpected preview width')
    })
    await p.click('#closePhoto')
    await input.setInputFiles({
      name: 'corrupted.png',
      mimeType: 'image/png',
      buffer: Buffer.from('invalid'),
    })
    await p.waitForSelector('#photoError:not(:empty)')
    assert.equal(await images.count(), 2)
    await p.click('[aria-label="Retirer la photo 1"]')
    await p.click('#closeProduct')
    await p.click('a[href="#produits/custom1"]')
    await p.waitForSelector('#photoPanel')
    assert.equal(await images.count(), 2)
    await images.first().evaluate((el) => el.decode())
    assert.deepEqual(errors, [])
    console.log('Photo checks passed')
  } finally {
    await b.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
