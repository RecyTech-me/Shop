const { test } = require('node:test'),
  assert = require('node:assert/strict')
const { database } = require('../db.cjs')
const { catalog, quote } = require('../catalog.cjs')
const { create, expire, customer, read } = require('../orders.cjs')
const { operate, stock } = require('../admin.cjs')
const { Worker } = require('node:worker_threads')
const fs = require('node:fs'),
  path = require('node:path'),
  os = require('node:os')

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'shop-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  return path.join(dir, 'local.sqlite')
}
const line = (product, quantity = 1, variant = 'base', accessory = false) => ({
  product,
  variant,
  quantity,
  accessory,
})
const cart = () => ({
  lines: [line('hp240c')],
  method: 'card',
  pickup: true,
  expected: 3500,
  key: crypto.randomUUID(),
  contact: { firstName: 'Test', lastName: 'Local', contactEmail: 'a@example.org' },
})
const available = (db, slug) => catalog(db).get(slug).variants[0].stock
test('two independent processes of execution compete for the last unit', async (t) => {
  const file = temp(t)
  database(file).close()
  const gate = new SharedArrayBuffer(4)
  const workers = ['left', 'right'].map(
    (owner) =>
      new Worker(
        `
 const {workerData:d,parentPort}=require('node:worker_threads')
 const db=require(d.db).database(d.file)
 const create=require(d.orders).create
 const gate=new Int32Array(d.gate)
 parentPort.postMessage('ready')
 Atomics.wait(gate,0,0,5000)
 try{db.transaction(()=>create(db,d.owner,d.input));parentPort.postMessage(201)}
 catch(e){parentPort.postMessage(e.status||e.message)}
 finally{db.close()}
 `,
        {
          eval: true,
          workerData: {
            file,
            owner,
            input: cart(),
            gate,
            db: require.resolve('../db.cjs'),
            orders: require.resolve('../orders.cjs'),
          },
        },
      ),
  )
  const next = (w) =>
    new Promise((r, j) => {
      w.once('message', r)
      w.once('error', j)
    })
  await Promise.all(workers.map(next))
  const results = Promise.all(workers.map(next))
  Atomics.store(new Int32Array(gate), 0, 1)
  Atomics.notify(new Int32Array(gate), 0)
  assert.deepEqual((await results).sort(), [201, 409])
  const db = database(file)
  assert.equal(db.one('SELECT count(*) n FROM orders').n, 1)
  assert.equal(db.one('SELECT count(*) n FROM allocations').n, 1)
  assert.equal(available(db, 'hp240c'), 0)
  assert.equal(db.one('PRAGMA integrity_check').integrity_check, 'ok')
  db.close()
})
test('bundle, snapshots, sums, retries and rollback', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const input = { ...cart(), lines: [line('noel'), line('p2417h', 2)], expected: 17000 }
  const save = () => db.transaction(() => create(db, 'a', input))
  assert.throws(save, /insuffisant/)
  assert.equal(available(db, 'p2417h'), 2)
  input.lines = [line('noel')]
  input.expected = 1
  assert.throws(save, /prix/)
  input.expected = 8000
  const record = save()
  assert.equal(save().ref, record.ref)
  assert.equal(available(db, 'noel'), 1)
  assert.equal(available(db, 'p2417h'), 1)
  assert.equal(db.one('SELECT count(*) n FROM allocations').n, 4)
  assert.throws(
    () => db.transaction(() => create(db, 'a', { ...input, expected: 9000 })),
    /différente/,
  )
  db.run('UPDATE variants SET cents=300')
  assert.equal(read(db, db.one('SELECT * FROM orders')).lines[0].unit, 80)
  db.transaction(() =>
    customer(db, db.one('SELECT * FROM orders'), { action: 'cancelOrder', version: 1 }),
  )
  assert.equal(available(db, 'noel'), 2)
})
test('prices, multi-parcel delivery, payment discounts and eligible items', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const q = (x) => quote(db, { ...cart(), ...x })
  assert.equal(q({ lines: [line('p2417h', 2, 'base', true)], pickup: false }).total, 11600)
  assert.equal(q({ method: 'bitcoin', code: 'RECY10' }).total, 2835)
  assert.equal(q({ method: 'cash', code: 'RECY10' }).total, 2835)
  assert.equal(q({ lines: [line('optiplex7060', 8, '8')], pickup: false }).fee, 4200)
  assert.throws(() => q({ lines: [line('p2016')], code: 'ECRAN5' }))
  assert.throws(() => q({ lines: [line('optiplex7060', 1, '16', true)] }))
  assert.throws(() => q({ method: 'cash', pickup: false }))
  assert.throws(() => q({ lines: [line('keyboard', -1)] }))
  assert.throws(() => q({ lines: [line('keyboard'), line('keyboard')] }))
  assert.throws(() => q({ lines: [line('keyboard', 2.5)] }))
})
test('deadlines and payment retry without new allocation', (t) => {
  let now = Date.now()
  const db = database(':memory:', () => now)
  t.after(() => db.close())
  const row = () => db.one('SELECT * FROM orders')
  const { ref } = db.transaction(() => create(db, 'browser', cart()))
  const act = (action, extra = {}) =>
    db.transaction(() => customer(db, row(), { action, version: row().version, ...extra }))
  assert.throws(() => act('resolvePayment', { method: 'cash' }))
  db.transaction(() => operate(db, 'admin', { action: 'failed', ref, version: 1 }))
  act('resolvePayment', { method: 'transfer' })
  assert.equal(row().expires - now, 7 * 86400000)
  assert.equal(db.one('SELECT count(*) n FROM attempts').n, 2)
  assert.equal(db.one('SELECT count(*) n FROM allocations').n, 1)
  now += 3600000
  db.transaction(() => expire(db))
  assert.equal(available(db, 'hp240c'), 0)
  now += 7 * 86400000
  db.transaction(() => expire(db))
  assert.equal(available(db, 'hp240c'), 1)
  db.transaction(() => create(db, 'b', cart()))
  now += 3600000
  db.transaction(() => expire(db))
  assert.equal(available(db, 'hp240c'), 1)
})
test('paid cancellation and external refund, immutable preparation, SAV, serial uniqueness', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const row = () => db.one('SELECT * FROM orders ORDER BY id DESC LIMIT 1')
  const act = (action) =>
    db.transaction(() => operate(db, 'admin', { ref: row().ref, version: row().version, action }))
  const edit = (action, extra = {}) =>
    db.transaction(() => customer(db, row(), { version: row().version, action, ...extra }))
  db.transaction(() => create(db, 'b', cart()))
  assert.throws(() => act('advance'))
  act('paid')
  edit('cancelOrder')
  assert.equal(row().payment, 'paid')
  act('refund')
  assert.equal(row().payment, 'refunded')
  assert.throws(() => act('refund'))
  db.transaction(() => create(db, 'c', cart()))
  act('paid')
  act('advance')
  assert.throws(() => edit('cancelOrder'))
  assert.throws(() => edit('editContact', { fields: { firstName: 'x' } }))
  act('advance')
  act('advance')
  edit('askWarranty', { index: 0, reason: 'Dalle' })
  assert.throws(() => edit('askWarranty', { index: 0, reason: 'Dalle' }))
  assert.equal(available(db, 'hp240c'), 0)
  const variant = catalog(db).get('hp240c').vid
  stock(db, 'admin', { variant, serial: 'ABC' })
  assert.throws(() => stock(db, 'admin', { variant, serial: 'abc' }))
  assert.throws(() => stock(db, 'admin', { variant }))
})
test('online snapshot reopens with the same orders and allocated units', async (t) => {
  const source = temp(t),
    target = temp(t)
  const db = database(source)
  t.after(() => db.close())
  const saved = db.transaction(() => create(db, 'a', cart()))
  const { snapshot } = require('../backup.cjs')
  assert.equal((await snapshot(source, target)).cents, 3500)
  await assert.rejects(snapshot(source, target), { code: 'EEXIST' })
  const copy = database(target)
  t.after(() => copy.close())
  assert.equal(read(copy, copy.one('SELECT * FROM orders')).ref, saved.ref)
  assert.equal(available(copy, 'hp240c'), 0)
})
test('drafts, concurrent edits, bundle visibility and purchased snapshots', (t) => {
  const { productList, saveProduct } = require('../products.cjs')
  const db = database(temp(t))
  t.after(() => db.close())
  const save = (input) => db.transaction(() => saveProduct(db, 'admin', input))
  const load = (slug) => {
    const p = productList(db).find((row) => row.slug === slug)
    return { ...p, grams: p.variants[0].grams, published: !!p.published }
  }
  const mouse = load('mouse')
  save({ ...mouse, published: false })
  assert(!catalog(db).has('noel'))
  assert.throws(() => save(mouse), { status: 409 })
  save({ ...load('mouse'), published: true })
  assert(catalog(db).has('noel'))
  const draft = {
    slug: 'local-1',
    name: 'Modèle local',
    label: 'Test',
    description: 'Fiche',
    category: 1,
    published: false,
    grams: 1800,
    variants: [{ code: 'base', label: 'Standard', cents: 2500 }],
  }
  save(draft)
  assert.throws(() => save(draft), { status: 409 })
  const product = load(draft.slug)
  const variant = product.variants[0].id
  db.transaction(() => stock(db, 'admin', { variant, serial: 'TEST-01' }))
  const input = { ...cart(), lines: [line(draft.slug)], expected: 2500 }
  assert.throws(() => quote(db, input), { status: 409 })
  assert.throws(() => save({ ...product, variants: [...product.variants, ...product.variants] }), {
    status: 400,
  })
  save({ ...product, published: true })
  db.transaction(() => create(db, 'test', input))
  const published = load(draft.slug)
  db.transaction(() =>
    stock(db, 'admin', { variant, action: 'price', expected: 2500, cents: 5000 }),
  )
  assert.throws(() => save(published), { status: 409 })
  save({ ...load(draft.slug), published: false, name: 'Autre nom' })
  const order = read(db, db.one('SELECT * FROM orders'))
  assert.equal(order.lines[0].name, draft.name)
  assert.equal(order.totalCents, 2500)
  assert.equal(db.one("SELECT count(*) n FROM events WHERE action='create-product'").n, 1)
})

