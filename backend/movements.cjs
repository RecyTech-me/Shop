const { check } = require('./db.cjs')
const { text } = require('./orders.cjs')
const { prepare, retire } = require('./after-sales.cjs')

function move(db, actor, input) {
  prepare(db)
  const { operation, variant, units } = input
  check(
    ['serial', 'transfer', 'exit', 'hold', 'free'].includes(operation) &&
      Array.isArray(units) &&
      units.length &&
      units.length <= 100,
  )
  const reason = text(input.reason || '', 120, false),
    notes = text(input.notes || '', 160, false)
  if (['hold', 'exit'].includes(operation))
    check(reason && (reason !== 'Autre' || notes), 'Motif requis.')
  const description = [reason, notes].filter(Boolean).join(' · ')
  const pool = (v) =>
    db.one("SELECT 1 FROM sqlite_master WHERE name='shared_stock'") &&
    db.one('SELECT 1 FROM shared_stock WHERE variant=?', v)
  check(!pool(variant), 'Répartissez d’abord le stock partagé.')
  const source = db.one(
    'SELECT p.slug,v.* FROM variants v JOIN products p ON p.id=v.product WHERE v.id=? AND NOT p.pack',
    variant,
  )
  check(source)
  for (const entry of units) {
    check(Number.isSafeInteger(entry?.id))
    if (db.one("SELECT 1 FROM sqlite_master WHERE name='rental_slots'")) check(!db.one("SELECT 1 FROM rental_slots WHERE unit=? AND state!='done'",entry.id), "Matériel réservé en location.")
    const u = db.one(
      'SELECT * FROM units WHERE id=? AND variant=? AND NOT EXISTS(SELECT 1 FROM allocations WHERE unit=units.id AND released IS NULL) AND NOT EXISTS(SELECT 1 FROM retired_units WHERE unit=units.id)',
      entry.id,
      variant,
    )
    check(
      u && u.identifier === entry.identifier && u.blocked === entry.blocked,
      'Exemplaire modifié ou indisponible.',
      409,
    )
    let detail = description
    if (operation === 'serial') {
      const serial = text(input.serial, 100).toUpperCase()
      check(
        units.length === 1 &&
          !serial.startsWith('INT-') &&
          !db.one('SELECT 1 FROM units WHERE identifier=? AND id<>?', serial, u.id),
        'Numéro déjà utilisé ou réservé.',
      )
      db.run("UPDATE units SET identifier=?,kind='serial' WHERE id=?", serial, u.id)
      detail = [u.identifier + ' → ' + serial, notes].join(' ')
    } else if (operation === 'transfer') {
      const target = db.one(
        'SELECT * FROM variants WHERE id=? AND product=?',
        input.target,
        source.product,
      )
      check(
        target &&
          target.id !== variant &&
          !pool(target.id) &&
          !(
            db.one("SELECT 1 FROM sqlite_master WHERE name='archived_options'") &&
            db.one('SELECT 1 FROM archived_options WHERE variant=?', target.id)
          ) &&
          !(source.slug === 'dell-latitude-e5550' && target.code === 'legacy-7'),
        'Configuration indisponible.',
      )
      db.run('UPDATE units SET variant=? WHERE id=?', target.id, u.id)
      detail = [source.label + ' → ' + target.label, notes].join(' ')
    } else if (operation === 'exit') retire(db, u.id, description)
    else {
      check(u.blocked === Number(operation === 'free'))
      db.run('UPDATE units SET blocked=? WHERE id=?', Number(operation === 'hold'), u.id)
    }
    db.event(actor, 'move-unit', [u.identifier, operation, detail].filter(Boolean).join(' · '))
  }
  if (operation === 'transfer') require('./options.cjs').pruneEmptyVariant(db, variant)
}
module.exports = { move }
