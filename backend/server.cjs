const serve = require('../front/serve.cjs')
const { database, check, Problem, digest } = require('./db.cjs')
const { login, token } = require('./account.cjs')
const { create, read, customer, expire, text } = require('./orders.cjs')
const { landing, catalog } = require('./catalog.cjs')
const { reconcile, dashboard, operate, stock } = require('./admin.cjs')
const photos = require('./photos.cjs')
const { saveProduct } = require('./products.cjs')

function session(db, req, name, actor) {
  const raw = (req.headers.cookie || '')
    .split(/; */)
    .find((x) => x.startsWith(name + '='))
    ?.slice(name.length + 1)
  if (!raw) return
  const hash = digest(raw)
  if (
    db.one('SELECT 1 FROM sessions WHERE digest=? AND actor=? AND expires>?', hash, actor, db.now())
  )
    return hash
}

async function body(req, raw = false, max = 32768) {
  check(req.headers['content-type']?.split(';')[0] === 'application/json', 'JSON requis.', 415)
  const parts = []
  let bytes = 0
  for await (const part of req) {
    bytes += part.length
    check(bytes <= (raw ? 262144 : max), 'Requête trop volumineuse.', 413)
    parts.push(part)
  }
  if (raw) return Buffer.concat(parts)
  let input
  try {
    input = JSON.parse(Buffer.concat(parts).toString())
  } catch {
    check(false)
  }
  check(input && typeof input === 'object' && !Array.isArray(input))
  return input
}
const bitcoin = require('./bitcoin.cjs')
const providers = require('./providers.cjs')
const assocDocs = require('./association-documents.cjs')

