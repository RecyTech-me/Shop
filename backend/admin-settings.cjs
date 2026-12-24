const { check, digest } = require('./db.cjs')
const { text } = require('./orders.cjs')
const fields = {
  name: 'store_name',
  support: 'support_email',
  billing: 'support_address',
  holder: 'bank_account_holder',
  bank: 'bank_name',
  iban: 'bank_iban',
  bic: 'bank_bic',
  sender: null,
}

function issuer(db) {
  const result = { name: 'RecyTech', support: 'contact@recytech.me' }
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='legacy_records'")) {
    for (const [key, id] of Object.entries(fields)) {
      if (!id) continue
      const value = db.one(
        "SELECT json_extract(data,'$.value') value FROM legacy_records WHERE kind='settings' AND id=?",
        id,
      )?.value
      if (value) result[key] = value
    }
  }
  if (db.one("SELECT 1 FROM sqlite_master WHERE name='document_settings'"))
    for (const { key, value } of db.all('SELECT * FROM document_settings')) result[key] = value
  return { ...result, sameAddress: !result.sender, revision: digest(JSON.stringify(result)) }
}

function saveIssuer(db, user, input) {
  check(user.role === 'superadmin', 'Accès réservé à la direction.', 403)
  check(input.revision === issuer(db).revision, 'Paramètres modifiés ailleurs. Actualisez.', 409)
  db.run(
    'CREATE TABLE IF NOT EXISTS document_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT',
  )
  for (const key of Object.keys(fields)) {
    if (!Object.hasOwn(input, key)) continue
    const value = text(input[key], 300, ['name', 'support'].includes(key))
    if (key === 'support') check(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value), 'E-mail invalide.')
    db.run('INSERT OR REPLACE INTO document_settings VALUES(?,?)', key, value)
  }
  db.event(user.name, 'document-settings', 'issuer')
}
module.exports = { issuer, saveIssuer }
