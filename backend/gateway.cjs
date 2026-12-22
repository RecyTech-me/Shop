const fs = require('node:fs')
const path = require('node:path')
const { start } = require('./server.cjs')
const { openStore, services } = require('./connected.cjs')

function gateway(legacy, ready, db) {
  return (req, res) => {
    const url = req.url.split('?')[0]
    const read = ['GET', 'HEAD'].includes(req.method)
    if (url === '/healthz' && read) {
      let ok = false,
        linked = false
      try {
        linked =
          !db.one(`SELECT 1 FROM legacy_orders h LEFT JOIN orders o ON o.owner='legacy' AND o.request=CAST(h.id AS TEXT)
          WHERE o.id IS NULL OR o.total<>h.amount OR o.ref<>h.ref
          OR EXISTS(SELECT 1 FROM mail WHERE sale=o.id AND kind IN ('notice','team'))
          OR EXISTS(SELECT 1 FROM attempts WHERE sale=o.id)
          OR EXISTS(SELECT 1 FROM allocations a JOIN lines l ON a.line=l.id WHERE l.sale=o.id) LIMIT 1`)
        ok = linked && !!db.one('SELECT 1 FROM staff LIMIT 1')
      } catch {}
      res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(
        JSON.stringify({
          status: ok ? 'ok' : 'error',
          engine: 'v2',
          release: process.env.SHOP_RELEASE || null,
          open: ready(),
          checks: { database: ok ? 'ok' : 'error', historicalOrders: linked ? 'ok' : 'error' },
        }),
      )
      return true
    }
    if (!ready() && !read) {
      res.writeHead(503, { 'Retry-After': '60' })
      res.end()
      return true
    }
    const redirects = {
      '/cart': '/#panier',
      '/checkout': '/#panier',
      '/checkout/success': '/#suivi',
      '/checkout/cancel': '/#suivi',
      '/politique-confidentialite': '/#politique-confidentialite',
      '/conditions-generales-de-vente': '/#conditions-generales-de-vente',
      '/remboursements-retours': '/#remboursements-retours',
      '/admin/': '/admin',
      '/admin/login': '/admin',
      '/admin/orders': '/admin',
      '/admin/analytics': '/admin',
    }
    if (read && Object.hasOwn(redirects, url)) {
      res.writeHead(302, { Location: redirects[url] })
      res.end()
      return true
    }
    // Keep only legacy static uploads and legacy webhooks for backward compatibility.
    const legacyStatic = read && /^\/static\/[a-zA-Z0-9_%.\/-]+$/.test(url)
    const legacyWebhook =
      req.method === 'POST' && ['/webhooks/stripe', '/webhooks/swiss-bitcoin-pay'].includes(url)
    if (legacyStatic || legacyWebhook) {
      legacy(req, res)
      return true
    }
    return false
  }
}
function boot(live, folder) {
  process.umask(0o077)
  const load = require('node:module').createRequire(path.join(live, 'server.js'))
  load('dotenv').config({ path: path.join(live, '.env'), quiet: true })
  const env = JSON.parse(fs.readFileSync(path.join(folder, 'settings.json'), 'utf8'))
  const provider = services({
    ...env,
    STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY,
    STRIPE_PUBLISHABLE_KEY: process.env.STRIPE_PUBLISHABLE_KEY,
    SATTLEME_INTEGRATION_KEY: process.env.SATTLEME_INTEGRATION_KEY,
  })
  provider.documentsDir = path.resolve(
    process.env.ASSOCIATION_DOCUMENTS_PATH || path.join(live, 'private-documents'),
  )
  const smtp = require('./smtp.cjs')
  const file = path.join(folder, 'smtp.json')
  provider.smtp = smtp.manage(
    provider,
    smtp.readConfig(env, file),
    file,
    require('./connected.cjs').mailTransport,
  )
  const db = openStore(path.join(folder, 'stage.sqlite'))
  const legacy = load('./app').createApp()
  const ready = () => fs.existsSync(path.join(folder, 'OPEN'))
  const server = start(
    db,
    load('./lib/config').readListenPort(process.env.PORT),
    provider,
    gateway(legacy, ready, db),
  )
  const shutdown = load('./lib/server-lifecycle').createGracefulShutdown({ server, app: legacy })
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => shutdown(signal))
}
module.exports = { gateway, boot }
