// Run as the shop account in a separate private directory, never in the current release.
const fs = require('node:fs')
const path = require('node:path')
const { DatabaseSync, backup } = require('node:sqlite')
const { parseEnv } = require('node:util')
const { stage } = require('./stage-legacy.cjs')
const { openStore, mailTransport } = require('./connected.cjs')
const { dashboard } = require('./admin.cjs')
const { landing } = require('./catalog.cjs')
const origin = 'https://shop.recytech.me'

function settings(live, source) {
  const env = parseEnv(fs.readFileSync(path.join(live, '.env'), 'utf8'))
  const cfg = Object.fromEntries(
    source
      .prepare("SELECT key,value FROM settings WHERE key LIKE 'smtp_%'")
      .all()
      .map((row) => [row.key, row.value]),
  )
  if (cfg.smtp_host)
    for (const key of ['host', 'port', 'secure', 'username', 'password'])
      env['SMTP_' + key.toUpperCase()] = cfg['smtp_' + key]
  env.SMTP_FROM_EMAIL = cfg.smtp_from_email || env.SMTP_FROM_EMAIL
  return env
}
async function inspect(env) {
  const result = {
    smtp: false,
    stripe: false,
    endpoint: false,
    secretV2: !!env.STRIPE_V2_WEBHOOK_SECRET,
    bitcoin: false,
  }
  try {
    const transport = mailTransport(env)
    try {
      await transport.verify()
      result.smtp = true
    } finally {
      transport.close()
    }
  } catch {
    result.smtp = false
  }
  try {
    const stripe = new (require('stripe'))(env.STRIPE_SECRET_KEY, {
      timeout: 10000,
      maxNetworkRetries: 0,
    })
    const endpoints = await stripe.webhookEndpoints.list({ limit: 100 })
    result.stripe = true
    result.endpoint = endpoints.data.some(
      (e) =>
        e.livemode &&
        e.url === origin + '/api/stripe/webhook' &&
        e.status === 'enabled' &&
        e.enabled_events.some((x) => x === '*' || x === 'checkout.session.completed'),
    )
  } catch {
    result.stripe = false
  }
  try {
    result.bitcoin = !!require('./bitcoin.cjs').configure(env, origin)
  } catch {
    result.bitcoin = false
  }
  return result
}
async function rehearse(live, folder, verify = inspect) {
  const source = new DatabaseSync(path.join(live, 'storage/shop.db'), {
    readOnly: true,
    allowExtension: false,
  })
  const copy = path.join(folder, 'copy.db')
  let env
  try {
    source.exec('PRAGMA trusted_schema=OFF')
    env = settings(live, source)
    if (fs.existsSync(copy)) throw Error('Existing copy')
    await backup(source, copy)
  } finally {
    source.close()
  }
  fs.symlinkSync(path.join(live, 'public/uploads/products'), path.join(folder, 'medias'))
  const { dir } = stage(copy, { staff: true, resume: true })
  const db = openStore(path.join(dir, 'stage.sqlite'))
  try {
    const products = landing(db, origin),
      admin = dashboard(db)
    const result = {
      fiches: products.length,
      stock: products.reduce((n, p) => n + p.stock_quantity, 0),
      commandes: admin.history.length,
      conflits: admin.issues.length,
      comptes: db.one('SELECT count(*) n FROM staff').n,
      photosManquantes: db.one('SELECT count(*) n FROM legacy_media WHERE content IS NULL').n,
      ...(await verify(env)),
    }
    return result
  } finally {
    db.close()
  }
}
module.exports = { rehearse, settings }
if (require.main === module) {
  process.umask(0o077)
  const folder = fs.mkdtempSync(path.resolve('migration-'))
  fs.copyFileSync('poids.json', path.join(folder, 'poids.json'))
  rehearse('/home/recytech/apps/shopsite', folder)
    .then((result) => console.log('RESULT=' + JSON.stringify(result)))
    .catch((error) => {
      console.error('Migration interrompue', error.code || error.name)
      process.exitCode = 1
    })
    .finally(() => fs.rmSync(folder, { recursive: true, force: true }))
}
