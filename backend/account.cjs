const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto')
const { promisify } = require('node:util')
const { check, database, digest } = require('./db.cjs')
const token = () => randomBytes(32).toString('base64url')
const derive = (password, salt) =>
  promisify(scrypt)(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 })

async function configure(db, password) {
  check(
    typeof password === 'string' && password.length >= 14 && password.length <= 256,
    'Le mot de passe doit contenir entre 14 et 256 caractères.',
  )
  const salt = token(),
    verifier = (await derive(password, salt)).toString('hex')
  db.transaction(() => {
    db.run(
      "INSERT INTO accounts VALUES('admin',?,?) ON CONFLICT(name) DO UPDATE SET salt=excluded.salt,verifier=excluded.verifier",
      salt,
      verifier,
    )
    db.run("DELETE FROM sessions WHERE actor='admin'")
    db.event('console', 'reset-password', 'admin')
  })
}

async function login(db, password) {
  check(typeof password === 'string' && password.length <= 256)
  const account = db.one("SELECT * FROM accounts WHERE name='admin'")
  check(account, 'Compte local non configuré.', 403)
  const computed = await derive(password, account.salt)
  check(
    timingSafeEqual(computed, Buffer.from(account.verifier, 'hex')),
    'Identifiants invalides.',
    401,
  )
  const secret = token()
  db.transaction(() => {
    check(
      db.one('SELECT 1 FROM accounts WHERE verifier=?', account.verifier),
      'Session invalide.',
      401,
    )
    db.run("INSERT INTO sessions VALUES(?,'admin',?)", digest(secret), db.now() + 7200000)
    db.run(
      'CREATE TABLE IF NOT EXISTS session_limits(digest TEXT PRIMARY KEY,absolute_expires INTEGER NOT NULL) STRICT',
    )
    db.run('INSERT OR REPLACE INTO session_limits VALUES(?,?)', digest(secret), db.now() + 43200000)
    db.event('admin', 'login', 'admin')
  })
  return secret
}

function issue(db, ref, email) {
  const row = db.one('SELECT * FROM orders WHERE ref=?', ref)
  if (
    !row ||
    row.owner === 'legacy' ||
    JSON.parse(row.contact).contactEmail.toLowerCase() !== email.toLowerCase()
  )
    return
  const secret = token()
  db.run('DELETE FROM tickets WHERE sale=? OR expires<=?', row.id, db.now())
  db.run('INSERT INTO tickets VALUES(?,?,?)', digest(secret), row.id, db.now() + 900000)
  db.event('console', 'issue-ticket', row.id)
  return secret
}
module.exports = { login, token, configure, issue, derive }
if (require.main === module) {
  process.umask(0o077)
  const db = database()
  async function main() {
    if (process.argv[2] === 'link') {
      const ref = process.argv[3]
      const row = db.one('SELECT contact FROM orders WHERE ref=?', ref || '')
      check(row, 'Commande introuvable.')
      const key = db.transaction(() => issue(db, ref, JSON.parse(row.contact).contactEmail))
      console.log('http://127.0.0.1:4174/#acces/' + key)
      return
    }
    check(!process.stdin.isTTY, 'Fournissez le mot de passe sur l’entrée standard.')
    let password = ''
    process.stdin.setEncoding('utf8')
    for await (const chunk of process.stdin) password += chunk
    await configure(db, password.replace(/\r?\n$/, ''))
    console.log('Accès administrateur configuré.')
  }
  main()
    .catch((e) => {
      console.error(e.status ? e.message : 'Configuration impossible.')
      process.exitCode = 1
    })
    .finally(() => db.close())
}
