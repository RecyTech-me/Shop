const { test } = require('node:test')
const assert = require('node:assert/strict')
const { database } = require('../db.cjs')
const { create, expire } = require('../orders.cjs')
const { prepare, checkout, webhook, sendNext } = require('../providers.cjs')
const Stripe = require('stripe')
const secret = crypto.randomUUID()
const stripe = new Stripe('test-' + crypto.randomUUID())
const provider = {
  origin: 'https://example.org',
  secret,
  live: false,
  stripe: {
    webhooks: stripe.webhooks,
    checkout: {
      sessions: {
        create: async (params, options) => {
          assert.equal(params.payment_method_types, undefined)
          assert.deepEqual(params.allowed_payment_method_types, ['card'])
          assert.equal(params.line_items[0].price_data.unit_amount, 3500)
          assert.ok(options.idempotencyKey.includes(params.client_reference_id))
          return { id: 'cs_test', url: 'https://checkout.stripe.com/test' }
        },
      },
    },
  },
}
function fixture(t) {
  let now = Date.now()
  const db = database(':memory:', () => now)
  t.after(() => db.close())
  prepare(db)
  const input = {
    lines: [{ product: 'hp240c', quantity: 1, variant: 'base', accessory: false }],
    method: 'card',
    pickup: true,
    expected: 3500,
    key: crypto.randomUUID(),
    contact: { firstName: 'Test', lastName: 'Local', contactEmail: 'test@example.org' },
  }
  const { ref } = db.transaction(() => create(db, 'alice', input))
  const event = (id, amount_total = 3500) => {
    const payload = JSON.stringify({
      id,
      type: 'checkout.session.completed',
      livemode: false,
      data: {
        object: {
          mode: 'payment',
          id: 'cs_test',
          client_reference_id: ref,
          currency: 'chf',
          amount_total,
          payment_status: 'paid',
        },
      },
    })
    const signature = stripe.webhooks.generateTestHeaderString({ payload, secret })
    webhook(db, provider, Buffer.from(payload), signature)
  }
  return {
    db,
    ref,
    event,
    tick: (ms) => {
      now += ms
    },
  }
}
test('Stripe checks owner, signature, amount and idempotency', async (t) => {
  const { db, ref, event } = fixture(t)
  await assert.rejects(checkout(db, provider, 'bob', ref))
  const link = await checkout(db, provider, 'alice', ref)
  assert.deepEqual(link, await checkout(db, provider, 'alice', ref))
  assert.throws(() => webhook(db, provider, Buffer.from('{}'), 'wrong'), /Signature/)
  event('wrong', 1)
  assert.equal(db.one('SELECT payment FROM orders').payment, 'due')
  event('valid')
  event('valid')
  event('repeat')
  assert.equal(db.one('SELECT payment FROM orders').payment, 'paid')
  assert.equal(db.one("SELECT count(*) n FROM stripe_events WHERE decision='paid'").n, 1)
  assert.equal(db.one('SELECT count(*) n FROM mail').n, 2)
})
test('Stripe embedded checkout creates, reuses and settles embedded_page sessions', async (t) => {
  const { db, ref, event } = fixture(t)
  let created = 0,
    status = 'open'
  const embeddedProvider = {
    ...provider,
    publishableKey: 'pk_test_embedded',
    stripe: {
      webhooks: stripe.webhooks,
      checkout: {
        sessions: {
          create: async (params, options) => {
            created++
            assert.equal(params.ui_mode, 'embedded_page')
            assert.equal(params.redirect_on_completion, 'if_required')
            assert.equal(params.return_url, 'https://example.org/#suivi/' + ref)
            assert.equal(params.success_url, undefined)
            assert.equal(params.cancel_url, undefined)
            assert.equal(params.payment_method_types, undefined)
            assert.deepEqual(params.allowed_payment_method_types, ['card'])
            assert.equal(params.customer_email, 'test@example.org')
            assert.ok(options.idempotencyKey.includes(ref))
            return { id: 'cs_test', client_secret: 'cs_test_secret_123' }
          },
          retrieve: async (id) => {
            assert.equal(id, 'cs_test')
            return { id, status, client_secret: 'cs_test_secret_123' }
          },
        },
      },
    },
  }
  const first = await checkout(db, embeddedProvider, 'alice', ref)
  assert.deepEqual(first, { clientSecret: 'cs_test_secret_123' })
  assert.equal(db.one('SELECT url FROM checkout').url, null)
  const second = await checkout(db, embeddedProvider, 'alice', ref)
  assert.deepEqual(second, { clientSecret: 'cs_test_secret_123' })
  assert.equal(created, 1)
  status = 'complete'
  assert.deepEqual(await checkout(db, embeddedProvider, 'alice', ref), { complete: true })
  event('embedded-paid')
  assert.equal(db.one('SELECT payment FROM orders').payment, 'paid')
  const policy = require('../../front/policy.cjs')
  assert.doesNotMatch(policy(), /stripe\.com/)
  assert.match(policy(undefined, undefined, false, true, true), /https:\/\/js\.stripe\.com/)
  assert.match(policy(undefined, undefined, false, true, true), /frame-src .*stripe\.com/)
})
test('Late payments require review without reclaiming stock', async (t) => {
  const { db, ref, event, tick } = fixture(t)
  await checkout(db, provider, 'alice', ref)
  tick(3600001)
  db.transaction(() => expire(db))
  event('late')
  assert.equal(db.one('SELECT decision FROM stripe_events').decision, 'review')
  assert.equal(db.one('SELECT cancelled FROM orders').cancelled, 2)
})
test('SMTP lease, retry and recovery link', async (t) => {
  const { db, tick } = fixture(t)
  // The notice trigger uses SQLite wall time, which can cross a second during fixture setup.
  tick(Date.now() - db.now())
  const sent = []
  const service = {
    ...provider,
    transport: {
      sendMail: async (m) => {
        sent.push(m)
        return { accepted: [m.to] }
      },
    },
  }
  await assert.rejects(
    sendNext(db, {
      transport: {
        sendMail: async () => {
          throw Error('offline')
        },
      },
    }),
  )
  await sendNext(db, service)
  assert.equal(sent.length, 0)
  tick(310000)
  await Promise.all([sendNext(db, service), sendNext(db, service)])
  assert.equal(sent.length, 1)
  assert.match(sent[0].text, /Suivre ma commande/)
  assert.match(sent[0].html, /#suivi\//)
  assert.match(sent[0].html, /RecyTech/)
  db.run(
    "INSERT INTO mail(sale,kind,created,recipient,subject,body) VALUES(1,'request',?,'test@example.org','link','')",
    db.now(),
  )
  await sendNext(db, service)
  assert.match(sent[1].text, /#acces\//)
  assert.match(sent[1].html, /Accéder à ma commande/)
  assert.equal(db.one('SELECT count(*) n FROM tickets').n, 1)
})
test('proxy host, secure cookies and refusal of simulated payments', async (t) => {
  const { db, ref } = fixture(t)
  const { once } = require('node:events')
  const { request } = require('node:http')
  const { digest } = require('../db.cjs')
  const server = require('../server.cjs').start(db, 0, provider)
  await once(server, 'listening')
  t.after(() => server.close())
  function call(path, body, host = 'example.org') {
    return new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port: server.address().port,
          path,
          method: body ? 'POST' : 'GET',
          headers: {
            host,
            origin: provider.origin,
            cookie: 'rt_admin=testing',
            'content-type': 'application/json',
          },
        },
        (res) => {
          res.resume()
          res.on('end', () => resolve(res))
        },
      )
      req.on('error', reject)
      req.end(body && JSON.stringify(body))
    })
  }
  assert.equal((await call('/api/session', null, 'invalid.example')).statusCode, 403)
  const resp = await call('/api/session')
  assert.equal(resp.statusCode, 200)
  assert.match(resp.headers['set-cookie'][0], /; Secure/)
  db.run("INSERT INTO sessions VALUES(?,'admin',?)", digest('testing'), db.now() + 60000)
  const result = await call('/api/admin/order', { ref, version: 1, action: 'paid' })
  assert.equal(result.statusCode, 403)
  assert.equal(db.one('SELECT payment FROM orders').payment, 'due')
})

