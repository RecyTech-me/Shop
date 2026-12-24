const { test } = require('node:test')
const assert = require('node:assert/strict')
const { database } = require('../db.cjs')
const { dashboard, stock } = require('../admin.cjs')
const { catalog, landing, quote } = require('../catalog.cjs')
const { create } = require('../orders.cjs')

test('Latitude tag assignment preserves physical units, prices and active orders', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  db.run('CREATE TABLE shared_stock(variant INTEGER PRIMARY KEY,pool INTEGER)')
  db.run('CREATE TABLE cable_options(product INTEGER PRIMARY KEY)')
  db.run('CREATE TABLE legacy_records(kind TEXT,id TEXT,data TEXT)')
  const slug = 'dell-latitude-e5550'
  const product = db.run(
    "INSERT INTO products(slug,name,label,description,category,pack) VALUES(?, 'Latitude','Test','Test',1,0)",
    slug,
  ).lastInsertRowid
  const [a, b, sold] = ['Bon', 'Moyen', 'Mauvais'].map(
    (state, i) =>
      db.run(
        'INSERT INTO variants(product,code,label,cents,grams) VALUES(?,?,?,?,2140)',
        product,
        ['legacy-1', 'legacy-2', 'legacy-7'][i],
        'État : ' + state + ' · Santé de la batterie : Excellente · Stockage : 500 Go HDD',
        [5000, 4000, 2000][i],
      ).lastInsertRowid,
  )
  db.run(
    "INSERT INTO legacy_records VALUES ('products',?,?)",
    String(product),
    JSON.stringify({
      admin_notes:
        '1.\nService Tag: TAG0001\nBattery Health: Excelent\nPrimary Hard Drive: 500 GB HDD\nEtat : Bon\n2.\nService Tag: TAG0002\nBattery: Excelent\nPrimary Hard Drive: 500 GB HDD\nEtat: Mauvais',
    }),
  )
  db.run('INSERT INTO shared_stock VALUES(?,?),(?,?)', a, a, b, a)
  const other = db.one('SELECT id FROM variants WHERE product<>? LIMIT 1', product).id
  db.run('INSERT INTO shared_stock VALUES(?,?)', other, other)
  const units = [1, 2, 3].map(
    (i) =>
      db.run("INSERT INTO units(variant,identifier,kind) VALUES(?,?,'internal')", a, 'TEMP' + i)
        .lastInsertRowid,
  )
  const options = () => dashboard(db).tagOptions.find((o) => o.product === product)
  const original = options()
  assert.deepEqual(original.suggestions, [{ tag: 'TAG0001', variant: a }])
  const save = (assignments, revision = original.revision) =>
    db.transaction(() =>
      stock(db, 'admin', { action: 'assign-tags', product, assignments, revision }),
    )
  const rows = units.map((unit, i) => ({ unit, tag: 'tag000' + (i + 1), variant: i ? b : a }))
  assert.throws(() => save(rows.slice(1)), /chaque exemplaire/)
  assert.throws(() => save([...rows, rows[0]]), /invalide/)
  for (const change of [
    { variant: sold },
    { variant: other },
    { tag: 'TAG0002' },
    { tag: '' },
    { unit: 0 },
  ])
    assert.throws(() => save([{ ...rows[0], ...change }, ...rows.slice(1)]))
  assert.equal(db.one('SELECT count(*) n FROM shared_stock').n, 3)
  assert.equal(db.one('SELECT count(*) n FROM units WHERE variant=?', a).n, 3)
  save(rows)
  assert.throws(() => save(rows), /changé/)
  assert.equal(db.one('SELECT count(*) n FROM shared_stock').n, 1)
  assert.equal(db.one('SELECT pool FROM shared_stock').pool, other)
  const counts = () =>
    catalog(db)
      .get(slug)
      .variants.map((v) => v.stock)
  assert.deepEqual(counts(), [1, 2, 0])
  const list = landing(db, 'https://example.org')
  assert(!JSON.stringify(list).includes('TAG000'))
  assert.equal(list.find((x) => x.slug === slug).price, '40.00')
  const order = {
    method: 'transfer',
    pickup: true,
    key: crypto.randomUUID(),
    expected: 8000,
    contact: { firstName: 'Test', lastName: 'Test', contactEmail: 'test@example.org' },
    lines: [{ product: slug, variant: 'legacy-2', accessory: false, quantity: 2 }],
  }
  assert.equal(quote(db, order).total, 8000)
  db.transaction(() => create(db, 'test', order))
  assert.deepEqual(counts(), [1, 0, 0])
  assert.throws(
    () => save([{ ...rows[1], tag: 'TAG0002', variant: a }], options().revision),
    /commande/,
  )
  save([{ ...rows[0], tag: 'TAG0001', variant: b }], options().revision)
  assert.deepEqual(counts(), [0, 1, 0])
  assert.equal(db.one('SELECT count(*) n FROM units WHERE variant=?', b).n, 3)
})

test('legacy tag proposals flag sales and off-site notes, without exposing notes or reusing tags', (t) => {
  const db = database(':memory:')
  t.after(() => db.close())
  const { tagOptions } = require('../service-tags.cjs')
  const product = db.run(
    "INSERT INTO products(slug,name,label,description,category,pack) VALUES('latitude-test','Latitude','Test','Test',1,0)",
  ).lastInsertRowid
  const label = 'État : Bon · Santé de la batterie : Excellente · Stockage : 500 Go HDD'
  const variant = db.run(
    "INSERT INTO variants(product,code,label,cents,grams) VALUES(?,'test',?,4000,2000)",
    product,
    label,
  ).lastInsertRowid
  db.run('CREATE TABLE legacy_records(kind TEXT,id TEXT,data TEXT)')
  db.run('CREATE TABLE legacy_orders(id INTEGER,status TEXT)')
  db.run('CREATE TABLE shared_stock(variant INTEGER,pool INTEGER)')
  db.run('INSERT INTO shared_stock VALUES(?,?)', variant, variant)
  db.run("INSERT INTO units(variant,kind,identifier) VALUES(?,'serial','TAG0003')", variant)
  const notes = ['TAG0001', 'TAG0002', 'TAG0003', 'TAG0004', 'TAG0004']
    .map((tag, i) =>
      [
        i + 1 + '.',
        'Service Tag: ' + tag,
        'Battery: Excellent',
        'Primary Hard Drive: 500 GB HDD',
        'Etat: Bon',
        i === 0 ? 'Note : Chez une personne' : '',
      ].join('\n'),
    )
    .join('\n')
  db.run(
    "INSERT INTO legacy_records VALUES ('products',?,?)",
    String(product),
    JSON.stringify({ admin_notes: notes }),
  )
  const selected_options = label.split(' · ').map((pair) => {
    const [name, value] = pair.split(' : ')
    return { name, value }
  })
  for (const [id, status, tags] of [
    [1, 'completed', ['TAG0002']],
    [2, 'cancelled', ['TAG0004']],
    [3, 'completed', []],
  ]) {
    db.run('INSERT INTO legacy_orders VALUES(?,?)', id, status)
    db.run(
      "INSERT INTO legacy_records VALUES ('orders',?,?)",
      String(id),
      JSON.stringify({
        items_json: JSON.stringify([{ product_id: product, service_tags: tags, selected_options }]),
      }),
    )
  }
  assert.deepEqual(tagOptions(db, product).suggestions, [
    { tag: 'TAG0004', variant, checkSale: true },
    { tag: 'TAG0001', variant, offsite: true, checkSale: true },
  ])
  assert.equal(db.one('SELECT count(*) n FROM units WHERE variant=?', variant).n, 1)
})
