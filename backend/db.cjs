const { DatabaseSync } = require('node:sqlite')
const fs = require('node:fs'),
  path = require('node:path')
const fixtures = require('../front/shared/fixtures.js')
const location = path.join(__dirname, 'data', 'sandbox.sqlite')
const digest = (value) => require('node:crypto').createHash('sha256').update(value).digest('hex')
class Problem extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

function check(condition, message = 'Données invalides.', status = 400) {
  if (!condition) throw new Problem(status, message)
}

function database(file = location, clock = Date.now) {
  if (file === location) fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(file, { allowExtension: false })
  db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA trusted_schema=OFF;')
  const sql = {
    file,
    now: clock,
    one: (q, ...args) => db.prepare(q).get(...args),
    all: (q, ...args) => db.prepare(q).all(...args),
    run: (q, ...args) => db.prepare(q).run(...args),
    event: (actor, action, target) =>
      sql.run(
        'INSERT INTO events(created,actor,action,target) VALUES(?,?,?,?)',
        clock(),
        actor,
        action,
        String(target),
      ),
    close: () => db.close(),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE')
      try {
        const value = fn()
        db.exec('COMMIT')
        return value
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
    },
  }
  try {
    sql.transaction(() => {
      const version = sql.one('PRAGMA user_version').user_version
      if (!version) {
        check(!sql.one('SELECT 1 FROM sqlite_master LIMIT 1'), 'Base non reconnue.')
        db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'))
        seed(sql)
      } else
        check(
          version === 1 && sql.one("SELECT 1 FROM sqlite_master WHERE name='allocations'"),
          'Version de base inconnue.',
        )
      db.exec(
        'CREATE INDEX IF NOT EXISTS idx_mail_sale ON mail(sale);' +
          'CREATE INDEX IF NOT EXISTS idx_events_action_id ON events(action,id DESC);' +
          'CREATE INDEX IF NOT EXISTS idx_lines_variant ON lines(variant);' +
          'CREATE INDEX IF NOT EXISTS idx_claims_line ON claims(line);',
      )
    })
    const claimsDef = sql.one("SELECT sql FROM sqlite_master WHERE type='table' AND name='claims'")
    if (claimsDef?.sql && /UNIQUE\s*\(\s*line\s*,\s*kind\s*\)/i.test(claimsDef.sql)) {
      db.exec('PRAGMA foreign_keys=OFF;')
      try {
        sql.transaction(() => {
          db.exec(`
            CREATE TABLE claims_next(id INTEGER PRIMARY KEY,line INTEGER NOT NULL REFERENCES lines,kind TEXT NOT NULL,
              reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'Demande enregistrée') STRICT;
            INSERT INTO claims_next(id,line,kind,reason,status) SELECT id,line,kind,reason,status FROM claims;
            DROP TABLE claims;
            ALTER TABLE claims_next RENAME TO claims;
            CREATE INDEX IF NOT EXISTS idx_claims_line ON claims(line);
          `)
        })
      } finally {
        db.exec('PRAGMA foreign_keys=ON;')
      }
    }
    db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;')
    return sql
  } catch (error) {
    db.close()
    throw error
  }
}

function seed({ run, one }) {
  const { products, productModels, bundleParts, demoWeights, campaigns } = fixtures
  for (const [name, label, category, price, stock, , slug, , pack] of products) {
    const model = productModels[slug]
    const id = run(
      'INSERT INTO products(slug,name,category,label,description,pack) VALUES(?,?,?,?,?,?)',
      slug,
      name,
      category,
      label,
      model?.description || label,
      pack ? 1 : 0,
    ).lastInsertRowid
    for (const v of model?.variants || [
      { id: 'base', name: 'Configuration standard', price, stock },
    ]) {
      const variant = run(
        'INSERT INTO variants(product,code,label,cents,grams) VALUES(?,?,?,?,?)',
        id,
        v.id,
        v.name,
        Math.round(v.price * 100),
        demoWeights[slug] || 0,
      ).lastInsertRowid
      if (!pack)
        for (let i = 1; i <= v.stock; i++)
          run(
            "INSERT INTO units(variant,identifier,kind) VALUES(?,?,'internal')",
            variant,
            'LOCAL-' + variant + '-' + i,
          )
    }
  }
  const lookup = (slug, code) =>
    one(
      'SELECT v.id FROM variants v JOIN products p ON p.id=v.product WHERE p.slug=? AND v.code=?',
      slug,
      code,
    ).id
  for (const [slug, code] of bundleParts)
    run('INSERT INTO components VALUES(?,?,1)', lookup('noel', 'base'), lookup(slug, code))
  for (const c of campaigns) run('INSERT INTO promotions VALUES(?,?)', c.code, JSON.stringify(c))
}
module.exports = { database, check, Problem, digest }