test('stock batches roll back together and active allocations prevent blocking', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const variant = catalog(db).get('hp240c').variants[0].vid
  const unit = db.one('SELECT id FROM available WHERE variant=?', variant).id
  const change = (action, extra = {}) =>
    db.transaction(() => stock(db, 'admin', { variant, unit, action, ...extra }))
  change('block')
  assert.equal(available(db, 'hp240c'), 0)
  assert.throws(() => change('block'), { status: 409 })
  assert.throws(() => db.transaction(() => create(db, 'a', cart())), { status: 409 })
  change('unblock')
  db.transaction(() => create(db, 'a', cart()))
  assert.throws(() => change('block'), { status: 409 })
  assert.throws(() => change('batch', { serials: ['ABC', 'abc'] }), { status: 409 })
  assert.throws(() => change('batch', { serials: ['ABC', ' '] }), { status: 400 })
  assert.equal(available(db, 'hp240c'), 0)
  change('batch', { serials: ['ABC', 'DEF'] })
  assert.equal(available(db, 'hp240c'), 2)
  assert.equal(db.one("SELECT count(*) n FROM events WHERE action='add-unit'").n, 2)
})

test('blocking components changes pack availability without deleting units', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const before = available(db, 'noel')
  assert(before > 0)
  const variant = catalog(db).get('noel').variants[0].parts[0].item.vid
  const units = db.all('SELECT id FROM available WHERE variant=?', variant)
  for (const action of ['block', 'unblock']) {
    db.transaction(() => {
      for (const { id } of units) stock(db, 'admin', { variant, unit: id, action })
    })
    assert.equal(available(db, 'noel'), action === 'block' ? 0 : before)
  }
})

