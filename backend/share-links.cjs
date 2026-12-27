const { check } = require('./db.cjs')
const { day } = require('./catalog.cjs')

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,49}$/
const BOT_RE =
  /bot|crawl|spider|slurp|facebookexternalhit|whatsapp|telegram|discordbot|linkedinbot|twitterbot|slackbot|preview|curl|wget|headless/i

function prepare(db) {
  db.run(
    'CREATE TABLE IF NOT EXISTS share_links(slug TEXT PRIMARY KEY,label TEXT NOT NULL,target TEXT NOT NULL,created INTEGER NOT NULL) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS link_clicks(slug TEXT NOT NULL,day TEXT NOT NULL,clicks INTEGER NOT NULL,PRIMARY KEY(slug,day)) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS session_sources(owner TEXT PRIMARY KEY,slug TEXT NOT NULL,seen INTEGER NOT NULL) STRICT',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS order_sources(sale INTEGER PRIMARY KEY REFERENCES orders ON DELETE CASCADE,slug TEXT NOT NULL) STRICT',
  )
}

function cleanSlug(raw) {
  if (typeof raw !== 'string') return ''
  return raw.trim().toLowerCase()
}

function isBot(ua) {
  return typeof ua === 'string' && BOT_RE.test(ua)
}

function recordClick(db, slug, owner, userAgent) {
  const clean = cleanSlug(slug)
  if (!SLUG_RE.test(clean) || isBot(userAgent)) return false
  prepare(db)
  const today = day(db.now())
  db.run(
    'INSERT INTO link_clicks(slug,day,clicks) VALUES(?,?,1) ON CONFLICT(slug,day) DO UPDATE SET clicks=clicks+1',
    clean,
    today,
  )
  if (owner) {
    db.run(
      'INSERT OR REPLACE INTO session_sources(owner,slug,seen) VALUES(?,?,?)',
      owner,
      clean,
      db.now(),
    )
    db.run('DELETE FROM session_sources WHERE seen<?', db.now() - 86400000 * 14)
  }
  return true
}

function attributeOrder(db, owner, saleId) {
  if (!owner || !db.one("SELECT 1 FROM sqlite_master WHERE name='session_sources'")) return
  const row = db.one('SELECT slug FROM session_sources WHERE owner=?', owner)
  if (!row) return
  prepare(db)
  db.run('INSERT OR IGNORE INTO order_sources(sale,slug) VALUES(?,?)', saleId, row.slug)
}

function resolve(db, rawSlug) {
  const slug = cleanSlug(rawSlug)
  if (!SLUG_RE.test(slug) || !db.one("SELECT 1 FROM sqlite_master WHERE name='share_links'"))
    return null
  return db.one('SELECT slug,label,target FROM share_links WHERE slug=?', slug) || null
}

function save(db, actor, input) {
  prepare(db)
  const action = input.action || 'save'
  const slug = cleanSlug(input.slug)
  check(
    SLUG_RE.test(slug),
    'Identifiant invalide (lettres minuscules, chiffres et tirets uniquement).',
  )
  if (action === 'delete') {
    check(db.run('DELETE FROM share_links WHERE slug=?', slug).changes, 'Lien introuvable.', 404)
    db.event(actor, 'delete-link', slug)
    return
  }
  check(['save', 'create', 'update'].includes(action), 'Action invalide.')
  const label = typeof input.label === 'string' ? input.label.trim() : ''
  check(
    label.length > 0 && label.length <= 80 && !label.includes('\0'),
    'Nom du lien requis (80 car. max).',
  )
  const target = typeof input.target === 'string' ? input.target.trim() : ''
  check(target.length <= 80 && (!target || /^[a-z0-9-]+$/i.test(target)), 'Destination invalide.')
  if (target)
    check(
      db.one('SELECT 1 FROM products WHERE slug=? AND id!=-1', target),
      'Produit de destination introuvable.',
    )
  const existing = db.one('SELECT slug FROM share_links WHERE slug=?', slug)
  if (action === 'create') check(!existing, 'Cet identifiant court existe déjà.', 409)
  if (action === 'update') check(existing, 'Lien introuvable.', 404)
  if (existing) {
    db.run('UPDATE share_links SET label=?,target=? WHERE slug=?', label, target, slug)
  } else {
    db.run(
      'INSERT INTO share_links(slug,label,target,created) VALUES(?,?,?,?)',
      slug,
      label,
      target,
      db.now(),
    )
  }
  db.event(actor, existing ? 'update-link' : 'create-link', slug)
}

function view(db) {
  const links = db.one("SELECT 1 FROM sqlite_master WHERE name='share_links'")
    ? db.all('SELECT slug,label,target,created FROM share_links ORDER BY created DESC')
    : []
  const clicks = db.one("SELECT 1 FROM sqlite_master WHERE name='link_clicks'")
    ? db.all('SELECT slug,day,clicks FROM link_clicks')
    : []
  const sources = {}
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='order_sources'")) {
    for (const r of db.all(
      'SELECT o.ref, s.slug FROM order_sources s JOIN orders o ON o.id=s.sale',
    ))
      sources[r.ref] = r.slug
  }
  return { links, clicks, sources }
}

module.exports = { prepare, cleanSlug, isBot, recordClick, attributeOrder, resolve, save, view }
