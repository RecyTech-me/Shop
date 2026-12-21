const { test } = require('node:test')
const assert = require('node:assert/strict')
const sharp = require('sharp')
const { database, digest } = require('../db.cjs')
const { prepare, migrate } = require('../photos.cjs')

test('WebP conversion preserves originals, references, transparency and already converted photos', async (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  prepare(db)
  const { id } = db.one('SELECT id FROM products LIMIT 1')
  const pic = sharp({ create: { width: 50, height: 25, channels: 4, background: '#19875480' } })
  const png = await pic.png().toBuffer(),
    webp = await pic.webp().toBuffer()
  for (const [url, buffer, mime] of [
    ['old.png', png, 'image/png'],
    ['current.webp', webp, 'image/webp'],
  ]) {
    db.run('INSERT INTO legacy_media VALUES(?,?,?,?)', url, digest(buffer), mime, buffer)
  }
  for (const [index, url] of ['current.webp', 'old.png', 'old.png'].entries())
    db.run('INSERT INTO product_photos VALUES(?,?,?)', id, index, url)
  assert.equal(await migrate(db), 1)
  assert.equal(await migrate(db), 0)
  const list = db.all(
    'SELECT position,url,mime,content FROM product_photos JOIN legacy_media USING(url) ORDER BY position',
  )
  assert.equal(list.length, 3)
  assert.deepEqual(Buffer.from(list[0].content), webp)
  assert.equal(list[1].url, list[2].url)
  assert.equal(list[1].mime, 'image/webp')
  const meta = await sharp(list[1].content).metadata()
  assert.equal(meta.format, 'webp')
  assert.equal(meta.hasAlpha, true)
  assert.equal(meta.width, 50)
  assert.equal(meta.height, 25)
  assert.deepEqual(
    Buffer.from(db.one("SELECT content FROM legacy_media WHERE url='old.png'").content),
    png,
  )
})