test('featured products pin to the top of the catalog and clear cleanly on unfeature or delete', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const { productList, saveProduct } = require('../products.cjs')
  const { landing } = require('../catalog.cjs')
  const { lifecycle } = require('../product-life.cjs')
  const target = productList(db).find((p) => p.slug === 'hp240c')
  assert.notEqual([...catalog(db).keys()][0], 'hp240c')
  db.transaction(() =>
    saveProduct(db, 'admin', {
      id: target.id,
      revision: target.revision,
      name: target.name,
      label: target.label,
      description: target.description,
      grams: target.variants[0].grams,
      published: true,
      featured: true,
      variants: target.variants.map((v) => ({
        code: v.code,
        label: v.label,
        cents: v.cents,
        grams: v.grams,
      })),
    }),
  )
  assert.equal([...catalog(db).keys()][0], 'hp240c')
  assert.equal(catalog(db).get('hp240c').featured, true)
  assert.equal(landing(db, 'https://example.org')[0].featured, true)
  const updated = productList(db).find((p) => p.slug === 'hp240c')
  assert.equal(updated.featured, true)
  db.transaction(() =>
    saveProduct(db, 'admin', {
      id: updated.id,
      revision: updated.revision,
      name: updated.name,
      label: updated.label,
      description: updated.description,
      grams: updated.variants[0].grams,
      published: true,
      featured: false,
      variants: updated.variants.map((v) => ({
        code: v.code,
        label: v.label,
        cents: v.cents,
        grams: v.grams,
      })),
    }),
  )
  assert.equal(catalog(db).get('hp240c').featured, false)
  const draftId = db.transaction(() =>
    saveProduct(db, 'admin', {
      slug: 'featured-draft',
      name: 'Featured Draft',
      label: 'Draft',
      description: 'Test',
      category: 1,
      grams: 1000,
      published: false,
      featured: true,
      variants: [{ code: 'base', label: 'Standard', cents: 1500, grams: 1000 }],
    }),
  )
  const draft = productList(db).find((p) => p.id === draftId)
  assert.equal(draft.featured, true)
  db.transaction(() =>
    lifecycle(db, 'admin', { action: 'delete', id: draft.id, revision: draft.revision }),
  )
  assert.equal(db.one('SELECT 1 FROM featured_products WHERE product=?', draftId), undefined)
})

