const { check } = require('./db.cjs')
const { text } = require('./orders.cjs')

function options(db) {
  if (!db.one("SELECT 1 FROM sqlite_master WHERE name='notification_settings'"))
    return { fromName: '', notifyEmail: '', revision: 0 }
  return db.one('SELECT fromName,notifyEmail,revision FROM notification_settings')
}

function save(db, user, input) {
  check(user.role === 'superadmin', 'Accès refusé.', 403)
  check(options(db).revision === input.revision, 'Paramètres modifiés.', 409)
  const name = text(input.fromName, 80, false),
    email = text(input.notifyEmail, 200, false)
  check(
    !/[\r\n]/.test(name) &&
      (!email || /^[^\s<>,;@"\\]+@[^\s<>,;@"\\]+\.[^\s<>,;@"\\]+$/.test(email)),
    'Adresse de notification invalide.',
  )
  db.run(
    'CREATE TABLE IF NOT EXISTS notification_settings(id INTEGER PRIMARY KEY,fromName TEXT,notifyEmail TEXT,revision INTEGER) STRICT',
  )
  db.run(
    'INSERT OR REPLACE INTO notification_settings VALUES(1,?,?,?)',
    name,
    email,
    input.revision + 1,
  )
  db.event(user.name, 'notification-settings', 'mail')
}
// Only customize the notice generated in the same transaction. Keep queued messages immutable.
function notice(db, id, kind, notifyTeam = true) {
  if (!db.one("SELECT 1 FROM sqlite_master WHERE name='delivery'")) return
  const row = db.one('SELECT ref,contact,total FROM orders WHERE id=?', id)
  const contact = JSON.parse(row.contact)
  const values = {
    commande: row.ref,
    prenom: contact.firstName,
    nom: contact.lastName,
    total: (row.total / 100).toFixed(2) + ' CHF',
    lien: 'https://shop.recytech.me/#suivi/' + encodeURIComponent(row.ref),
  }
  const fill = (s) =>
    s.replace(/\{(commande|prenom|nom|total|lien)\}/g, (_, key) => values[key] || '')
  const model = (k) =>
    db.one("SELECT 1 FROM sqlite_master WHERE name='message_templates'") &&
    db.one('SELECT subject,body FROM message_templates WHERE kind=?', k)
  const msg = db.one(
    "SELECT id FROM mail WHERE sale=? AND kind='notice' ORDER BY id DESC LIMIT 1",
    id,
  )
  if (msg && !contact.contactEmail) {
    db.run('DELETE FROM delivery WHERE id=?', msg.id)
    db.run('DELETE FROM mail WHERE id=?', msg.id)
  } else if (msg && model(kind)) {
    const template = model(kind)
    db.run(
      'UPDATE mail SET subject=?,body=? WHERE id=?',
      fill(template.subject).replace(/[\r\n]/g, ' '),
      fill(template.body),
      msg.id,
    )
  } else if (msg) {
    const body = require('./email-layout.cjs').formatOrderBody(db, id, kind)
    if (body) db.run('UPDATE mail SET body=? WHERE id=?', body, msg.id)
  }
  if (kind === 'created' && notifyTeam) {
    const email = options(db).notifyEmail
    if (email) {
      const m = model('team') || {
        subject: 'Nouvelle commande {commande}',
        body: '{prenom} {nom} · {total}',
      }
      db.run(
        "INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(?,'team',?,?,?,?)",
        id,
        db.now(),
        email,
        fill(m.subject).replace(/[\r\n]/g, ' '),
        fill(m.body),
      )
    }
  }
}
module.exports = { save, options, notice }
