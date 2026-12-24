const fs = require('node:fs')
const { randomUUID } = require('node:crypto')
const { lookup } = require('node:dns/promises')
const ip = require('ipaddr.js')
const { check } = require('./db.cjs')

function readConfig(env, file) {
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : env
  return {
    host: saved.SMTP_HOST,
    port: Number(saved.SMTP_PORT),
    user: saved.SMTP_USERNAME,
    from: saved.SMTP_FROM_EMAIL,
    tls: ['true', '1'].includes(String(saved.SMTP_SECURE)) ? 'TLS' : 'STARTTLS',
    password: saved.SMTP_PASSWORD,
    revision: saved.revision || 'initial',
  }
}

function settings(c) {
  return {
    SMTP_HOST: c.host,
    SMTP_PORT: c.port,
    SMTP_USERNAME: c.user,
    SMTP_FROM_EMAIL: c.from,
    SMTP_SECURE: String(c.tls === 'TLS'),
    SMTP_PASSWORD: c.password,
  }
}

function persist(file, c) {
  const tmp = file + '.' + randomUUID()
  try {
    fs.writeFileSync(tmp, JSON.stringify({ ...settings(c), revision: c.revision }), {
      flag: 'wx',
      mode: 0o600,
      flush: true,
    })
    fs.renameSync(tmp, file)
  } finally {
    fs.rmSync(tmp, { force: true })
  }
}
// Resolve a new public relay once per connection and retain the original TLS name.
function relay(config, make, resolve = lookup) {
  async function connect() {
    const { address } = await resolve(config.host)
    check(ip.process(address).range() === 'unicast', 'Adresse SMTP non autorisée.')
    return make({ ...settings(config), SMTP_HOST: address }, config.host)
  }
  return {
    async verify() {
      return (await connect()).verify()
    },
    async sendMail(mail) {
      return (await connect()).sendMail(mail)
    },
    close() {},
  }
}

function manage(provider, initial, file, make, resolve) {
  let current = initial
  const transportFor = (c) =>
    c.revision === 'initial' ? make(settings(c)) : relay(c, make, resolve)
  if (initial.revision !== 'initial') provider.transport = transportFor(initial)
  provider.from = initial.from
  return {
    view() {
      const { host, port, user, from, tls, revision } = current
      return { host, port, user, from, tls, revision }
    },
    async change(input, authorized) {
      check(authorized(), 'Accès refusé.', 403)
      const old = current
      check(input.revision === old.revision, 'Configuration modifiée. Actualisez.', 409)
      const { host, port, user, from, tls, password, action } = input
      check(
        ['test', 'save'].includes(action) &&
          typeof host === 'string' &&
          host.length <= 253 &&
          /^[a-z0-9.-]+$/i.test(host) &&
          host.split('.').every((s) => s.length > 0 && s.length <= 63),
        'Hôte SMTP invalide.',
      )
      check(
        Number.isInteger(port) && port > 0 && port <= 65535 && ['TLS', 'STARTTLS'].includes(tls),
        'Port ou sécurité invalide.',
      )
      check(
        typeof user === 'string' &&
          user.trim() &&
          user.length <= 256 &&
          !/[\x00-\x1f]/.test(user) &&
          typeof from === 'string' &&
          from.length <= 254 &&
          /^[^\s<>,;@"\\]+@[^\s<>,;@"\\]+\.[^\s<>,;@"\\]+$/.test(from),
        'Identifiant ou adresse invalide.',
      )
      const same = host === old.host && user === old.user && port === old.port && tls === old.tls
      check(
        typeof password === 'string' && password.length <= 1024 && (password || same),
        'Saisissez le mot de passe pour changer de serveur, de port, de sécurité ou de compte.',
      )
      const next = {
        host,
        port,
        user,
        from,
        tls,
        password: password || old.password,
        revision: randomUUID(),
      }
      const transport = transportFor(next)
      try {
        await transport.verify()
      } catch {
        check(
          false,
          'Échec de connexion SMTP. Vérifiez le serveur, le port, la sécurité et les identifiants.',
          422,
        )
      }
      check(authorized(), 'Session expirée.', 401)
      check(old === current, 'Configuration modifiée. Actualisez.', 409)
      if (action === 'test') return
      persist(file, next)
      current = next
      provider.transport = transport
      provider.from = next.from
    },
  }
}
module.exports = { readConfig, manage }
