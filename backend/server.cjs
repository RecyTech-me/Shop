const fs = require('node:fs'),
  path = require('node:path')
const serve = require('../front/serve.cjs')
const { database, check, Problem, digest } = require('./db.cjs')
const { login, token } = require('./account.cjs')
const { create, read, customer, expire, text } = require('./orders.cjs')
const { landing, catalog } = require('./catalog.cjs')
const { dashboard, operate, stock } = require('./admin.cjs')
const { saveProduct } = require('./products.cjs')
function session(db, req, name, actor) {
  const raw = (req.headers.cookie || '')
    .split(/; */)
    .find((x) => x.startsWith(name + '='))
    ?.slice(name.length + 1)
  if (!raw) return
  const hash = digest(raw)
  if (db.one('SELECT 1 FROM sessions WHERE digest=? AND actor=? AND expires>?', hash, actor, db.now()))
    return hash
}
async function body(req) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', 'JSON requis.', 415)
  const parts = []
  let bytes = 0
  for await (const part of req) {
    bytes += part.length
    check(bytes <= 32768, 'Requête trop volumineuse.', 413)
    parts.push(part)
  }
  let input
  try {
    input = JSON.parse(Buffer.concat(parts).toString())
  } catch {
    check(false)
  }
  check(input && typeof input === 'object' && !Array.isArray(input))
  return input
}
function start(db, port = 4174) {
  let loginPending = false
  const buckets = new Map()
  function limit(key, max) {
    const now = db.now()
    if (!buckets.has(key) || buckets.get(key).until <= now)
      buckets.set(key, { count: 0, until: now + 60000 })
    check(++buckets.get(key).count <= max, 'Trop de demandes. Réessayez dans une minute.', 429)
  }
  const files = { '/admin': 'admin.html', '/admin.html': 'admin.html', '/admin.js': 'admin.js' }
  const pages = Object.fromEntries(
    Object.entries(files).map(([url, file]) => [url, fs.readFileSync(path.join(__dirname, file))]),
  )
  async function dispatch(req, res, headers, url) {
    const origin = 'http://' + req.headers.host
    const post = req.method === 'POST'
    const json = (obj, status = 200, extra = {}) => {
      res.writeHead(status, { ...headers, 'Content-Type': 'application/json; charset=utf-8', ...extra })
      res.end(JSON.stringify(obj))
    }
    const cookie = (name, value, seconds) =>
      res.setHeader(
        'Set-Cookie',
        name + '=' + value + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' + seconds,
      )
    if (Object.hasOwn(pages, url)) {
      check(req.method === 'GET' || req.method === 'HEAD', 'Méthode invalide.', 405)
      res.writeHead(200, {
        ...headers,
        'Content-Type': url.endsWith('.js')
          ? 'text/javascript; charset=utf-8'
          : 'text/html; charset=utf-8',
      })
      return res.end(pages[url])
    }
    if (['/api/products', '/wp-json/wc/v3/products'].includes(url)) {
      const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Cache-Control': 'public, max-age=120',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      }
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { ...headers, ...cors })
        return res.end()
      }
      check(req.method === 'GET' || req.method === 'HEAD', 'Méthode invalide.', 405)
      return json(
        db.transaction(() => {
          expire(db)
          return landing(db, origin)
        }),
        200,
        cors,
      )
    }
    const photo = /^\/api\/photos\/(\d+)\/(\d+)$/.exec(url)
    if (photo) {
      check(req.method === 'GET' || req.method === 'HEAD', 'Méthode invalide.', 405)
      check(
        db.one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='product_photos'"),
        'Image introuvable.',
        404,
      )
      const image = db.one(
        `SELECT m.mime,m.content FROM product_photos f JOIN legacy_media m ON m.url=f.url
        JOIN products p ON p.id=f.product WHERE p.published AND f.product=? AND f.position=?`,
        photo[1],
        photo[2],
      )
      check(image?.content, 'Image introuvable.', 404)
      res.writeHead(200, {
        ...headers,
        'Content-Type': image.mime,
        'Cross-Origin-Resource-Policy': 'cross-origin',
      })
      return res.end(image.content)
    }
    if (url.startsWith('/products/')) {
      const slug = url.slice(10)
      check(catalog(db).has(slug), 'Produit introuvable.', 404)
      res.writeHead(302, { ...headers, Location: '/#produit/' + encodeURIComponent(slug) })
      return res.end()
    }
    check(post || req.method === 'GET', 'Méthode invalide.', 405)
    if (post) check(req.headers.origin === origin, 'Origine refusée.', 403)
    const input = post ? await body(req) : {}
    if (url === '/api/admin/login' && post) {
      limit('login', 5)
      check(!loginPending, 'Connexion en cours.', 429)
      loginPending = true
      try {
        const secret = await login(db, input.password)
        cookie('rt_admin', secret, 3600)
        return json({ ok: true })
      } finally {
        loginPending = false
      }
    }
    if (url.startsWith('/api/admin/')) {
      const admin = session(db, req, 'rt_admin', 'admin')
      check(admin, 'Connexion requise.', 401)
      if (post && url === '/api/admin/logout') {
        db.run('DELETE FROM sessions WHERE digest=?', admin)
        cookie('rt_admin', '', 0)
        return json({ ok: true })
      }
      return json(
        db.transaction(() => {
          expire(db)
          if (post && url === '/api/admin/order') operate(db, 'admin', input)
          else if (post && url === '/api/admin/product') saveProduct(db, 'admin', input)
          else if (post && url === '/api/admin/stock') stock(db, 'admin', input)
          else check(!post && url === '/api/admin/dashboard', 'Route introuvable.', 404)
          return dashboard(db)
        }),
      )
    }
    let owner = session(db, req, 'rt_customer', 'customer')
    if (!post && url === '/api/session') {
      return json(
        db.transaction(() => {
          expire(db)
          db.run('DELETE FROM sessions WHERE expires<=?', db.now())
          if (!owner) {
            limit('visitor', 120)
            const secret = token()
            owner = digest(secret)
            db.run("INSERT INTO sessions VALUES(?,'customer',?)", owner, db.now() + 86400000)
            cookie('rt_customer', secret, 86400)
          }
          return {
            stock: [...catalog(db).values()].flatMap((p) =>
              p.variants.map((v) => ({
                product: p.slug,
                photos: p.photos,
                name: p.name,
                label: p.label,
                category: p.category,
                config: v.config,
                description: p.description,
                variant: v.code,
                stock: v.stock,
                cents: v.cents,
                grams: v.grams,
              })),
            ),
            orders: db
              .all('SELECT * FROM orders WHERE owner=? ORDER BY id DESC LIMIT 100', owner)
              .reverse()
              .map((o) => read(db, o)),
          }
        }),
      )
    }
    check(owner && post, 'Session indisponible. Rechargez la boutique.', 401)
    if (url === '/api/recover') {
      limit('recover', 5)
      db.transaction(() => {
        const email = text(input.email, 200),
          ref = text(input.ref, 32)
        const row = db.one('SELECT id,contact FROM orders WHERE ref=?', ref)
        if (row && JSON.parse(row.contact).contactEmail.toLowerCase() === email.toLowerCase()) {
          db.run(
            "INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(?,'request',?,?,?,'')",
            row.id,
            db.now(),
            email,
            'Lien demandé',
          )
        }
      })
      return json({ ok: true }, 202)
    }
    if (url === '/api/exchange') {
      limit('exchange', 15)
      return json(
        db.transaction(() => {
          expire(db)
          const ticket = db.one(
            'DELETE FROM tickets WHERE digest=? AND expires>? RETURNING sale',
            digest(text(input.key, 100)),
            db.now(),
          )
          check(ticket, 'Lien expiré ou invalide.', 404)
          return db.one(
            'UPDATE orders SET owner=?,version=version+1 WHERE id=? RETURNING ref',
            owner,
            ticket.sale,
          )
        }),
      )
    }
    limit('orders', 60)
    return json(
      db.transaction(() => {
        expire(db)
        if (url === '/api/orders') return create(db, owner, input)
        check(url === '/api/order', 'Route introuvable.', 404)
        const row = db.one('SELECT * FROM orders WHERE owner=? AND ref=?', owner, text(input.ref, 32))
        check(row, 'Commande introuvable.', 404)
        customer(db, row, input)
        return read(db, db.one('SELECT * FROM orders WHERE id=?', row.id))
      }),
    )
  }
  const server = serve(port, (req, res, headers) => {
    const url = req.url.split('?')[0]
    if (
      !Object.hasOwn(pages, url) &&
      !url.startsWith('/api/') &&
      !url.startsWith('/products/') &&
      url !== '/wp-json/wc/v3/products'
    )
      return false
    dispatch(req, res, headers, url).catch((error) => {
      if (res.headersSent || res.destroyed) return
      const known = error instanceof Problem
      if (!known) console.error('Erreur interne', error.code || error.name)
      res.writeHead(known ? error.status : 500, {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
      })
      res.end(JSON.stringify({ error: known ? error.message : 'Service indisponible.' }))
    })
    return true
  })
  const timer = setInterval(() => {
    try {
      db.transaction(() => expire(db))
    } catch {
      console.error('Expiration différée.')
    }
  }, 30000)
  timer.unref()
  server.on('close', () => clearInterval(timer))
  return server
}
module.exports = { start }
if (require.main === module) {
  process.umask(0o077)
  const db = database()
  const server = start(db)
  server.once('listening', () => console.log('RecyTech local · http://127.0.0.1:4174/'))
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => db.close()))
}
