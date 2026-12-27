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
test('archiving a pending checkout preserves its mapping and allocation history', async (t) => {
  const { db, ref, event } = fixture(t)
  await checkout(db, provider, 'alice', ref)
  const { deleteUnpaidOrder } = require('../admin.cjs')
  db.transaction(() =>
    deleteUnpaidOrder(db, { name: 'admin', role: 'superadmin' }, { ref, version: 1 }),
  )
  assert.equal(db.one('SELECT session FROM checkout').session, 'cs_test')
  assert.equal(db.one('SELECT state FROM attempts').state, 'closed')
  assert.equal(db.one('SELECT count(*) n FROM allocations WHERE released IS NULL').n, 0)
  event('archived-late')
  event('archived-late')
  assert.equal(db.one('SELECT decision FROM stripe_events').decision, 'review')
  assert.equal(db.one('SELECT count(*) n FROM stripe_events').n, 1)
  assert.equal(db.one('SELECT count(*) n FROM allocations WHERE released IS NULL').n, 0)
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

test('Gateway redirects legacy pages and only delegates webhooks/static', (t) => {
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
  assert.equal(gate({ method: 'POST', url: '/webhooks/stripe' }, res), true)
  assert.deepEqual(hits, ['/webhooks/stripe'])
})
test('Association documents render in shop style and require admin session', (t) => {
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
  const pdf = run(
    '/association-documents/committee/' + encodeURIComponent('pv-comité-04.04.2025.pdf'),
    true,
  )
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
  const service = bitcoin.configure(
    { SATTLEME_INTEGRATION_KEY: 'sattleme_ck_test123' },
    provider.origin,
  )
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

test('cancelled online payments have an audited external refund resolution', async (t) => {
  const { db, ref, event } = fixture(t)
  const { customer, read } = require('../orders.cjs')
  const { resolve } = require('../payment-resolution.cjs')
  const admin = { name: 'finance', role: 'superadmin' }
  const row = () => db.one('SELECT * FROM orders WHERE ref=?', ref)
  await checkout(db, provider, 'alice', ref)
  event('paid-before-cancel')
  db.transaction(() => customer(db, row(), { action: 'cancelOrder', version: row().version }))
  const attempt = read(db, row(), true).paymentCases[0].attempt
  const input = { ref, attempt, outcome: 'refunded', cents: 3500, reference: 'external-refund-1', confirmed: true, version: row().version }
  assert.throws(() => db.transaction(() => resolve(db, { name:'staff', role:'admin' }, input)), /superadmin/)
  assert.throws(() => db.transaction(() => resolve(db, admin, { ...input, cents: 3499 })))
  db.transaction(() => resolve(db, admin, input))
  assert.equal(row().payment, 'refunded')
  assert.throws(() => db.transaction(() => resolve(db, admin, { ...input, version: row().version })))
  event('duplicate-after-refund')
  const result = read(db, row())
  assert.deepEqual(result.paymentCases, [{ method: 'card', status: 'refunded', cents: 3500 }])
  assert.equal(db.one('SELECT count(*) n FROM payment_resolutions').n, 1)
})

test('verified late settlement is refundable exactly once without stock reallocation', async (t) => {
  const { db, ref, event, tick } = fixture(t)
  const { resolve } = require('../payment-resolution.cjs')
  const { read } = require('../orders.cjs')
  const row = () => db.one('SELECT * FROM orders WHERE ref=?', ref)
  await checkout(db, provider, 'alice', ref)
  tick(3600001)
  db.transaction(() => expire(db))
  event('late-refund')
  assert.equal(read(db, row()).paymentCases[0].status, 'refund-due')
  const attempt = read(db, row(), true).paymentCases[0].attempt
  const input = { ref, attempt, outcome:'refunded', cents:3500, reference:'external-late-refund', confirmed:true, version:row().version }
  const admin = { name: 'finance', role: 'superadmin' }
  assert.throws(() => db.transaction(() => resolve(db, admin, { ...input, outcome:'no-funds', cents:0 })))
  db.transaction(() => resolve(db, admin, input))
  event('late-refund-replay')
  assert.equal(row().payment, 'refunded')
  assert.equal(db.one('SELECT count(*) n FROM allocations WHERE released IS NULL').n, 0)
  assert.equal(read(db, row()).paymentCases[0].status, 'refunded')
  assert.equal(db.one('SELECT count(*) n FROM payment_resolutions').n, 1)
})

test('contact changes quarantine pending notices and regenerate only after explicit verification', async (t) => {
  const { db, ref, tick } = fixture(t)
  const { customer, read } = require('../orders.cjs')
  const { confirm } = require('../mail-safety.cjs')
  const row = () => db.one('SELECT * FROM orders WHERE ref=?', ref)
  tick(Date.now() - db.now())
  db.transaction(() => customer(db, row(), { action:'editContact', version:row().version, fields:{contactEmail:'corrected@example.org'} }))
  assert.equal(read(db, row()).emailVerificationPending, true)
  assert.equal(db.one('SELECT count(*) n FROM mail_holds').n, 1)
  const sent = []
  const service = { ...provider, transport: { sendMail: async (m) => { sent.push(m); return {accepted:[m.to]} } } }
  await sendNext(db, service)
  assert.equal(sent.length, 0)
  const input = { ref, version:row().version, recipient:'corrected@example.org', confirmed:true }
  assert.throws(() => db.transaction(() => confirm(db, {role:'admin',name:'staff'}, input)), /superadmin/)
  db.transaction(() => confirm(db, {role:'superadmin',name:'finance'}, input))
  assert.equal(read(db, row()).emailVerificationPending, false)
  await sendNext(db, service)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].to.address, 'corrected@example.org')
  assert.equal(db.one('SELECT recipient FROM mail ORDER BY id LIMIT 1').recipient, 'test@example.org')
})

test('a contact change revokes a leased job before it reaches SMTP', async (t) => {
  const { db, ref, tick } = fixture(t)
  tick(Date.now() - db.now())
  const { customer } = require('../orders.cjs')
  const files = require('../order-files.cjs')
  const original = files.files
  let release, started
  const gate = new Promise((resolve) => { release = resolve })
  const leased = new Promise((resolve) => { started = resolve })
  files.files = async () => { started(); await gate; return [] }
  let sends = 0
  const sending = sendNext(db, { ...provider, transport: { sendMail: async () => { sends++; return { accepted:['old'] } } } })
  try {
    await leased
    const row = db.one('SELECT * FROM orders WHERE ref=?', ref)
    db.transaction(() => customer(db, row, { action:'editContact', version:row.version, fields:{contactEmail:'new@example.org'} }))
  } finally {
    release()
    await sending
    files.files = original
  }
  assert.equal(sends, 0)
  assert.equal(db.one('SELECT due FROM delivery').due, null)
})

test('in-flight SMTP prevents a contact correction until the send resolves; retries are quarantined', async (t) => {
  const { db, ref, tick } = fixture(t)
  tick(Date.now() - db.now())
  const { customer } = require('../orders.cjs')
  let fail, started
  const gate = new Promise((resolve,reject) => { fail = reject })
  const active = new Promise((resolve) => { started = resolve })
  const sending = sendNext(db, { ...provider, transport: { sendMail: async () => { started(); return gate } } })
  const rejected = assert.rejects(sending, /offline/)
  await active
  const edit = () => {
    const row = db.one('SELECT * FROM orders WHERE ref=?', ref)
    db.transaction(() => customer(db, row, { action:'editContact', version:row.version, fields:{contactEmail:'new@example.org'} }))
  }
  try {
    assert.throws(edit, /envoi est déjà en cours/)
  } finally {
    fail(Error('offline'))
    await rejected
  }
  edit()
  tick(310000)
  let sends = 0
  await sendNext(db, { ...provider, transport: { sendMail: async () => { sends++; return {accepted:['old']} } } })
  assert.equal(sends, 0)
  assert.equal(db.one('SELECT count(*) n FROM mail_holds').n, 1)
})
