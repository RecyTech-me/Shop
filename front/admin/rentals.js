async function rentalAdmin(input) {
  const root = $('rentalAdmin'),
    hash = location.hash
  const e = (v) =>
    String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const num = (name, label, value, step = 1) =>
    `<label>${label}<input required type="number" min="0" step="${step}" name="${name}" value="${value}"></label>`
  const cash = (k, l, v) => num(k, l, v / 100, 0.01)
  const submit = (t = 'Enregistrer') => `<button class="primary">${t}</button>`
  try {
    const response = await fetch(
      '/api/admin/rentals',
      input
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
          }
        : { cache: 'no-store' },
    )
    const result = await response.json()
    if (!data || location.hash !== hash) return
    if (!response.ok) throw Error(result.error)
    const { settings: s, units, slots } = result
    const [, tab = 'parc', slug] = hash.split('/')
    const products = [...new Map(units.map((u) => [u.slug, u])).values()]
    let view = ''
    const modes = { sale: 'Vente seule', both: 'Vente et location', rent: 'Location seule' }
    const choices = (mode) =>
      Object.entries(modes)
        .map(([v, n]) => `<option value="${v}" ${mode === v ? 'selected' : ''}>${n}</option>`)
        .join('')
    const selected = products.find((p) => p.slug === slug)
    if (tab === 'parc' && selected) {
      const conf = s['p:' + slug] || {
        rates: [0, 0, 0],
        deposit: 0,
        pc: [1, 2].includes(selected.category),
      }
      view = `<form class="panel" data-kind="product"><h2>${e(selected.name)}</h2><p>Tarifs de location par appareil en CHF</p>
 <div class="grid">${['Jour', '7 jours', '30 jours'].map((l, i) => cash('t' + i, l, conf.rates[i])).join('')}${cash('deposit', 'Caution', conf.deposit)}</div>
 <label><input type="checkbox" name="pc" ${conf.pc ? 'checked' : ''}> Proposer une configuration logicielle</label>
 <div class="row between line"><strong>Exemplaires</strong><select id="rentAll" aria-label="Appliquer à tous"><option value="">Appliquer à tous…</option>${choices('')}</select></div>
 ${units
   .filter((u) => u.slug === slug)
   .map(
     (u) =>
       `<div class="row between line"><div class="fill"><b>${e(u.identifier)}</b><br><small>${e(u.label)}</small></div><select aria-label="${e(u.identifier)}" name="mode${u.id}">${choices(u.mode)}</select></div>`,
   )
   .join('')}
 <div class="row">${submit()}<a href="#locations/parc">Retour au parc</a></div></form>`
    } else if (tab === 'regles') {
      view = `<form class="panel" data-kind="rules"><h2>Réservations</h2><div class="grid">${num('gap', 'Jours entre deux locations', s.gap)}${num('quoteHours', 'Validité du devis (heures)', s.quoteHours)}</div>${submit()}</form>`
    } else {
      view = `<section class="panel"><div class="row between"><h2>Parc de matériel</h2><label> <input type="search" placeholder="Rechercher un modèle" aria-label="Rechercher un modèle" id="rentSearch"></label></div>
 ${products
   .map((p) => {
     const list = units.filter((u) => u.slug === p.slug),
       n = list.filter((u) => u.mode !== 'sale').length
     return `<div class="row line" data-model="${e(p.name)}"><div class="fill"><strong>${e(p.name)}</strong><br><small>${list.length} en parc${!p.published ? ' · Non publié' : ''}</small></div>${n ? `<span class="badge">${n} en location possible · ${money(s['p:' + p.slug].rates[0])} / j</span>` : '<small>Vente seule</small>'}<a class="pill" href="#locations/parc/${e(p.slug)}">Configurer</a></div>`
   })
   .join('')}</section>`
    }
    const tabs = { parc: 'Parc', regles: 'Réglages' }
    root.innerHTML = `<div class="row between"><h1>Locations</h1><nav class="row">${Object.entries(
      tabs,
    )
      .map(
        ([k, n]) => `<a class="pill ${k === tab ? 'active' : ''}" href="#locations/${k}">${n}</a>`,
      )
      .join('')}</nav></div>${view}`
    if ($('rentSearch'))
      $('rentSearch').oninput = (ev) =>
        root
          .querySelectorAll('[data-model]')
          .forEach(
            (x) =>
              (x.hidden = !x.dataset.model.toLowerCase().includes(ev.target.value.toLowerCase())),
          )
    if ($('rentAll'))
      $('rentAll').onchange = (ev) => {
        if (ev.target.value)
          root.querySelectorAll('[name^=mode]').forEach((x) => (x.value = ev.target.value))
      }
    root.onsubmit = async (ev) => {
      ev.preventDefault()
      const form = ev.target,
        f = Object.fromEntries(new FormData(form)),
        action = form.dataset.kind
      const cents = (k) => Math.round(Number(f[k]) * 100)
      let payload = { action }
      if (action === 'product')
        Object.assign(payload, {
          slug,
          rates: ['t0', 't1', 't2'].map(cents),
          deposit: cents('deposit'),
          pc: !!f.pc,
          modes: Object.fromEntries(
            Object.entries(f)
              .filter(([k]) => k.startsWith('mode'))
              .map(([k, v]) => [k.slice(4), v]),
          ),
        })
      if (action === 'rules') Object.assign(payload, { gap: +f.gap, quoteHours: +f.quoteHours })
      await rentalAdmin(payload)
    }
    if (input) showNotice('Enregistré')
  } catch (err) {
    showNotice(err.message)
  }
}
