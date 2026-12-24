const { check, digest } = require('./db.cjs')
const { categories } = require('./products.cjs')

function list(db) {
  return db
    .all(
      `SELECT code,rules,(SELECT count(*) FROM orders o WHERE o.promo=p.code AND o.cancelled=0) used FROM promotions p ORDER BY rowid DESC`,
    )
    .map(({ rules, used }) => {
      const c = JSON.parse(rules)
      return {
        ...c,
        start: c.start || '',
        end: c.end || '',
        limit: c.limit || 0,
        minimum: c.minimum || 0,
        partner: c.partner || '',
        commission: c.commission || 0,
        uses: (c.uses || 0) + used,
        revision: digest(rules),
      }
    })
}

function save(db, user, input) {
  const {
    code,
    kind,
    amount,
    enabled,
    scope,
    include,
    exclude,
    start,
    end,
    limit,
    minimum,
    partner = '',
    commission = 0,
  } = input
  check(typeof code === 'string' && /^[A-Z0-9_-]{1,32}$/.test(code))
  const row = db.one('SELECT rules FROM promotions WHERE code=?', code)
  check(
    (row ? digest(row.rules) : null) === input.revision,
    'Code modifié ou déjà utilisé. Actualisez.',
    409,
  )
  const uses = row ? JSON.parse(row.rules).uses || 0 : 0
  const integer = (n, max) => Number.isSafeInteger(n) && n >= 0 && n <= max
  check(
    ['percent', 'fixed'].includes(kind) &&
      integer(amount, kind === 'percent' ? 10000 : 99999900) &&
      amount > 0,
  )
  check(typeof enabled === 'boolean' && integer(limit, 999999) && integer(minimum, 99999900))
  check(
    typeof partner === 'string' &&
      partner.trim().length <= 80 &&
      !partner.includes('\0') &&
      integer(commission, 10000),
    'Commission partenaire invalide.',
  )
  const date = (s) =>
    s === '' ||
    (typeof s === 'string' &&
      /^\d{4}-\d\d-\d\d$/.test(s) &&
      Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0, 10) === s)
  check(date(start) && date(end) && (!start || !end || start <= end))
  check(
    ['all', 'only', 'categories', 'except'].includes(scope) &&
      Array.isArray(include) &&
      Array.isArray(exclude),
  )
  const product = (slug) =>
    typeof slug === 'string' && db.one('SELECT 1 FROM products WHERE slug=?', slug)
  check(
    exclude.every(product) &&
      include.every((k) =>
        scope === 'categories'
          ? typeof k === 'string' && Number(k) > 0 && !!categories[Number(k)]
          : product(k),
      ),
  )
  check(['all', 'except'].includes(scope) ? !include.length : include.length > 0)
  check(scope !== 'except' || exclude.length > 0)
  const rules = JSON.stringify({
    code,
    kind,
    amount,
    enabled,
    scope,
    include,
    exclude,
    start,
    end,
    limit,
    minimum,
    partner: partner.trim(),
    commission,
    uses,
  })
  db.run(
    'INSERT INTO promotions(code,rules) VALUES(?,?) ON CONFLICT(code) DO UPDATE SET rules=excluded.rules',
    code,
    rules,
  )
  db.event(user.name, 'promotion', code)
}
module.exports = { list, save }
