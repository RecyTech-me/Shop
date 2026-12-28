const sharp = require('sharp')
const { check, digest } = require('./db.cjs')

function prepare(db) {
  db.run(
    'CREATE TABLE IF NOT EXISTS legacy_media(url TEXT PRIMARY KEY, sha256 TEXT, mime TEXT, content BLOB) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS product_photos(product INTEGER REFERENCES products, position INTEGER, url TEXT REFERENCES legacy_media, PRIMARY KEY(product,position)) STRICT',
  )
}

async function encode(source) {
  try {
    const image = sharp(source, { limitInputPixels: 40000000, failOn: 'warning' })
    const meta = await image.metadata()
    if (['png', 'jpeg', 'webp'].includes(meta.format) && (meta.pages || 1) === 1) {
      return await image.autoOrient().webp({ quality: 90, alphaQuality: 100, effort: 5 }).toBuffer()
    }
  } catch {
    // Normalize decoder errors without exposing filenames or library details.
  }
  check(false, 'Photo invalide. Utilisez un JPEG, PNG ou WebP fixe de 40 mégapixels maximum.')
}

function save(db, content) {
  const sha = digest(content)
  const url = '/media/' + sha + '.webp'
  db.run(
    "INSERT INTO legacy_media VALUES(?,?,'image/webp',?) ON CONFLICT(url) DO NOTHING",
    url,
    sha,
    content,
  )
  return url
}

// Preserve the source rows and public /api/photos/:id/:position links. Encode outside transactions.
async function migrate(db, stopped = () => false) {
  const rows = db.all(`SELECT DISTINCT m.url,m.sha256 FROM legacy_media m
    JOIN product_photos f ON f.url=m.url WHERE m.mime <> 'image/webp' AND m.content IS NOT NULL`)
  let converted = 0
  for (const row of rows) {
    if (stopped()) break
    const source = db.one(
      'SELECT content FROM legacy_media WHERE url=? AND sha256=?',
      row.url,
      row.sha256,
    )
    if (!source) continue
    let content
    try {
      content = await encode(source.content)
    } catch {
      console.warn('Photo conservée au format original', row.sha256)
      continue
    }
    if (stopped()) break
    db.transaction(() => {
      const url = save(db, content)
      db.run('UPDATE product_photos SET url=? WHERE url=?', url, row.url)
    })
    converted++
  }
  return converted
}

async function upload(req) {
  const chunks = []
  let bytes = 0
  for await (const chunk of req) {
    bytes += chunk.length
    check(bytes <= 17 * 1024 * 1024, '16 Mo maximum de photos par envoi.', 413)
    chunks.push(chunk)
  }
  let form, input
  try {
    form = await new Response(Buffer.concat(chunks), {
      headers: { 'Content-Type': req.headers['content-type'] },
    }).formData()
    const json = form.get('product')
    check(typeof json === 'string' && Buffer.byteLength(json) <= 32768)
    input = JSON.parse(json)
  } catch {
    check(false, 'Formulaire produit invalide.')
  }
  check(input && typeof input === 'object' && !Array.isArray(input))
  const files = form.getAll('photo')
  check(
    files.length > 0 &&
      files.length <= 10 &&
      files.every((f) => f instanceof File) &&
      files.reduce((n, f) => n + f.size, 0) <= 16 * 1024 * 1024,
    '10 photos et 16 Mo maximum par envoi.',
  )
  const photos = []
  for (const file of files) photos.push(await encode(Buffer.from(await file.arrayBuffer())))
  return { input, photos }
}

function append(db, product, photos) {
  let { position } = db.one(
    'SELECT COALESCE(max(position)+1,0) position FROM product_photos WHERE product=?',
    product,
  )
  for (const content of photos) {
    const url = save(db, content)
    if (!db.one('SELECT 1 FROM product_photos WHERE product=? AND url=?', product, url))
      db.run('INSERT INTO product_photos VALUES(?,?,?)', product, position++, url)
  }
}
module.exports = { prepare, migrate, upload, append, encode }
