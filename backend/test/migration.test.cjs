const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { DatabaseSync } = require('node:sqlite')
const { once } = require('node:events')
const { stage } = require('../stage-legacy.cjs')
const { database } = require('../db.cjs')
const { start } = require('../server.cjs')
const { quote } = require('../catalog.cjs')

test('offline import quarantines stock and private records, preserves gallery and redemption limits', async (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'offline-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const file = path.join(folder, 'source.db')
  const old = new DatabaseSync(file)
  old.exec(`
    CREATE TABLE products(id,slug,name,category,short_description,description,inventory,published,
      currency,product_kind,price_cents,valid_configurations_json,image_url,image_gallery_json,categories_json,option_groups_json,info_rows_json);
    INSERT INTO products VALUES(5,'local','Test','Laptop','Court','Desc',2,1,'CHF','product',1000,
      '[]','/static/uploads/products/test.webp','[]','[]','[]','[]');
    CREATE TABLE orders(id,order_number,legacy_order_number,status,provider,amount_cents,currency,created_at,customer_name,customer_email,items_json,metadata_json,updated_at,provider_reference);
    INSERT INTO orders VALUES(1,'OLD',NULL,'paid','cash',1000,'CHF','date','Test','test@example.org','[]','{}','date',NULL);
    CREATE TABLE mail_outbox(id,order_id,kind,status,attempts,sent_at);
    CREATE TABLE admins(id,username,role,created_at,password_hash);
    INSERT INTO admins VALUES(1,'user','admin','date','excluded');
    CREATE TABLE settings(key,value);
    INSERT INTO settings VALUES('smtp_password','excluded');
    CREATE TABLE product_categories(product_id,position);
    CREATE TABLE site_reviews(id);
    CREATE TABLE promo_codes(id,code,discount_type,discount_value,active,minimum_order_cents,times_redeemed,max_redemptions);
    INSERT INTO promo_codes VALUES(1,'USED','percent',10,1,0,1,1);
  `)
  old.close()
  fs.mkdirSync(path.join(folder, 'medias'))
  const image = fs.readFileSync(path.resolve(__dirname, '../../front/assets/mouse.webp'))
  fs.writeFileSync(path.join(folder, 'medias/test.webp'), image)
  fs.writeFileSync(
    path.join(folder, 'poids.json'),
    JSON.stringify({ 5: { slug: 'local', g: 2100, n: 'test', url: 'local' } }),
  )
  const { dir } = stage(file)
  const db = database(path.join(dir, 'stage.sqlite'))
  const server = start(db, 0)
  await once(server, 'listening')
  t.after(async () => {
    server.close()
    await once(server, 'close')
    db.close()
  })
  const origin = 'http://127.0.0.1:' + server.address().port
  assert.equal(db.one('SELECT count(*) n FROM units WHERE blocked').n, 2)
  assert.equal(db.one('SELECT count(*) n FROM orders').n, 0)
  assert.equal(db.one('SELECT grams FROM variants').grams, 2100)
  assert.equal(db.one("SELECT count(*) n FROM legacy_records WHERE data LIKE '%excluded%'").n, 0)
  assert.equal((await fetch(origin + '/api/photos/5/0')).status, 404)
  db.run('UPDATE products SET published=1')
  db.run('UPDATE units SET blocked=0')
  const [p] = await (await fetch(origin + '/api/products')).json()
  assert.equal(p.stock_quantity, 2)
  assert.deepEqual(Buffer.from(await (await fetch(p.images[0].src)).arrayBuffer()), image)
  assert.throws(
    () =>
      quote(db, {
        pickup: true,
        method: 'cash',
        code: 'USED',
        lines: [{ product: 'local', variant: 'base', quantity: 1, accessory: false }],
      }),
    /Code indisponible/,
  )
})
