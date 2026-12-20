const fs = require('node:fs')
const path = require('node:path')
const { start } = require('./server.cjs')
const { openStore, services } = require('./connected.cjs')

function gateway(legacy, ready, db) {
  return (req, res) => {
    const url = req.url.split('?')[0]
    const read = ['GET', 'HEAD'].includes(req.method)
    if (url === '/healthz' && read) {
      let ok = false
      try {
        ok = !!db.one('SELECT 1 FROM staff LIMIT 1')
      } catch {}
      res.writeHead(ok ? 200 : 503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(
        JSON.stringify({
          status: ok ? 'ok' : 'error',
          engine: 'v2',
          release: process.env.SHOP_RELEASE || null,
          open: ready(),
          checks: { database: ok ? 'ok' : 'error' },
        }),
      )
      return true
    }
    if (!ready() && !read) {
      res.writeHead(503, { 'Retry-After': '60' })
      res.end()
      return true
    }
    if (read && ['/cart', '/checkout', '/admin/'].includes(url)) {
      res.writeHead(302, { Location: url === '/admin/' ? '/admin' : '/#panier' })
      res.end()
      return true
    }
    // Historical documents, orders and callbacks only. Never accept a second checkout.
    const archive =
      read &&
      (/^\/admin\/(login|orders|analytics)$/.test(url) ||
        /^\/admin\/orders\/\d+(\/(invoice|delivery-slip|shipping-label)\.pdf)?$/.test(url) ||
        /^\/(association-documents|static)\/[a-zA-Z0-9_%.\/-]+$/.test(url) ||
        [
          '/checkout/success',
          '/checkout/cancel',
          '/politique-confidentialite',
          '/conditions-generales-de-vente',
          '/remboursements-retours',
        ].includes(url))
    const update =
      req.method === 'POST' &&
      (/^\/admin\/orders\/\d+\/(update|retry-emails|send-email)$/.test(url) ||
        ['/admin/login', '/admin/logout', '/webhooks/stripe', '/webhooks/swiss-bitcoin-pay'].includes(
          url,
        ))
    if (archive || update) {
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
  const provider = services({ ...env, STRIPE_SECRET_KEY: process.env.STRIPE_SECRET_KEY })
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
