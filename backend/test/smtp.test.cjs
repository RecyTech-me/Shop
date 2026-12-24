const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { manage, readConfig } = require('../smtp.cjs')
const { database } = require('../db.cjs')
const { start } = require('../server.cjs')
const { once } = require('node:events')
const { randomUUID, scryptSync } = require('node:crypto')
test('SMTP settings require superadmin, verification and fresh credentials for a new relay', async (t) => {
  const folder = fs.mkdtempSync(require('node:os').tmpdir() + '/shop-mail-')
  const file = folder + '/smtp.json'
  const db = database(':memory:')
  const password = randomUUID(),
    secret = randomUUID(),
    salt = randomUUID()
  db.run(
    'CREATE TABLE staff(name TEXT PRIMARY KEY COLLATE NOCASE,role TEXT,salt TEXT,verifier TEXT,legacy INTEGER)',
  )
  db.run(
    'CREATE TABLE staff_sessions(digest TEXT PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,name TEXT REFERENCES staff)',
  )
  for (const role of ['superadmin', 'admin'])
    db.run(
      'INSERT INTO staff VALUES(?,?,?,?,1)',
      role,
      role,
      salt,
      scryptSync(password, salt, 64).toString('hex'),
    )
  const initial = {
    host: 'relay.example.org',
    port: 587,
    tls: 'STARTTLS',
    user: 'shop',
    password: secret,
    from: 'shop@example.org',
    revision: 'initial',
  }
  const provider = { transport: {}, from: initial.from }
  let verifications = 0,
    broken = false
  const make = (env, host) => ({
    verify: async () => {
      verifications++
      assert.equal(env.SMTP_PASSWORD, secret)
      assert.equal(host, initial.host)
      if (broken) throw Error(secret)
    },
  })
  const resolve = async () => ({ address: '93.184.216.34' })
  provider.smtp = manage(provider, initial, file, make, resolve)
  const server = start(db, 0, provider)
  await once(server, 'listening')
  t.after(() => {
    server.close()
    db.close()
    fs.rmSync(folder, { recursive: true, force: true })
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  let cookie = ''
  const request = (path, body) =>
    fetch(origin + '/api/admin/' + path, {
      method: body ? 'POST' : 'GET',
      headers: { origin, cookie, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const login = async (name) => {
    const r = await request('login', { username: name, password })
    assert.equal(r.status, 200)
    cookie = r.headers.get('set-cookie').split(';')[0]
  }
  await login('admin')
  assert.equal((await (await request('dashboard')).json()).notifications, null)
  assert.equal((await request('smtp', { action: 'test' })).status, 403)
  await login('superadmin')
  const view = await (await request('dashboard')).json()
  assert(!JSON.stringify(view).includes(secret))
  const input = {
    ...view.notifications.smtp,
    password: '',
    action: 'test',
    from: 'new@example.org',
  }
  assert.equal((await request('smtp', input)).status, 200)
  assert(!fs.existsSync(file))
  assert.equal((await request('smtp', { ...input, host: 'other.example.org' })).status, 400)
  broken = true
  const failure = await request('smtp', { ...input, action: 'save' })
  assert.equal(failure.status, 422)
  assert(!(await failure.text()).includes(secret))
  assert(!fs.existsSync(file))
  broken = false
  const saved = await request('smtp', { ...input, action: 'save' })
  assert.equal(saved.status, 200)
  assert(!(await saved.text()).includes(secret))
  assert.equal(provider.from, input.from)
  assert.equal(readConfig({}, file).from, input.from)
  assert.equal(fs.statSync(file).mode & 0o777, 0o600)
  assert.equal((await request('smtp', input)).status, 409)
  assert.equal(verifications, 3)
  assert.equal(db.one('SELECT count(*) n FROM mail').n, 0)
})
