const { check, digest } = require('./db.cjs')
const defaults = {
  lightFee: 12,
  heavyFee: 21,
  limit: 30000,
  lightLimit: 10000,
  packaging: 1000,
  card: true,
  cash: true,
  transfer: true,
  bitcoin: true,
  cashRate: 10,
  bitcoinRate: 10,
  onlineMinutes: 60,
  transferDays: 7,
  cashDays: 14,
}

function rules(db) {
  const row =
    db.one("SELECT 1 FROM sqlite_master WHERE name='shop_rules'") &&
    db.one('SELECT data FROM shop_rules WHERE id=1')
  const data = row ? { ...defaults, ...JSON.parse(row.data) } : defaults
  return { ...data, revision: digest(JSON.stringify(data)) }
}

function save(db, user, input) {
  const previous = rules(db)
  check(user.rights.includes('settings'), 'Accès refusé.', 403)
  check(previous.revision === input.revision, 'Paramètres modifiés ailleurs.', 409)
  const data = {}
  for (const [key, value] of Object.entries(defaults)) {
    const v = Object.hasOwn(input, key) ? input[key] : previous[key]
    check(
      typeof value === 'boolean'
        ? typeof v === 'boolean'
        : Number.isFinite(v) &&
            v >= 0 &&
            (key.endsWith('Rate') || key.endsWith('Fee')
              ? Math.abs(v * 100 - Math.round(v * 100)) < 1e-8
              : Number.isSafeInteger(v)),
    )
    data[key] = v
  }
  check(
    data.limit > data.lightLimit &&
      data.limit <= 30000 &&
      data.lightLimit > data.packaging &&
      data.packaging <= 5000 &&
      data.lightFee <= data.heavyFee &&
      data.heavyFee <= 1000,
    'Vérifiez les tarifs et les limites de poids.',
  )
  check(
    data.onlineMinutes >= 45 &&
      data.onlineMinutes <= 1440 &&
      data.transferDays >= 1 &&
      data.transferDays <= 365 &&
      data.cashDays >= 1 &&
      data.cashDays <= 365,
    'Délais invalides (minimum 45 minutes pour les paiements en ligne).',
  )
  check(
    data.cashRate <= 100 && data.bitcoinRate <= 100 && (data.card || data.transfer),
    'Conservez la carte ou le virement pour les livraisons.',
  )
  check(
    data.transfer || data.cash,
    'Conservez les espèces ou le virement pour les ventes manuelles.',
  )
  db.run('CREATE TABLE IF NOT EXISTS shop_rules(id INTEGER PRIMARY KEY,data TEXT NOT NULL) STRICT')
  db.run('INSERT OR REPLACE INTO shop_rules VALUES(1,?)', JSON.stringify(data))
  db.event(user.name, 'settings', 'shop')
}
module.exports = { rules, save }
