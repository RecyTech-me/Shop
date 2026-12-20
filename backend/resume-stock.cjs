// One-shot conversion on a fresh copy. A pool represents physical units only once.
const { check } = require('./db.cjs')
function resumeStock(db) {
  return db.transaction(() => {
    check(!db.one('SELECT 1 FROM orders') && !db.one('SELECT 1 FROM products WHERE published'))
    db.run(
      'CREATE TABLE reconciled(issue INTEGER PRIMARY KEY, actor TEXT NOT NULL, note TEXT NOT NULL, created INTEGER NOT NULL) STRICT',
    )
    db.run(
      'CREATE TABLE shared_stock(variant INTEGER PRIMARY KEY REFERENCES variants, pool INTEGER NOT NULL REFERENCES variants) STRICT',
    )
    db.run('CREATE TABLE cable_options(product INTEGER PRIMARY KEY REFERENCES products) STRICT')
    const share = (id, pool) => db.run('INSERT INTO shared_stock VALUES(?,?)', id, pool)
    for (const p of db.all('SELECT * FROM legacy_stock WHERE published=1')) {
      const variants = db.all(
        'SELECT v.*,l.quantity FROM variants v JOIN legacy_variants l ON l.variant=v.id WHERE product=? ORDER BY v.id',
        p.product,
      )
      const unknown = variants.filter((v) => v.quantity === null)
      const remainder = p.inventory - variants.reduce((n, v) => n + (v.quantity ?? 0), 0)
      check(
        remainder >= 0 && (!remainder || unknown.length),
        'Quantités incompatibles pour ' + p.product,
      )
      for (const v of variants) {
        const pool = v.quantity === null ? unknown[0].id : v.id
        if (v.quantity === null && unknown.length > 1) share(v.id, pool)
        const total = v.quantity ?? (pool === v.id ? remainder : 0)
        const current = db.one('SELECT count(*) n FROM units WHERE variant=?', v.id).n
        check(current <= total)
        for (let i = current; i < total; i++)
          db.run(
            "INSERT INTO units(variant,identifier,kind) VALUES(?,?,'internal')",
            v.id,
            'PROV-' + p.product + '-' + pool + '-' + (i + 1),
          )
        db.run('UPDATE units SET blocked=0 WHERE variant=?', v.id)
      }
      const configs = JSON.parse(p.configurations)
      if (
        configs.length &&
        configs.every((c) => c.selections.length === 1 && c.selections[0].name === 'Câble vidéo')
      ) {
        const base = variants[0],
          withCable = configs.find((c) => c.selections[0].value === 'Avec'),
          without = configs.find((c) => c.selections[0].value === 'Sans')
        check(
          variants.length === 1 &&
            withCable &&
            without &&
            without.quantity === null &&
            [null, 0].includes(withCable.quantity),
        )
        db.run('INSERT INTO cable_options VALUES(?)', p.product)
        db.run(
          "UPDATE variants SET label='Sans câble vidéo',cents=? WHERE id=?",
          without.price_cents ?? base.cents,
          base.id,
        )
        if (withCable.quantity !== 0) {
          const id = db.run(
            "INSERT INTO variants(product,code,label,cents,grams) VALUES(?,'avec-cable','Avec câble vidéo',?,?)",
            p.product,
            withCable.price_cents ?? base.cents,
            base.grams ? base.grams + 150 : 0,
          ).lastInsertRowid
          share(id, base.id)
          share(base.id, base.id)
        }
      }
      check(
        db.one(
          'SELECT count(*) n FROM available a JOIN variants v ON a.variant=v.id WHERE v.product=?',
          p.product,
        ).n === p.inventory,
      )
      db.run('UPDATE products SET published=1 WHERE id=?', p.product)
    }
    db.event('migration', 'resume-stock', 'legacy')
  })
}
module.exports = { resumeStock }