function start(db, port = 4174, provider = null, gateway = null) {
  require('./admin.cjs').importHistory(db)
  photos.prepare(db)
  const rentals = require('./rentals.cjs')
  const rentalsEnabled = process.env.DISABLE_RENTALS !== '1'
  if (rentalsEnabled) db.transaction(() => rentals.prepare(db))
  const permissions = require('./staff-access.cjs')
  const staffMode = !!db.one("SELECT 1 FROM sqlite_master WHERE name='staff'")
  if (staffMode) permissions.prepare(db)
  if (provider) {
    providers.prepare(db)
    bitcoin.prepare(db)
  }
  const secure = provider?.origin?.startsWith('https://')

  let loginPending = false
  const buckets = new Map()
  function limit(key, max) {
    const now = db.now()
    if (buckets.size > 200) {
      for (const [k, v] of buckets) if (v.until <= now) buckets.delete(k)
    }
    if (!buckets.has(key) || buckets.get(key).until <= now)
      buckets.set(key, { count: 0, until: now + 60000 })
    check(++buckets.get(key).count <= max, 'Trop de demandes. Réessayez dans une minute.', 429)
  }
  const pages = require('./admin-view.cjs').pages(rentalsEnabled)
  async function dispatch(req, res, headers, url) {
    const origin = provider?.origin || 'http://' + req.headers.host
    const post = req.method === 'POST'
    const json = (obj, status = 200, extra = {}) => {
      res.writeHead(status, {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
        ...extra,
      })
      res.end(JSON.stringify(obj))
    }
    const cookie = (name, value, seconds) =>
      res.setHeader(
        'Set-Cookie',
        name +
          '=' +
          value +
          '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
          seconds +
          (secure ? '; Secure' : ''),
      )
    if (provider && post && url === '/api/stripe/webhook') {
      await providers.webhook(db, provider, await body(req, true), req.headers['stripe-signature'])
      return json({ ok: true })
    }
    if (
      assocDocs.handle(
        req,
        res,
        headers,
        url,
        () => !!session(db, req, 'rt_admin', 'admin'),
        provider?.documentsDir,
      )
    )
      return
    if (Object.hasOwn(pages, url)) {
      check(req.method === 'GET' || req.method === 'HEAD', 'Méthode invalide.', 405)
      if (url.endsWith('.js')) {
        const bodyJs = pages[url]
        const hash = digest(bodyJs)
        const etag = '"' + hash.slice(0, 16) + '"'
        const versioned =
          new URLSearchParams(req.url.split('?')[1] || '').get('v') === hash.slice(0, 10)
        const cache = {
          ETag: etag,
          'Cache-Control': versioned ? 'public, max-age=31536000, immutable' : 'public, no-cache',
        }
        if (req.headers['if-none-match'] === etag) {
          res.writeHead(304, { ...headers, ...cache })
          return res.end()
        }
        res.writeHead(200, {
          ...headers,
          ...cache,
          'Content-Type': 'text/javascript; charset=utf-8',
        })
        return res.end(req.method === 'HEAD' ? undefined : bodyJs)
      }
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'text/html; charset=utf-8',
      })
      const active = !!session(db, req, 'rt_admin', 'admin')
      return res.end(
        req.method === 'HEAD'
          ? undefined
          : pages[url]
              .toString()
              .replace(
                '<html ',
                '<html data-session="' + active + '" data-staff="' + staffMode + '" ',
              ),
      )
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
        `SELECT m.mime,m.sha256,m.content FROM product_photos f JOIN legacy_media m ON m.url=f.url
        JOIN products p ON p.id=f.product WHERE p.published AND f.product=? AND f.position=?`,
        photo[1],
        photo[2],
      )
      check(image?.content, 'Image introuvable.', 404)
      const etag = '"' + (image.sha256 || digest(image.content)).slice(0, 16) + '"'
      const cache = {
        ETag: etag,
        'Cache-Control': 'public, max-age=300',
        'Cross-Origin-Resource-Policy': 'cross-origin',
      }
      if (req.headers['if-none-match'] === etag) {
        res.writeHead(304, { ...headers, ...cache })
        return res.end()
      }
      res.writeHead(200, {
        ...headers,
        ...cache,
        'Content-Type': image.mime,
      })
      return res.end(req.method === 'HEAD' ? undefined : image.content)
    }
    if (url.startsWith('/r/')) {
      check(req.method === 'GET' || req.method === 'HEAD', 'Méthode invalide.', 405)
      const slug = url.slice(3)
      const links = require('./share-links.cjs')
      const entry = links.resolve(db, slug)
      check(entry, 'Lien introuvable.', 404)
      if (req.method === 'GET') {
        db.transaction(() => {
          let visitor = session(db, req, 'rt_customer', 'customer')
          if (!visitor && !links.isBot?.(req.headers['user-agent']) && !links.isPrefetch?.(req)) {
            limit('visitor', 120)
            const secret = token()
            visitor = digest(secret)
            db.run("INSERT INTO sessions VALUES(?,'customer',?)", visitor, db.now() + 86400000)
            cookie('rt_customer', secret, 86400)
          }
          links.recordClick(db, entry.slug, visitor, req.headers['user-agent'], req)
        })
      }
      const location = entry.target
        ? '/#produit/' + encodeURIComponent(entry.target)
        : '/#catalogue'
      res.writeHead(302, { ...headers, Location: location, 'Cache-Control': 'no-store' })
      return res.end()
    }
    if (url.startsWith('/products/')) {
      const slug = url.slice(10)
      check(catalog(db).has(slug), 'Produit introuvable.', 404)
      res.writeHead(302, { ...headers, Location: '/#produit/' + encodeURIComponent(slug) })
      return res.end()
    }
    check(post || req.method === 'GET', 'Méthode invalide.', 405)
    if (post) check(req.headers.origin === origin, 'Origine refusée.', 403)
    const uploading =
      post &&
      url === '/api/admin/product' &&
      req.headers['content-type']?.startsWith('multipart/form-data;')
    if (
      !rentalsEnabled &&
      (['/api/rentals', '/api/rental-pay', '/api/admin/rentals', '/api/admin/rental-photo'].includes(url) ||
        url.startsWith('/api/rental-document/') ||
        url.startsWith('/api/admin/rental-document/'))
    )
      check(false, 'Module de location désactivé.', 404)
    let input = post && !uploading && url !== '/api/admin/rental-photo' ? await body(req) : {}
    const publicRentalDoc = /^\/api\/rental-document\/([A-Za-z0-9_-]{16,64})$/.exec(url)
    if (publicRentalDoc && !post) {
      const ip = require('./traffic.cjs').clientIp(req) || 'local'
      limit('rental-read:' + ip, 120)
      const pdf = await rentals.document(db, { token: publicRentalDoc[1] })
      res.writeHead(200, {
        ...headers,
        'Content-Type': 'application/pdf',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': 'inline; filename="recytech-location.pdf"',
      })
      return res.end(pdf)
    }
    if (url === '/api/rental-pay' && post) {
      const ip = require('./traffic.cjs').clientIp(req) || 'local'
      limit('rental-pay:' + ip, 10)
      check(provider, 'Paiement en ligne indisponible.', 409)
      const tok = text(input.token, 64)
      const row = db.one('SELECT body FROM rentals WHERE token=?', tok)
      check(row, 'Dossier introuvable.', 404)
      const method = JSON.parse(row.body).method
      if (method === 'bitcoin') {
        check(provider.bitcoin, 'Paiement Bitcoin indisponible.', 409)
        return json(await bitcoin.rentalCheckout(db, provider.bitcoin, tok))
      }
      check(method === 'card' && provider.stripe, 'Paiement par carte indisponible.', 409)
      return json(await providers.rentalCheckout(db, provider, tok))
    }
    if (url === '/api/rentals' && post) {
      const ip = require('./traffic.cjs').clientIp(req) || 'local'
      const isRead = ['estimate', 'view'].includes(input.action)
      limit((isRead ? 'rental-read:' : 'rental-write:') + ip, isRead ? 120 : 10)
      return json(
        db.transaction(() => {
          const customerOwner = session(db, req, 'rt_customer', 'customer')
          return rentals.publicApi(db, input, { origin, external: !!provider, owner: customerOwner })
        }),
      )
    }
    if (url === '/api/admin/login' && post) {
      const clientKey = digest(require('./traffic.cjs').clientIp(req) || 'local').slice(0, 16)
      limit('login:' + clientKey, 5)
      limit('login:global', 30)
      check(!loginPending, 'Connexion en cours.', 429)
      loginPending = true
      try {
        const secret = staffMode
          ? await require('./identities.cjs').authenticate(db, input.username, input.password)
          : await login(db, input.password)
        cookie('rt_admin', secret, 7200)
        return json({ ok: true })
      } finally {
        loginPending = false
      }
    }
    // Logout must work for expired, paused or already revoked sessions too.
    if (post && url === '/api/admin/logout') {
      const admin = session(db, req, 'rt_admin', 'admin')
      if (admin) db.run('DELETE FROM sessions WHERE digest=?', admin)
      cookie('rt_admin', '', 0)
      return json({ ok: true })
    }
    if (url.startsWith('/api/admin/')) {
      const admin = session(db, req, 'rt_admin', 'admin')
      check(admin, 'Connexion requise.', 401)
      if (url !== '/api/admin/logout') {
        const sess = db.one('SELECT expires FROM sessions WHERE digest=?', admin)
        const now = db.now()
        const absLimit = db.one("SELECT 1 FROM sqlite_master WHERE name='session_limits'")
          ? db.one('SELECT absolute_expires FROM session_limits WHERE digest=?', admin)?.absolute_expires
          : null
        if (absLimit && absLimit <= now) {
          db.run('DELETE FROM sessions WHERE digest=?', admin)
          check(false, 'Session expirée. Reconnectez-vous.', 401)
        }
        if (sess && sess.expires - now < 2700000) {
          const nextExpires = absLimit ? Math.min(now + 7200000, absLimit) : now + 7200000
          const ttlSec = Math.max(60, Math.floor((nextExpires - now) / 1000))
          db.run('UPDATE sessions SET expires=? WHERE digest=?', nextExpires, admin)
          const rawCookie = (req.headers.cookie || '')
            .split(/; */)
            .find((x) => x.startsWith('rt_admin='))
            ?.slice(9)
          if (rawCookie) cookie('rt_admin', rawCookie, ttlSec)
        }
      }
      let user = staffMode
        ? db.one(
            'SELECT s.name,s.role FROM staff s JOIN staff_sessions a ON a.name=s.name WHERE a.digest=?',
            admin,
          )
        : { name: 'admin', role: 'superadmin' }
      check(user, 'Session invalide.', 401)
      user = permissions.access(db, user)
      permissions.checkRoute(user, url)
      const adminRentalDoc = /^\/api\/admin\/rental-document\/(\d+)$/.exec(url)
      if (adminRentalDoc && !post) {
        check(
          (user.rights.includes('orders') && user.rights.includes('catalog')) ||
            user.rights.includes('stats'),
          'Accès refusé.',
          403,
        )
        const rid = Number(adminRentalDoc[1])
        const pdf = await rentals.document(db, { id: rid })
        const rref =
          db.one("SELECT json_extract(body,'$.ref') ref FROM rentals WHERE id=?", rid)?.ref ||
          'L-' + rid
        res.writeHead(200, {
          ...headers,
          'Content-Type': 'application/pdf',
          'Cache-Control': 'private, no-store',
          'Content-Disposition': 'inline; filename="location-' + rref + '.pdf"',
        })
        return res.end(pdf)
      }
      if (url === '/api/admin/rental-photo' && post) {
        check(user.rights.includes('orders') && user.rights.includes('catalog'), 'Accès refusé.', 403)
        return json(await rentals.photo(db, await body(req, false, 230000), user))
      }
      if (url === '/api/admin/rentals') {
        const isConfig = ['rules', 'catalog', 'template'].includes(input.action)
        const hasOps = user.rights.includes('orders') && user.rights.includes('catalog')
        const hasSettings = user.rights.includes('settings')
        check(
          isConfig ? hasSettings : post && input.action ? hasOps : hasOps || hasSettings,
          'Accès refusé.',
          403,
        )
        return json(
          db.transaction(() =>
            rentals.staff(db, input, user, {
              origin,
              external: !!provider,
              card: !!provider?.stripe,
              bitcoin: !!provider?.bitcoin,
            }),
          ),
        )
      }
      if (post && url === '/api/admin/smtp') {
        check(user.role === 'superadmin' && provider?.smtp, 'Accès refusé.', 403)
        limit('smtp:' + admin, 6)
        await provider.smtp.change(
          input,
          () =>
            session(db, req, 'rt_admin', 'admin') === admin &&
            !!db.one(
              "SELECT 1 FROM staff_sessions a JOIN staff s ON s.name=a.name WHERE a.digest=? AND s.role='superadmin'",
              admin,
            ),
        )
        db.event(user.name, 'smtp-' + input.action, 'messagerie')
        return json({ smtp: provider.smtp.view() })
      }
      if (post && url === '/api/admin/staff') {
        limit('staff:' + admin, 6)
        check(!loginPending, 'Réessayez dans quelques secondes.', 429)
        loginPending = true
        try {
          await permissions.change(db, admin, user, input, staffMode)
        } finally {
          loginPending = false
        }
        if (input.action === 'password') cookie('rt_admin', '', 0)
        return json({ ok: true })
      }
      const print =
        /^\/api\/admin\/documents\/([A-Za-z0-9_-]+)\/(facture|livraison|etiquette)-(\d+)\.pdf$/.exec(
          url,
        )
      if (print && !post) {
        check(user.rights.includes('orders'), 'Accès refusé.', 403)
        const [, ref, type, parcel] = print
        const pdf = await require('./order-files.cjs').printable(db, ref, type, Number(parcel))
        res.writeHead(200, {
          ...headers,
          'Content-Type': 'application/pdf',
          'Cache-Control': 'private, no-store',
          'Content-Disposition': 'inline; filename="' + type + '-' + ref + '.pdf"',
        })
        return res.end(pdf)
      }
      const preview = /^\/api\/admin\/photos\/(\d+)\/(\d+)$/.exec(url)
      if (preview && !post) {
        check(user.rights.includes('catalog'), 'Accès refusé.', 403)
        const image = db.one(
          'SELECT m.mime,m.content FROM product_photos f JOIN legacy_media m ON m.url=f.url WHERE f.product=? AND f.position=?',
          preview[1],
          preview[2],
        )
        check(image?.content, 'Image introuvable.', 404)
        res.writeHead(200, {
          ...headers,
          'Content-Type': image.mime,
          'Cache-Control': 'private, no-store',
        })
        return res.end(image.content)
      }
      let additions = []
      if (uploading) {
        limit('photos:' + admin, 20)
        const payload = await photos.upload(req)
        check(session(db, req, 'rt_admin', 'admin') === admin, 'Session expirée.', 401)
        input = payload.input
        additions = payload.photos
      }
      return json(
        db.transaction(() => {
          expire(db)
          let saleRef
          if (post && url === '/api/admin/order') {
            if (input.action === 'confirm-email') {
              check(provider, 'Messagerie indisponible.', 409)
              require('./mail-safety.cjs').confirm(db, user, input)
            } else if (input.action === 'payment-resolution') {
              check(provider, 'Prestataire indisponible.', 409)
              require('./payment-resolution.cjs').resolve(db, user, input)
            } else if (input.action === 'delete') {
              require('./admin.cjs').deleteUnpaidOrder(db, user, input)
            } else {
              if (provider && ['paid', 'failed', 'refund'].includes(input.action)) {
                const sale = db.one('SELECT method FROM orders WHERE ref=?', input.ref)
                check(
                  !['card', 'bitcoin'].includes(sale?.method),
                  'Confirmation par le prestataire requise.',
                  403,
                )
              }
              operate(db, user.name, input)
            }
          } else if (post && url === '/api/admin/lifecycle') {
            require('./product-life.cjs').lifecycle(db, user.name, input)
          } else if (post && url === '/api/admin/category') {
            require('./products.cjs').addCategory(db, user, input)
          } else if (post && url === '/api/admin/notifications') {
            require('./notifications.cjs').save(db, user, input)
          } else if (post && url === '/api/admin/rules') {
            require('./shop-rules.cjs').save(db, user, input)
          } else if (post && url === '/api/admin/issuer') {
            require('./admin-settings.cjs').saveIssuer(db, user, input)
          } else if (post && url === '/api/admin/template') {
            require('./admin.cjs').saveTemplate(db, user, input)
          } else if (post && url === '/api/admin/promotion')
            require('./campaigns.cjs').save(db, user, input)
          else if (post && url === '/api/admin/link')
            require('./share-links.cjs').save(db, user.name, input)
          else if (post && url === '/api/admin/sale')
            saleRef = require('./staff-sale.cjs').sale(db, user, input)
          else if (post && url === '/api/admin/reconcile') reconcile(db, user, input)
          else if (post && url === '/api/admin/product') {
            const id = saveProduct(db, user.name, input)
            photos.append(db, id, additions)
          } else if (post && url === '/api/admin/stock') stock(db, user.name, input)
          else check(!post && url === '/api/admin/dashboard', 'Route introuvable.', 404)
          const view = dashboard(db)
          return permissions.restrict(
            {
              ...view,
              rules: require('./shop-rules.cjs').rules(db),
              saleRef,
              external: !!provider,
              notifications:
                user.role === 'superadmin'
                  ? {
                      ...require('./notifications.cjs').options(db),
                      from: provider?.from,
                      smtp: provider?.smtp?.view(),
                    }
                  : null,
              role: user.role,
              account: user.name,
              bitcoin: !!provider?.bitcoin,
              team:
                staffMode && user.role === 'superadmin'
                  ? db
                      .all('SELECT name,role FROM staff ORDER BY name')
                      .map((u) => permissions.access(db, u))
                  : [],
              reviews: provider
                ? view.orders.flatMap((o) => (o.paymentCases || [])
                    .filter((c) => ['review','refund-due'].includes(c.status))
                    .map((c) => ({ ref: o.ref, id: c.providerRef })))
                : [],
            },
            user,
          )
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
          const qs = new URLSearchParams(req.url.split('?')[1] || '')
          const src = qs.get('src') || qs.get('utm_source')
          const shareLinks = require('./share-links.cjs')
          if (src) shareLinks.recordClick(db, src, owner, req.headers['user-agent'], req)
          let adminInfo = null
          const adminDigest = session(db, req, 'rt_admin', 'admin')
          if (adminDigest) {
            const staffUser = staffMode
              ? db.one(
                  'SELECT s.name,s.role FROM staff s JOIN staff_sessions a ON a.name=s.name WHERE a.digest=?',
                  adminDigest,
                )
              : { name: 'admin', role: 'superadmin' }
            if (staffUser) {
              const access = permissions.access(db, staffUser)
              if (!access.paused) adminInfo = { rights: access.rights }
            }
          }
          if (!adminInfo && qs.get('refresh') !== '1') {
            const fallbackSource = src || shareLinks.recentSource(db, owner, 60000)
            require('./traffic.cjs').recordVisit(db, req, {
              initial: true,
              referrer: qs.get('ref') || '',
              source: fallbackSource || '',
              product: qs.get('page') || '',
              ownHost: req.headers.host || '',
            })
          }
          const issuerInfo = require('./admin-settings.cjs').issuer(db)
          return {
            rentals: rentalsEnabled ? rentals.availability(db) : [],
            admin: adminInfo,
            bank: issuerInfo.iban
              ? {
                  holder: issuerInfo.holder || issuerInfo.name,
                  bank: issuerInfo.bank || '',
                  iban: issuerInfo.iban,
                  bic: issuerInfo.bic || '',
                }
              : null,
            checkoutScope: digest('checkout:' + owner),
            external: !!provider,
            bitcoin: !!provider?.bitcoin,
            stripeKey: provider?.publishableKey || null,
            rules: require('./shop-rules.cjs').rules(db),
            stock: [...catalog(db, true).values()].flatMap((p) =>
              p.variants.map((v) => ({
                product: p.slug,
                photos: p.photos,
                name: p.name,
                label: p.label,
                category: p.category,
                pack: !!p.pack,
                featured: !!p.featured,
                addons: p.addons || [],
                config: v.config,
                description: p.description,
                specs: p.specs || [],
                variant: v.code,
                pool: v.pool,
                orderLimit: v.orderLimit,
                cableVariant: v.cableVariant,
                stock: v.stock,
                cents: v.cents,
                grams: p.pack
                  ? v.parts.reduce((n, { item, qty }) => n + item.grams * qty, 0)
                  : v.grams,
                parts: p.pack
                  ? v.parts.map(({ item, qty }) => ({
                      product: item.slug,
                      variant: item.code,
                      qty,
                      grams: item.grams,
                    }))
                  : undefined,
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
    if (url === '/api/visit') {
      limit('visit', 60)
      if (!session(db, req, 'rt_admin', 'admin')) {
        db.transaction(() => {
          require('./traffic.cjs').recordVisit(db, req, {
            initial: false,
            product: typeof input.product === 'string' ? input.product : '',
          })
        })
      }
      return json({ ok: true })
    }
    if (provider && url === '/api/checkout') {
      limit('checkout', 60)
      const ref = text(input.ref, 32)
      if (
        provider.bitcoin &&
        db.one("SELECT 1 FROM orders WHERE owner=? AND ref=? AND method='bitcoin'", owner, ref)
      )
        return json(await bitcoin.checkout(db, provider.bitcoin, owner, ref))
      return json(await providers.checkout(db, provider, owner, ref))
    }
    if (provider && (url === '/api/orders' || input.action === 'resolvePayment'))
      check(
        (provider.bitcoin && input.method === 'bitcoin') ||
          ['cash', 'transfer', 'card'].includes(input.method),
        'Mode de paiement indisponible.',
      )
    if (url === '/api/promotion') {
      limit('promotions', 60)
      const code = text(input.code, 100).toUpperCase()
      const row = db.one('SELECT rules FROM promotions WHERE code=?', code)
      check(row, 'Code inconnu.', 404)
      const campaign = JSON.parse(row.rules)
      campaign.uses =
        (campaign.uses || 0) +
        db.one('SELECT count(*) n FROM orders WHERE promo=? AND cancelled=0', code).n
      return json(campaign)
    }
    if (url === '/api/recover') {
      const clientKey = digest(require('./traffic.cjs').clientIp(req) || 'local').slice(0, 16)
      limit('recover:' + clientKey, 5)
      limit('recover:global', 30)
      db.transaction(() => {
        const email = text(input.email, 200),
          ref = text(input.ref, 32)
        const row = db.one('SELECT id,contact FROM orders WHERE owner!=? AND ref=?', 'legacy', ref)
        if (row && JSON.parse(row.contact).contactEmail.toLowerCase() === email.toLowerCase()) {
          db.run(
            "INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(?,'request',?,?,?,'')",
            row.id,
            db.now(),
            JSON.parse(row.contact).contactEmail,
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
        if (url === '/api/orders/pending')
          return { order: require('./orders.cjs').recoverCheckout(db, owner, input.key) }
        check(url === '/api/order', 'Route introuvable.', 404)
        const row = db.one(
          'SELECT * FROM orders WHERE owner=? AND ref=?',
          owner,
          text(input.ref, 32),
        )
        check(row, 'Commande introuvable.', 404)
        customer(db, row, input)
        return read(db, db.one('SELECT * FROM orders WHERE id=?', row.id))
      }),
    )
  }
  const server = serve(
    port,
    (req, res, headers) => {
      if (gateway?.(req, res)) return true
      const url = req.url.split('?')[0]
      if (
        !Object.hasOwn(pages, url) &&
        url !== '/association-documents' &&
        !url.startsWith('/association-documents/') &&
        !url.startsWith('/api/') &&
        !url.startsWith('/r/') &&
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
    },
    secure ? new URL(provider.origin).host : null,
    !!provider?.publishableKey,
  )
  if (provider) {
    let sending = false
    const worker = setInterval(async () => {
      if (sending) return
      sending = true
      try {
        await providers.sendNext(db, provider)
      } catch {
        console.error('Envoi différé.')
      } finally {
        sending = false
      }
    }, 2500)
    worker.unref()
    server.on('close', () => clearInterval(worker))
    if (provider.bitcoin?.kind === 'sattleme') {
      let polling = false
      const btcPoller = setInterval(async () => {
        if (polling) return
        polling = true
        try {
          await bitcoin.pollPending(db, provider.bitcoin)
        } catch {
          console.error('Vérification Bitcoin différée.')
        } finally {
          polling = false
        }
      }, 5000)
      btcPoller.unref()
      server.on('close', () => clearInterval(btcPoller))
    }
  }
  let stopped = false
  server.once('close', () => {
    stopped = true
  })
  server.once('listening', () => {
    photos.migrate(db, () => stopped).catch(() => console.error('Conversion WebP différée.'))
  })
  const timer = setInterval(() => {
    try {
      db.transaction(() => expire(db))
      if (rentalsEnabled)
        db.transaction(() => rentals.tick(db, { origin: provider?.origin || '', external: !!provider }))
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
  for (const signal of ['SIGINT', 'SIGTERM'])
    process.once(signal, () => server.close(() => db.close()))
}
