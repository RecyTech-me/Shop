const { check } = require('./db.cjs')
const { text } = require('./orders.cjs')

const exists = (db, table) => !!db.one('SELECT 1 FROM sqlite_master WHERE name=?', table)
const customerKinds = "('notice','message','request')"

function prepare(db) {
  db.run(`CREATE TABLE IF NOT EXISTS mail_holds(
    id INTEGER PRIMARY KEY REFERENCES mail, reason TEXT NOT NULL, created INTEGER NOT NULL) STRICT`)
  db.run(`CREATE TABLE IF NOT EXISTS email_review(
    sale INTEGER PRIMARY KEY REFERENCES orders, recipient TEXT NOT NULL, created INTEGER NOT NULL,
    verified INTEGER, actor TEXT, regenerate INTEGER NOT NULL DEFAULT 0) STRICT`)
  db.run(`CREATE TABLE IF NOT EXISTS mail_active(
    id INTEGER PRIMARY KEY REFERENCES mail, lease TEXT NOT NULL) STRICT`)
  // Startup follows the previous worker's shutdown. An interrupted SMTP result is ambiguous;
  // quarantine it instead of automatically delivering it a second time.
  for (const row of db.all('SELECT id FROM mail_active')) hold(db, row.id, 'Envoi interrompu : résultat à vérifier')
  db.run('DELETE FROM mail_active')
}

function pending(db, sale) {
  return exists(db, 'email_review') &&
    !!db.one('SELECT 1 FROM email_review WHERE sale=? AND verified IS NULL', sale)
}

function hold(db, id, reason) {
  db.run('INSERT OR IGNORE INTO mail_holds VALUES(?,?,?)', id, reason, db.now())
  db.run('UPDATE delivery SET due=NULL,lease=NULL WHERE id=? AND sent IS NULL', id)
  const msg = db.one('SELECT sale,kind FROM mail WHERE id=?', id)
  if (msg?.kind === 'notice')
    db.run('UPDATE email_review SET regenerate=1 WHERE sale=? AND verified IS NULL', msg.sale)
}

function beginReview(db, sale, recipient) {
  const prior = db.one('SELECT * FROM email_review WHERE sale=?', sale)
  const regen = prior && prior.verified === null ? prior.regenerate : 0
  db.run('INSERT OR REPLACE INTO email_review VALUES(?,?,?,NULL,NULL,?)', sale, recipient, db.now(), regen)
}

// Called inside the same order/contact transaction. The SMTP call, once started,
// cannot be recalled; refuse the change until that in-flight send completes.
function contactChanged(db, sale, recipient) {
  if (!exists(db, 'delivery')) return
  check(!db.one(`SELECT 1 FROM mail_active a JOIN mail m ON a.id=m.id
    WHERE m.sale=? AND m.kind IN ${customerKinds}`, sale),
    'Un envoi est déjà en cours. Réessayez la modification dans un instant.', 409)
  beginReview(db, sale, recipient)
  for (const row of db.all(`SELECT m.id FROM mail m JOIN delivery d ON d.id=m.id
    WHERE m.sale=? AND m.kind IN ${customerKinds} AND d.sent IS NULL`, sale))
    hold(db, row.id, 'Adresse modifiée : envoi suspendu')
}

function maySend(db, msg) {
  if (!['notice','message','request'].includes(msg.kind)) return true
  const contact = JSON.parse(db.one('SELECT contact FROM orders WHERE id=?', msg.sale).contact)
  if (msg.recipient !== contact.contactEmail) {
    // Includes stale rows already present when this protection is deployed.
    if (!pending(db, msg.sale) &&
      !db.one('SELECT 1 FROM email_review WHERE sale=? AND recipient=? AND verified IS NOT NULL', msg.sale, contact.contactEmail))
      beginReview(db, msg.sale, contact.contactEmail)
    hold(db, msg.id, 'Destinataire obsolète')
    return false
  }
  if (pending(db, msg.sale)) {
    hold(db, msg.id, 'Adresse en attente de vérification')
    return false
  }
  return !db.one('SELECT 1 FROM mail_holds WHERE id=?', msg.id)
}

function confirm(db, user, input) {
  check(user.role === 'superadmin', 'Accès réservé au superadmin.', 403)
  const row = db.one('SELECT * FROM orders WHERE ref=?', text(input.ref, 20))
  check(row && row.version === input.version && pending(db, row.id), 'Adresse déjà vérifiée ou commande modifiée.', 409)
  const review = db.one('SELECT * FROM email_review WHERE sale=?', row.id)
  const recipient = JSON.parse(row.contact).contactEmail
  check(input.confirmed === true && input.recipient === recipient && review.recipient === recipient,
    'Vérifiez la nouvelle adresse avant de confirmer.', 409)
  // Hold any subsequent messages queued before manual verification, including recovery requests.
  for (const msg of db.all(`SELECT m.id FROM mail m JOIN delivery d ON d.id=m.id
    WHERE m.sale=? AND m.kind IN ${customerKinds} AND d.sent IS NULL`, row.id))
    hold(db, msg.id, 'Adresse en attente de vérification')
  const regenerate = db.one('SELECT regenerate FROM email_review WHERE sale=?', row.id).regenerate
  db.run('UPDATE email_review SET verified=?,actor=? WHERE sale=?', db.now(), user.name, row.id)
  if (regenerate) {
    const kind = row.payment === 'paid' ? 'paid' : 'created'
    const subject = row.cancelled ? 'Mise à jour de votre commande' : kind === 'paid' ? 'Paiement reçu' : 'Commande enregistrée'
    const link = 'https://shop.recytech.me/#suivi/' + encodeURIComponent(row.ref)
    db.run("INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(?,'notice',?,?,?,?)",
      row.id, db.now(), recipient, subject + ' · ' + row.ref,
      'Votre commande ' + row.ref + ' a été mise à jour. Consultez le suivi : ' + link)
    if (!row.cancelled) require('./notifications.cjs').notice(db, row.id, kind, false)
  }
  db.run('UPDATE orders SET version=version+1 WHERE id=?', row.id)
  db.event(user.name, 'confirm-contact-email', row.id)
}

module.exports = { prepare, pending, contactChanged, maySend, confirm }