test('universal product and pack add-ons price per unit and persist snapshots', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const { productList, saveProduct } = require('../products.cjs')
  const { read } = require('../orders.cjs')
  const kb = productList(db).find((p) => p.slug === 'keyboard')
  db.transaction(() =>
    saveProduct(db, 'admin', {
      id: kb.id,
      revision: kb.revision,
      name: kb.name,
      label: kb.label,
      description: kb.description,
      grams: kb.variants[0].grams,
      published: true,
      addons: [{ label: 'Repose-poignet', cents: 100 }],
      variants: kb.variants.map((v) => ({
        code: v.code,
        label: v.label,
        cents: v.cents,
        grams: v.grams,
      })),
    }),
  )
  const pack = productList(db).find((p) => p.slug === 'noel')
  db.transaction(() =>
    saveProduct(db, 'admin', {
      id: pack.id,
      revision: pack.revision,
      name: pack.name,
      label: pack.label,
      description: pack.description,
      grams: 0,
      published: true,
      parts: pack.parts,
      addons: [
        { label: 'Câble vidéo', cents: 500 },
        { label: 'Repose-poignet', cents: 100 },
      ],
      variants: pack.variants.map((v) => ({
        code: v.code,
        label: v.label,
        cents: v.cents,
        grams: 0,
      })),
    }),
  )
  assert.deepEqual(catalog(db).get('keyboard').addons, [{ label: 'Repose-poignet', cents: 100 }])
  assert.equal(catalog(db).get('noel').addons.length, 2)
  const order = db.transaction(() =>
    create(db, 'alice', {
      lines: [
        { product: 'keyboard', variant: 'base', quantity: 2, addons: ['Repose-poignet'] },
        {
          product: 'noel',
          variant: 'base',
          quantity: 1,
          addons: ['Câble vidéo', 'Repose-poignet'],
        },
      ],
      method: 'transfer',
      pickup: true,
      expected: (1000 + 100) * 2 + (8000 + 500 + 100),
      key: crypto.randomUUID(),
      contact: { firstName: 'Test', lastName: 'Addons', contactEmail: 'addons@example.org' },
    }),
  )
  assert.equal(order.totalCents, 10800)
  assert.deepEqual(order.lines[0].addons, [{ label: 'Repose-poignet', cents: 100 }])
  assert.deepEqual(order.lines[1].addons, [
    { label: 'Câble vidéo', cents: 500 },
    { label: 'Repose-poignet', cents: 100 },
  ])
  assert.throws(() =>
    db.transaction(() =>
      create(db, 'bob', {
        lines: [{ product: 'keyboard', variant: 'base', quantity: 1, addons: ['Inexistant'] }],
        method: 'transfer',
        pickup: true,
        expected: 1000,
        key: crypto.randomUUID(),
        contact: { firstName: 'Test', lastName: 'Bad', contactEmail: 'bad@example.org' },
      }),
    ),
  )
  const saved = read(db, db.one('SELECT * FROM orders WHERE ref=?', order.ref))
  assert.equal(saved.lines[0].addonCents, 200)
})

test('checkout recovery is owner-scoped and does not create an order', (t) => {
  const db = require('../db.cjs').database(':memory:')
  t.after(() => db.close())
  const { create, recoverCheckout } = require('../orders.cjs')
  const input = {
    key: crypto.randomUUID(), contact: { firstName: 'Test', lastName: 'Local', contactEmail: 'test@example.org' },
    lines: [{ product: 'hp240c', variant: 'base', quantity: 1 }],
    method: 'transfer', pickup: true, expected: 3500,
  }
  assert.equal(recoverCheckout(db, 'alice', input.key), null)
  const saved = db.transaction(() => create(db, 'alice', input))
  assert.equal(recoverCheckout(db, 'alice', input.key).ref, saved.ref)
  assert.equal(recoverCheckout(db, 'bob', input.key), null)
  assert.equal(db.transaction(() => create(db, 'alice', input)).ref, saved.ref)
  assert.equal(db.one('SELECT count(*) n FROM orders').n, 1)
})
