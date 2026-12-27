// Explicit, offline step. The ordinary migration report never includes password verifiers.
const { DatabaseSync } = require('node:sqlite')
const { promisify } = require('node:util')
const { scrypt, timingSafeEqual } = require('node:crypto')
const { check, digest } = require('./db.cjs')
const { token, derive } = require('./account.cjs')

function importStaff(db, file) {
  const source = new DatabaseSync(file, { readOnly: true, allowExtension: false })
  try {
    source.exec('PRAGMA trusted_schema=OFF; BEGIN')
    return db.transaction(() => {
      check(!db.one('SELECT 1 FROM accounts') && !db.one('SELECT 1 FROM sessions'))
      db.run(`CREATE TABLE staff(name TEXT PRIMARY KEY COLLATE NOCASE, role TEXT NOT NULL CHECK(role IN ('admin','superadmin')),
        salt TEXT NOT NULL, verifier TEXT NOT NULL, legacy INTEGER NOT NULL DEFAULT 1) STRICT`)
      db.run(
        'CREATE TABLE staff_sessions(digest TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,name TEXT NOT NULL REFERENCES staff) STRICT',
      )
      for (const row of source
        .prepare('SELECT id,username,role,password_hash FROM admins')
        .iterate()) {
        const saved = db.one(
          "SELECT data FROM legacy_records WHERE kind='admins' AND id=?",
          String(row.id),
        )
        check(
          saved &&
            JSON.parse(saved.data).username === row.username &&
            JSON.parse(saved.data).role === row.role,
        )
        check(
          /^[a-f0-9]{32}:[a-f0-9]{128}$/.test(row.password_hash),
          'Format de compte non reconnu.',
        )
        db.run(
          'INSERT INTO staff(name,role,salt,verifier) VALUES(?,?,?,?)',
          row.username,
          row.role,
          ...row.password_hash.split(':'),
        )
      }
      check(db.one("SELECT 1 FROM staff WHERE role='superadmin'"))
      const count = db.one('SELECT count(*) n FROM staff').n
      check(count === db.one("SELECT count(*) n FROM legacy_records WHERE kind='admins'").n)
      return count
    })
  } finally {
    source.close()
  }
}

async function authenticate(db, name, password) {
  check(
    typeof name === 'string' &&
      name.length <= 256 &&
      typeof password === 'string' &&
      password.length <= 512,
  )
  const user = db.one('SELECT * FROM staff WHERE name=?', name.trim())
  const hash =
    user?.legacy === 0
      ? await derive(password, user.salt)
      : await promisify(scrypt)(password, user?.salt || token(), 64)
  check(
    user && timingSafeEqual(hash, Buffer.from(user.verifier, 'hex')),
    'Identifiants invalides.',
    401,
  )
  const salt = token(),
    upgraded = user.legacy && (await derive(password, salt)).toString('hex')
  const secret = token()
  db.transaction(() => {
    check(
      db.one('SELECT 1 FROM staff WHERE name=? AND verifier=?', user.name, user.verifier),
      'Compte modifié.',
      401,
    )
    if (db.one("SELECT 1 FROM sqlite_master WHERE name='staff_access'"))
      check(
        !db.one('SELECT 1 FROM staff_access WHERE name=? AND paused=1', user.name),
        'Identifiants invalides.',
        401,
      )
    if (upgraded)
      db.run('UPDATE staff SET legacy=0,salt=?,verifier=? WHERE name=?', salt, upgraded, user.name)
    db.run("INSERT INTO sessions VALUES(?,'admin',?)", digest(secret), db.now() + 7200000)
    db.run(
      'CREATE TABLE IF NOT EXISTS session_limits(digest TEXT PRIMARY KEY,absolute_expires INTEGER NOT NULL) STRICT',
    )
    db.run('INSERT OR REPLACE INTO session_limits VALUES(?,?)', digest(secret), db.now() + 43200000)
    db.run('INSERT INTO staff_sessions VALUES(?,?)', digest(secret), user.name)
    db.event(user.name, 'login', 'admin')
  })
  return secret
}
module.exports = { importStaff, authenticate }
