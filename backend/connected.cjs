// Service behind the HTTPS reverse proxy. No fallback to the local sandbox.
const fs = require('node:fs')
const { DatabaseSync } = require('node:sqlite')
const { database, check } = require('./db.cjs')
const { start } = require('./server.cjs')
const { catalog } = require('./catalog.cjs')

function openStore(file) {
  check(file && fs.statSync(file).isFile(), 'Base migrée requise.')
  const probe = new DatabaseSync(file, { readOnly: true, allowExtension: false })
  try {
    probe.exec('PRAGMA trusted_schema=OFF')
    check(
      probe.prepare('PRAGMA integrity_check').get().integrity_check === 'ok' &&
        !probe.prepare('PRAGMA foreign_key_check').get(),
      'Base non valide.',
    )
    check(
      probe.prepare("SELECT 1 FROM staff WHERE role='superadmin'").get() &&
        probe.prepare("SELECT 1 FROM events WHERE action='resume-stock'").get() &&
        !probe.prepare('SELECT 1 FROM accounts').get(),
      'Migration incomplète.',
    )
  } finally {
    probe.close()
  }
  return database(file)
}
function mailTransport(env, servername) {
  const port = Number(env.SMTP_PORT)
  check(
    env.SMTP_HOST &&
      Number.isInteger(port) &&
      port > 0 &&
      port <= 65535 &&
      env.SMTP_FROM_EMAIL &&
      env.SMTP_USERNAME &&
      env.SMTP_PASSWORD,
    'Configuration SMTP incomplète.',
  )
  return require('nodemailer').createTransport({
    host: env.SMTP_HOST,
    servername,
    greetingTimeout: 15000,
    port,
    secure: ['1', 'true'].includes(env.SMTP_SECURE),
    requireTLS: true,
    auth: { user: env.SMTP_USERNAME, pass: env.SMTP_PASSWORD },
    connectionTimeout: 15000,
    socketTimeout: 30000,
    disableFileAccess: true,
    disableUrlAccess: true,
  })
}
function services(env) {
  const origin = env.SHOP_ORIGIN
  check(
    origin && new URL(origin).origin === origin && origin.startsWith('https://'),
    'Origine publique HTTPS requise.',
  )
  const live = env.SHOP_MODE === 'live'
  check(
    (live || env.SHOP_MODE === 'test') &&
      env.STRIPE_SECRET_KEY?.startsWith(live ? 'sk_live_' : 'sk_test_') &&
      env.STRIPE_V2_WEBHOOK_SECRET?.startsWith('whsec_'),
    'Configuration Stripe V2 incomplète.',
  )
  const pk = env.STRIPE_PUBLISHABLE_KEY?.trim() || ''
  const publishableKey = pk.startsWith(live ? 'pk_live_' : 'pk_test_') ? pk : null
  const transport = mailTransport(env)
  return {
    origin,
    bitcoin: require('./bitcoin.cjs').configure(env, origin),
    live,
    transport,
    from: env.SMTP_FROM_EMAIL,
    stripe: new (require('stripe'))(env.STRIPE_SECRET_KEY, { timeout: 15000 }),
    publishableKey,
    secret: env.STRIPE_V2_WEBHOOK_SECRET,
  }
}
async function main(env) {
  process.umask(0o077)
  const provider = services(env)
  const db = openStore(env.SHOP_DB)
  try {
    if (!db.one("SELECT 1 FROM sqlite_master WHERE name='delivery'")) {
      check(
        !db.one('SELECT 1 FROM orders') && !db.one('SELECT 1 FROM sessions'),
        'Copie de test déjà utilisée.',
      )
      check(
        [...catalog(db).values()].some((p) => p.variants.some((v) => v.stock)),
        'Catalogue vide.',
      )
    }
    await provider.transport.verify()
    const server = start(db, Number(env.SHOP_PORT || 4175), provider)
    for (const sig of ['SIGINT', 'SIGTERM'])
      process.once(sig, () =>
        server.close(() => {
          provider.transport.close()
          db.close()
        }),
      )
  } catch (error) {
    db.close()
    throw error
  }
}
module.exports = { openStore, services, mailTransport }
if (require.main === module)
  main(process.env).catch((error) => {
    console.error('Démarrage refusé', error.status ? error.message : error.code || error.name)
    process.exitCode = 1
  })