test('Bitcoin verifies invoice, rejects forged callbacks and never creates two invoices', async (t) => {
  const bitcoin = require('../bitcoin.cjs')
  const db = database(':memory:')
  t.after(() => db.close())
  prepare(db)
  bitcoin.prepare(db)
  const { ref } = db.transaction(() =>
    create(db, 'alice', {
      lines: [{ product: 'hp240c', quantity: 1, variant: 'base', accessory: false }],
      method: 'bitcoin',
      pickup: true,
      expected: 3150,
      key: crypto.randomUUID(),
      contact: { firstName: 'Test', lastName: 'Test', contactEmail: 'test@example.org' },
    }),
  )
  const service = bitcoin.configure(
    { SWISS_BITCOIN_PAY_API_KEY: 'test', SWISS_BITCOIN_PAY_WEBHOOK_SECRET: secret },
    provider.origin,
  )
  let count = 0
  service.createInvoice = async (o) => {
    assert.equal(o.amount_cents, 3150)
    count++
    return { id: 'invoice', checkoutUrl: 'https://example.org/pay' }
  }
  service.fetchInvoice = async (id) => ({ id, amount: 31.5, unit: 'CHF', isPaid: true })
  const link = await bitcoin.checkout(db, service, 'alice', ref)
  assert.deepEqual(await bitcoin.checkout(db, service, 'alice', ref), link)
  assert.equal(count, 1)
  const raw = Buffer.from('{"id":"invoice"}')
  await assert.rejects(bitcoin.webhook(db, service, {}, raw), /invalide/)
  for (let i = 0; i < 2; i++)
    await bitcoin.webhook(db, service, { 'x-recytech-webhook-secret': secret }, raw)
  assert.equal(db.one('SELECT payment FROM orders').payment, 'paid')
  assert.equal(db.one('SELECT count(*) n FROM mail').n, 2)
})
test('Cutover gate redirects legacy pages to V2 and only delegates webhooks/static', (t) => {
  const { db } = fixture(t)
  let open = false
  const hits = []
  const gate = require('../gateway.cjs').gateway(
    (req) => hits.push(req.url),
    () => open,
    db,
  )
  const res = {
    writeHead(status, headers = {}) {
      this.status = status
      this.headers = headers
    },
    end() {},
  }
  assert.equal(gate({ method: 'POST', url: '/api/orders' }, res), true)
  assert.equal(res.status, 503)
  open = true
  for (const [url, location] of [
    ['/politique-confidentialite', '/#politique-confidentialite'],
    ['/conditions-generales-de-vente', '/#conditions-generales-de-vente'],
    ['/remboursements-retours', '/#remboursements-retours'],
    ['/admin/login', '/admin'],
    ['/admin/orders', '/admin'],
    ['/checkout/success', '/#suivi'],
  ]) {
    assert.equal(gate({ method: 'GET', url }, res), true)
    assert.equal(res.status, 302)
    assert.equal(res.headers.Location, location)
  }
  for (const url of [
    '/api/orders',
    '/checkout',
    '/checkout/stripe/intent',
    '/admin/orders/new',
    '/admin/products/new',
  ])
    assert.equal(gate({ method: 'POST', url }, res), false)
  assert.equal(gate({ method: 'GET', url: '/association-documents/committee' }, res), false)
  for (const url of ['/webhooks/stripe', '/webhooks/swiss-bitcoin-pay'])
    assert.equal(gate({ method: 'POST', url }, res), true)
  assert.deepEqual(hits, ['/webhooks/stripe', '/webhooks/swiss-bitcoin-pay'])
})
test('Association documents render in V2 style and require V2 admin session', (t) => {
  const fs = require('node:fs')
  const os = require('node:os')
  const path = require('node:path')
  const assoc = require('../association-documents.cjs')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-docs-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  fs.mkdirSync(path.join(dir, 'committee'))
  fs.writeFileSync(path.join(dir, 'committee', 'pv-comité-04.04.2025.pdf'), '%PDF-1.4\n')
  const run = (url, admin) => {
    let status = 0,
      headers = {},
      body = null
    const handled = assoc.handle(
      { method: 'GET', url },
      {
        writeHead(s, h) {
          status = s
          headers = h
        },
        end(b) {
          body = b
        },
      },
      {},
      url,
      () => admin,
      dir,
    )
    return { handled, status, headers, body }
  }
  const anon = run('/association-documents/committee', false)
  assert.equal(anon.handled, true)
  assert.equal(anon.status, 302)
  assert.equal(anon.headers.Location, '/admin')
  const page = run('/association-documents/committee', true)
  assert.equal(page.status, 200)
  assert.match(page.body.toString(), /\/index\.css/)
  assert.match(page.body.toString(), /Documents du comité/)
  const pdf = run('/association-documents/committee/' + encodeURIComponent('pv-comité-04.04.2025.pdf'), true)
  assert.equal(pdf.status, 200)
  assert.equal(pdf.headers['Content-Type'], 'application/pdf')
  assert.equal(run('/association-documents/committee/..%2F..%2F.env', true).status, 404)
})
test('sattle.me creates checkout link, reuses open invoice and settles via polling', async (t) => {
  const bitcoin = require('../bitcoin.cjs')
  const db = database(':memory:')
  t.after(() => db.close())
  prepare(db)
  bitcoin.prepare(db)
  const { ref } = db.transaction(() =>
    create(db, 'alice', {
      lines: [{ product: 'hp240c', quantity: 1, variant: 'base', accessory: false }],
      method: 'bitcoin',
      pickup: true,
      expected: 3150,
      key: crypto.randomUUID(),
      contact: { firstName: 'Test', lastName: 'Sattle', contactEmail: 'sattle@example.org' },
    }),
  )
  const service = bitcoin.configure({ SATTLEME_INTEGRATION_KEY: 'sattleme_ck_test123' }, provider.origin)
  assert.equal(service.kind, 'sattleme')
  let created = 0,
    state = 'open'
  service.client = {
    createInvoice: async (opts) => {
      created++
      assert.equal(opts.ref, ref)
      assert.deepEqual(opts.fiat, { amount: '31.50', currency: 'CHF' })
      assert.equal(opts.checkout, true)
      assert.equal(opts.redirectUrl, provider.origin + '/#suivi/' + ref)
      return { ref, sats: '45000', checkoutUrl: 'https://sattle.me/pay#c.test' }
    },
    getStatus: async () => ({ state, method: 'lightning', preimage: '00'.repeat(32) }),
  }
  const first = await bitcoin.checkout(db, service, 'alice', ref)
  assert.deepEqual(first, { url: 'https://sattle.me/pay#c.test' })
  assert.deepEqual(await bitcoin.checkout(db, service, 'alice', ref), first)
  assert.equal(created, 1)
  await bitcoin.pollPending(db, service)
  assert.equal(db.one('SELECT payment FROM orders WHERE ref=?', ref).payment, 'due')
  state = 'paid'
  await bitcoin.pollPending(db, service)
  assert.equal(db.one('SELECT payment FROM orders WHERE ref=?', ref).payment, 'paid')
  assert.equal(db.one('SELECT state FROM sattleme_invoices WHERE ref=?', ref).state, 'paid')
})
