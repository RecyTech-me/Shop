const fs = require('node:fs')
const { DatabaseSync, backup } = require('node:sqlite')
const path = require('node:path')
const assert = require('node:assert/strict')
const { settings } = require('./rehearse.cjs')
const { mailTransport, services, openStore } = require('./connected.cjs')
const { stage } = require('./stage-legacy.cjs')
const { landing } = require('./catalog.cjs')
const origin = 'https://shop.recytech.me'
const url = origin + '/api/stripe/webhook'
async function migrate(live, folder) {
  const copy = path.join(folder, 'legacy.db')
  const src = new DatabaseSync(path.join(live, 'storage/shop.db'), {
    readOnly: true,
    allowExtension: false,
  })
  try {
    assert(!fs.existsSync(copy))
    await backup(src, copy)
  } finally {
    src.close()
  }
  const source = new DatabaseSync(copy, { readOnly: true, allowExtension: false })
  try {
    assert.equal(
      source
        .prepare(
          "SELECT count(*) n FROM orders WHERE status NOT IN ('paid','completed','cancelled','failed')",
        )
        .get().n,
      0,
      'Commande en cours',
    )
  } finally {
    source.close()
  }
  fs.symlinkSync(path.join(live, 'public/uploads/products'), path.join(folder, 'medias'))
  fs.copyFileSync(path.resolve(__dirname, '../poids.json'), path.join(folder, 'poids.json'))
  const { dir } = stage(copy, { staff: true, resume: true })
  const file = path.join(dir, 'stage.sqlite')
  const db = openStore(file)
  try {
    const list = landing(db, origin)
    assert.equal(list.length, 11)
    assert.equal(
      list.reduce((n, p) => n + p.stock_quantity, 0),
      73,
    )
    assert.equal(db.one('SELECT count(*) n FROM staff').n, 5)
    assert.equal(db.one('SELECT count(*) n FROM legacy_media WHERE content IS NULL').n, 0)
    assert.equal(db.one('SELECT count(*) n FROM legacy_orders').n, 24)
    assert.equal(db.one('SELECT count(*) n FROM orders').n, 0)
  } finally {
    db.close()
  }
  fs.renameSync(file, path.join(folder, 'stage.sqlite'))
}
async function provision(live, folder, mode) {
  const source = new DatabaseSync(path.join(live, 'storage/shop.db'), {
    readOnly: true,
    allowExtension: false,
  })
  let env
  try {
    env = settings(live, source)
  } finally {
    source.close()
  }
  assert(env.STRIPE_SECRET_KEY?.startsWith('sk_live_'))
  const stripe = new (require('stripe'))(env.STRIPE_SECRET_KEY, { timeout: 12000, maxNetworkRetries: 1 })
  const receipt = path.join(folder, 'endpoint.json')
  if (mode === 'rollback') {
    if (!fs.existsSync(receipt)) return
    const { id } = JSON.parse(fs.readFileSync(receipt, 'utf8'))
    const current = await stripe.webhookEndpoints.retrieve(id)
    assert(current.url === url && current.metadata.release === path.basename(folder))
    await stripe.webhookEndpoints.del(id)
    return
  }
  const transport = mailTransport(env)
  try {
    await transport.verify()
  } finally {
    transport.close()
  }
  assert(require('./bitcoin.cjs').configure(env, origin))
  for await (const endpoint of stripe.webhookEndpoints.list({ limit: 100 }))
    assert.notEqual(endpoint.url, url, 'Destination déjà présente')
  if (mode === 'check') return
  assert.equal(mode, 'configure')
  const release = path.basename(folder)
  const endpoint = await stripe.webhookEndpoints.create(
    { url, enabled_events: ['checkout.session.completed'], metadata: { release } },
    { idempotencyKey: 'recytech-' + release },
  )
  fs.writeFileSync(receipt, JSON.stringify({ id: endpoint.id }), { flag: 'wx', mode: 0o600 })
  assert(endpoint.livemode && endpoint.status === 'enabled' && endpoint.secret)
  const config = { SHOP_MODE: 'live', SHOP_ORIGIN: origin, STRIPE_V2_WEBHOOK_SECRET: endpoint.secret }
  for (const name of [
    'SMTP_HOST',
    'SMTP_PORT',
    'SMTP_SECURE',
    'SMTP_FROM_EMAIL',
    'SMTP_USERNAME',
    'SMTP_PASSWORD',
    'SWISS_BITCOIN_PAY_API_KEY',
    'SWISS_BITCOIN_PAY_API_URL',
    'SWISS_BITCOIN_PAY_WEBHOOK_SECRET',
  ])
    config[name] = env[name]
  const provider = services({ ...config, STRIPE_SECRET_KEY: env.STRIPE_SECRET_KEY })
  provider.transport.close()
  fs.writeFileSync(path.join(folder, 'settings.json'), JSON.stringify(config), {
    flag: 'wx',
    mode: 0o600,
  })
}
module.exports = { migrate }
if (require.main === module) {
  process.umask(0o077)
  const [mode, live, folder] = process.argv.slice(2)
  const task = mode === 'migrate' ? migrate(live, folder) : provision(live, folder, mode)
  task.catch((e) => {
    console.error('Arrêt', mode, e.code || e.name, e.statusCode || '')
    process.exitCode = 1
  })
}
