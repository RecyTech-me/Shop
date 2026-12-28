const { check } = require('./db.cjs')
const states = {
  reserved: 'À préparer',
  ready: 'Prêt',
  out: 'Chez le client',
  returned: 'À contrôler',
  repair: 'En maintenance',
  done: 'Contrôlé',
}
function tasks(s, category, g) {
  const template = s.templates[category] || {
    before: [{ name: 'Fonctionnement et accessoires', required: true }],
    after: [
      { name: 'État et accessoires', required: true },
      ...([1, 2].includes(category) ? [{ name: 'Effacement des données', required: true }] : []),
    ],
  }
  const config = g.os
    ? [g.os, g.language, 'Clavier logiciel · ' + g.keyboard, ...g.apps, g.extra].filter(Boolean)
    : []
  return {
    before: [...template.before, ...config.map((name) => ({ name, required: true }))],
    after: template.after,
  }
}
function list(db, s) {
  return db
    .all(
      `select a.*,u.identifier,u.variant,v.label variantLabel,p.category,r.status,r.body as dossier from rental_slots a join units u on u.id=a.unit join variants v on v.id=u.variant join products p on p.id=v.product join rentals r on r.id=a.rental order by a.start,a.unit`,
    )
    .map(({ body, dossier, ...a }) => {
      const d = JSON.parse(body),
        parsedDossier = JSON.parse(dossier),
        g = parsedDossier.groups[d.group]
      return {
        ...a,
        ...d,
        ref: parsedDossier.ref || 'L-' + a.rental,
        name: g.name,
        label: states[a.state],
        tasks: d.tasks || tasks(s, a.category, g),
      }
    })
}
function operate(db, s, r, x, user, today) {
  const all = list(db, s),
    items = all.filter((a) => a.rental === r.id)
  check(['confirmed', 'out', 'done'].includes(r.status))
  check(Array.isArray(x.units) && x.units.length, 'Sélectionnez les appareils concernés.')
  const selected = items.filter((a) => x.units.includes(a.unit))
  check(selected.length === x.units.length)
  const targets = {
    reserved: 'ready',
    ready: 'out',
    out: 'returned',
    returned: 'done',
    repair: 'returned',
  }
  const skipped = []
  for (const a of selected) {
    let next = targets[a.state]
    const data = JSON.parse(
      db.one('select body from rental_slots where unit=? and rental=?', a.unit, r.id).body,
    )
    data.tasks = a.tasks
    if (x.damage) {
      check(
        ['returned', 'out'].includes(a.state) && x.note?.trim(),
        'Précisez le dommage constaté.',
      )
      next = 'repair'
    }
    check(next, 'Appareil déjà contrôlé.')
    const stage = a.state === 'reserved' ? 'before' : a.state === 'returned' ? 'after' : null
    const indices = x.checked?.[a.unit] || []
    check(Array.isArray(indices))
    if (stage && !x.damage) {
      data[stage] = indices
      if (a.tasks[stage].some((t, i) => t.required && !indices.includes(String(i)))) {
        skipped.push(a.identifier)
        next = a.state
      }
    }
    if (next === 'out') {
      const nextDay = new Date(Date.parse(today) + 86400000).toISOString().slice(0, 10)
      check(
        nextDay >= r.start && today <= r.end,
        'La remise peut avoir lieu la veille ou pendant la période réservée.',
      )
      check(
        !db.one(
          "select 1 from rental_slots where unit=? and rental<>? and state in ('out','returned','repair')",
          a.unit,
          r.id,
        ),
        'Appareil encore indisponible.',
      )
      check(
        (r.paid || 0) >= r.total || r.terms === 'invoice',
        'Enregistrez le règlement avant la remise.',
      )
      check((r.balance || 0) >= r.deposit, 'Enregistrez la caution avant la remise.')
    }
    if (a.state === 'out') data.actual = today
    const note = String(x.note || '')
      .trim()
      .slice(0, 500)
    ;(data.log ??= []).push({ at: db.now(), by: user.name, state: states[next], note })
    db.run(
      'update rental_slots set state=?,body=? where unit=? and rental=?',
      next,
      JSON.stringify(data),
      a.unit,
      r.id,
    )
    a.state = next
  }
  const status = items.every((a) => a.state === 'done')
    ? 'done'
    : items.some((a) => ['out', 'returned', 'repair', 'done'].includes(a.state))
      ? 'out'
      : 'confirmed'
  return { status, skipped }
}
function reassign(db, r, x, user, free) {
  const old = db.one(
    "select * from rental_slots where rental=? and unit=? and state in ('reserved','ready')",
    r.id,
    x.unit,
  )
  check(old, 'La machine doit être encore chez RecyTech.')
  const data = JSON.parse(old.body),
    g = r.groups[data.group]
  check(free.get(g.slug)?.ids.includes(x.target), 'Ce modèle est indisponible.')
  check(
    !g.variant || free.get(g.slug).unitList.some((u) => u.id === x.target && u.variant === g.variant),
    'Choisissez un appareil de la configuration réservée.',
  )
  data.before = []
  ;(data.log ??= []).push({
    at: db.now(),
    by: user.name,
    state: 'Remplacement',
    note: 'Ancien appareil #' + x.unit,
  })
  db.run(
    "update rental_slots set unit=?,state='reserved',body=? where unit=? and rental=?",
    x.target,
    JSON.stringify(data),
    x.unit,
    r.id,
  )
}
function delays(db, s, today, mail, origin = '') {
  const warnings = [],
    fees = {}
  const items = list(db, s)
  for (const row of db.all(`SELECT id, json_extract(body,'$.ref') ref FROM rentals WHERE status='due' AND expires<=?
      AND EXISTS(SELECT 1 FROM rental_sattleme WHERE rental=rentals.id AND state='open')`, db.now()))
    warnings.push({ id: row.id, ref: row.ref || 'L-' + row.id, text: 'Échéance dépassée, confirmation Bitcoin en attente' })
  for (const row of db.all(`SELECT id, json_extract(body,'$.ref') ref, json_extract(body,'$.paid') paid FROM rentals
      WHERE status='cancelled' AND json_extract(body,'$.paid')>0`))
    warnings.push({ id: row.id, ref: row.ref || 'L-' + row.id, text: 'Paiement tardif de ' + (row.paid / 100).toFixed(2) + ' CHF à rembourser' })
  for (const row of db.all("select id,body from rentals where status='done'")) {
    const b = JSON.parse(row.body)
    if ((b.balance || 0) > 0)
      warnings.push({
        id: row.id,
        ref: b.ref || 'L-' + row.id,
        text: 'Caution de ' + (b.balance / 100).toFixed(2) + ' CHF à restituer',
      })
  }
  for (const a of items) {
    const due = a.state === 'out'
    const days = Math.round((Date.parse(a.actual || today) - Date.parse(a.end)) / 86400000)
    if ((due || a.actual) && days > 0) fees[a.rental] = (fees[a.rental] || 0) + days * s.lateFee
    if (due && days > 0)
      warnings.push({ id: a.rental, ref: a.ref, text: a.identifier + ' · ' + days + ' j de retard' })
    if (['repair', 'returned', 'out'].includes(a.state))
      for (const b of items) {
        if (
          b.unit === a.unit &&
          b.start > a.end &&
          ['reserved', 'ready'].includes(b.state) &&
          (a.state === 'repair' || Date.parse(b.start) - Date.parse(today) <= s.gap * 86400000)
        )
          warnings.push({ id: b.rental, ref: b.ref, text: b.identifier + ' · prochaine location menacée' })
      }
    if (!mail || !due || ![-s.reminders[0], 0, s.reminders[1], s.reminders[2]].includes(days))
      continue
    const key = 'reminder:' + a.rental + ':' + today
    if (db.one("select 1 from events where action='rental-reminder' and target=?", key)) continue
    const row = db.one('select * from rentals where id=?', a.rental)
    const rbody = JSON.parse(row.body)
    mail(
      db,
      rbody.contact.email,
      'Retour ' + (rbody.ref || 'L-' + a.rental) + (days > 0 ? ' · retard' : ''),
      'Bonjour,\n\nRetour prévu le ' +
        a.end.split('-').reverse().join('.') +
        '.\n\nConsulter votre dossier : ' +
        origin +
        '/#devis/' +
        row.token,
    )
    db.event('system', 'rental-reminder', key)
  }
  return { warnings, fees }
}
module.exports = { tasks, list, operate, reassign, delays }
