const crypto = require('node:crypto')
const { day } = require('./catalog.cjs')
const { isBot, isPrefetch, cleanSlug } = require('./share-links.cjs')

const HOST_RE = /^[a-z0-9.-]{1,120}$/
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/
const SRC_RE = /^[a-z0-9][a-z0-9._-]{0,49}$/

function prepare(db) {
  db.run('CREATE TABLE IF NOT EXISTS traffic_salts(day TEXT PRIMARY KEY,salt TEXT NOT NULL) STRICT')
  db.run(
    'CREATE TABLE IF NOT EXISTS traffic_seen(day TEXT NOT NULL,visitor TEXT NOT NULL,PRIMARY KEY(day,visitor)) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS traffic_daily(day TEXT PRIMARY KEY,visitors INTEGER NOT NULL,views INTEGER NOT NULL) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS traffic_referrers(day TEXT NOT NULL,host TEXT NOT NULL,visits INTEGER NOT NULL,PRIMARY KEY(day,host)) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS traffic_products(day TEXT NOT NULL,slug TEXT NOT NULL,views INTEGER NOT NULL,PRIMARY KEY(day,slug)) STRICT',
  )
}

function clientIp(req) {
  const cf = req.headers['cf-connecting-ip']
  if (typeof cf === 'string' && cf.trim()) return cf.trim()
  const xff = req.headers['x-forwarded-for']
  if (typeof xff === 'string' && xff.trim()) return xff.split(',')[0].trim()
  return req.socket?.remoteAddress || ''
}

function dailySalt(db, today) {
  const row = db.one('SELECT salt FROM traffic_salts WHERE day=?', today)
  if (row) return row.salt
  const salt = crypto.randomBytes(32).toString('hex')
  db.run('INSERT OR IGNORE INTO traffic_salts(day,salt) VALUES(?,?)', today, salt)
  return db.one('SELECT salt FROM traffic_salts WHERE day=?', today).salt
}

function cleanReferrer(raw, ownHost, fallbackSource = '') {
  const fallback = () => {
    const src = cleanSlug(fallbackSource)
    return src && SRC_RE.test(src) ? 'src:' + src : 'direct'
  }
  if (typeof raw !== 'string') return fallback()
  let host = raw.trim().toLowerCase()
  if (!host) return fallback()
  if (host.includes('://')) {
    try {
      host = new URL(host).hostname.toLowerCase()
    } catch {
      return fallback()
    }
  }
  host = host.replace(/^www\./, '')
  const own = (ownHost || '')
    .split(':')[0]
    .toLowerCase()
    .replace(/^www\./, '')
  if (!host || host === own || !HOST_RE.test(host) || !host.includes('.')) return fallback()
  return host
}

function cleanProduct(raw) {
  if (typeof raw !== 'string') return ''
  const slug = raw.trim().toLowerCase()
  return SLUG_RE.test(slug) ? slug : ''
}

function recordVisit(db, req, options = {}) {
  const ua = req.headers['user-agent'] || ''
  if (isBot(ua) || isPrefetch(req)) return false
  prepare(db)
  const now = db.now()
  const today = day(now)
  const salt = dailySalt(db, today)
  const ip = clientIp(req)
  const visitor = crypto
    .createHash('sha256')
    .update(salt + ':' + ip + ':' + ua)
    .digest('hex')
    .slice(0, 32)
  const isNew =
    db.run('INSERT OR IGNORE INTO traffic_seen(day,visitor) VALUES(?,?)', today, visitor)
      .changes === 1
  db.run(
    'INSERT INTO traffic_daily(day,visitors,views) VALUES(?,?,1) ON CONFLICT(day) DO UPDATE SET visitors=visitors+?,views=views+1',
    today,
    isNew ? 1 : 0,
    isNew ? 1 : 0,
  )
  if (options.initial) {
    const host = cleanReferrer(options.referrer, options.ownHost, options.source)
    db.run(
      'INSERT INTO traffic_referrers(day,host,visits) VALUES(?,?,1) ON CONFLICT(day,host) DO UPDATE SET visits=visits+1',
      today,
      host,
    )
  }
  const slug = cleanProduct(options.product)
  if (slug && db.one('SELECT 1 FROM products WHERE slug=? AND id!=-1', slug)) {
    db.run(
      'INSERT INTO traffic_products(day,slug,views) VALUES(?,?,1) ON CONFLICT(day,slug) DO UPDATE SET views=views+1',
      today,
      slug,
    )
  }
  // Prune hashes and salts older than 2 days so no visitor fingerprints linger.
  const cutoff = day(now - 86400000 * 2)
  db.run('DELETE FROM traffic_seen WHERE day<?', cutoff)
  db.run('DELETE FROM traffic_salts WHERE day<?', cutoff)
  return isNew
}

function view(db) {
  const daily = db.one("SELECT 1 FROM sqlite_master WHERE name='traffic_daily'")
    ? db.all('SELECT day,visitors,views FROM traffic_daily ORDER BY day')
    : []
  const referrers = db.one("SELECT 1 FROM sqlite_master WHERE name='traffic_referrers'")
    ? db.all('SELECT day,host,visits FROM traffic_referrers')
    : []
  const products = db.one("SELECT 1 FROM sqlite_master WHERE name='traffic_products'")
    ? db.all('SELECT day,slug,views FROM traffic_products')
    : []
  return { daily, referrers, products }
}

module.exports = { prepare, clientIp, cleanReferrer, recordVisit, view }
