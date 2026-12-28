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
    const [, tab = 'dossiers', slug] = hash.split('/')
    const products = [...new Map(units.map((u) => [u.slug, u])).values()]
    let view = ''
    const modes = { sale: 'Vente seule', both: 'Vente et location', rent: 'Location seule' }
    const choices = (mode) =>
      Object.entries(modes)
        .map(([v, n]) => `<option value="${v}" ${mode === v ? 'selected' : ''}>${n}</option>`)
        .join('')
    const selected = products.find((p) => p.slug === slug)
    function finance(r) {
      const labels = {
        payment: 'Paiement',
        receive: 'Réception de la caution',
        refund: 'Restitution',
        retain: 'Retenue',
      }
      return `<section class="panel"><h2>Règlements</h2><p>Caution détenue · ${money(r.balance || 0)} / ${money(r.deposit)}</p>
    ${['review', 'due'].includes(r.status) ? `<form class="row" data-kind="${r.status === 'due' ? 'extend' : 'retry'}">${num('hours', 'Heures supplémentaires', 24)}${submit(r.status === 'due' ? 'Prolonger' : 'Redemander le paiement')}</form>` : ''}
    ${(r.ledger || []).map((l) => `<p>${new Date(l.at).toLocaleDateString('fr-CH')} · ${labels[l.kind]} · ${money(l.amount)} · ${rentMethods[l.method]} · ${e(l.note)}</p>`).join('')}
    <details ${r.status === 'review' ? 'open' : ''}><summary>Enregistrer une opération</summary><form data-kind="finance"><label>Opération<select name="kind">${Object.entries(
      labels,
    )
      .map(([k, l]) => `<option value="${k}">${l}</option>`)
      .join('')}</select></label>
    <div class="grid">${cash('amount', 'Montant (CHF)', Math.max(0, (r.upfront > r.paid ? r.upfront : r.total) - (r.paid || 0)))}<label>Moyen<select name="method">${Object.entries(
      rentMethods,
    )
      .map(([k, l]) => `<option value="${k}" ${k === r.method ? 'selected' : ''}>${l}</option>`)
      .join('')}</select></label></div>
    <label>Motif ou référence du justificatif<input name="note" maxlength="300"></label><p>Enregistrement manuel sans mouvement bancaire.</p>${submit()}</form></details></section>`
    }
    const current = result.records.find((r) => String(r.id) === slug)
    const link = (r) => ' /#devis/' + r.token
    if (tab === 'dossiers') {
      if (!current)
        view = `<section class="panel"><h2>Demandes et locations</h2>${result.records.map((r) => `<div class="row line"><div class="fill"><b>L-${r.id} · ${e(r.contact.name)}</b><br><small>${r.start} → ${r.end} · ${r.groups.reduce((n, g) => n + g.qty, 0)} appareil(s)</small></div><span class="badge">${result.labels[r.status]}</span><b>${money(r.total)}</b><a class="pill" href="#locations/dossiers/${r.id}">Ouvrir</a></div>`).join('') || '<p>Aucune demande pour le moment. Activez les produits dans le parc.</p>'}</section>`
      else {
        const r = current
        view = `<a href="#locations/dossiers">← Dossiers</a><div class="rentLayout"><section class="panel"><h2>L-${r.id} · ${e(r.contact.name)}</h2><p>${e(r.contact.email)} · ${e(r.contact.address)}</p><p>${e(r.contact.note)}</p>${rentalSummary({ ...r, label: result.labels[r.status] }, e, money)}
       <a target="_blank" rel="noopener" href="${link(r).trim()}">Ouvrir le suivi client ↗</a></section>
       <div>${
         r.status === 'request'
           ? `<form class="panel" data-kind="quote"><h2>Préparer le devis</h2><div class="grid">${cash('total', 'Total (CHF)', r.total)}${cash('deposit', 'Caution (CHF)', r.deposit)}${num('hours', 'Validité (h)', s.quoteHours)}</div>
       <label>Règlement<select name="terms"><option value="pickup">Au retrait</option><option value="advance">Intégral à l’avance</option><option value="part">Acompte</option><option value="invoice">Sur facture</option></select></label>
       <div id="rentAdvance" hidden>${cash('advance', 'Acompte en CHF', 0)}</div>
       <details><summary>Moyens de paiement</summary>${Object.entries(rentMethods)
         .map(
           ([k, l]) =>
             `<label><input type="checkbox" name="methods" checked value="${k}"> ${l}</label>`,
         )
         .join('')}<small>Les espèces sont exclues des paiements anticipés.</small></details>
       <label>Précisions pour le client<textarea name="message" maxlength="1000"></textarea></label>
       <p>Les appareils seront bloqués ensemble à l’envoi.</p>${submit('Envoyer le devis')}</form>`
           : ''
       }
       ${['confirmed', 'due', 'review', 'out', 'done'].includes(r.status) ? finance(r) : ''}
       ${['request', 'quote', 'confirmed', 'due'].includes(r.status) ? '<form data-kind="cancel"><button>Annuler le dossier</button></form>' : ''}</div></div>`
      }
    } else if (tab === 'messages') {
      view = `<section class="panel"><h2>Messages locaux</h2><p>Aucun e-mail externe en mode local.</p>${result.messages.map((m) => `<details><summary>${e(m.subject)} · ${e(m.recipient)}</summary>${e(m.body)}</details>`).join('')}</section>`
    } else if (tab === 'parc' && selected) {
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
    } else if (tab === 'catalogue') {
      const systems = s.systems.map((o) => o.split('|'))
      const row = (item, app) => {
        const [name, price, ...rules] = item.split('|')
        return `<div class="grid line" data-option="${app ? 'apps' : 'systems'}"><label>${app ? 'Logiciel' : 'Système'}<input name="name" maxlength="64" value="${e(name)}" placeholder="Ajouter…"></label>${cash('price', 'CHF par appareil', Number(price || 0))}${
          app
            ? systems
                .map(
                  ([os]) =>
                    `<label>${e(os)}<select data-os="${e(os)}">${[
                      ['', 'Compatible'],
                      ['?', 'À vérifier'],
                      ['-', 'Incompatible'],
                    ]
                      .map(
                        ([key, l]) =>
                          `<option value="${key}" ${rules.includes(key + os) ? 'selected' : ''}>${l}</option>`,
                      )
                      .join('')}</select></label>`,
                )
                .join('')
            : ''
        }</div>`
      }
      view = `<form class="panel" data-kind="catalog"><h2>Systèmes et logiciels</h2><p>Le premier système est présélectionné. Pour retirer une entrée, effacez son nom puis enregistrez.</p>${[...s.systems, ''].map((v) => row(v, false)).join('')}<h2>Logiciels</h2>${[...s.apps, ''].map((v) => row(v, true)).join('')}${submit()}</form>`
    } else if (tab === 'controles') {
      const category = Number(slug) || 1
      const t = s.templates[category] || {
        before: [{ name: 'Fonctionnement et accessoires', required: true }],
        after: [
          { name: 'État et accessoires', required: true },
          ...([1, 2].includes(category)
            ? [{ name: 'Effacement des données', required: true }]
            : []),
        ],
      }
      view = `<form class="panel" data-kind="template"><h2>Listes de contrôle</h2><div class="row">${result.categories.map((n, i) => (i && i < 6 ? `<a href="#locations/controles/${i}" class="pill ${category === i ? 'active' : ''}">${e(n)}</a>` : '')).join('')}</div><p>Les réglages du groupe sont ajoutés automatiquement. Effacez un libellé pour supprimer une étape.</p>
      <div class="grid">${['before', 'after'].map((key) => `<div><h3>${key === 'before' ? 'Avant la remise' : 'Au retour'}</h3>${[...t[key], { name: '' }].map((task) => `<div class="line" data-task="${key}"><input aria-label="Étape" name="task" maxlength="120" placeholder="Ajouter une étape" value="${e(task.name)}"><label><input type="checkbox" ${task.required ? 'checked' : ''}> Obligatoire</label></div>`).join('')}</div>`).join('')}</div>${submit()}</form>`
    } else if (tab === 'regles') {
      view = `<form class="panel" data-kind="rules"><h2>Réservations</h2><div class="grid">${num('gap', 'Jours entre deux locations', s.gap)}${num('quoteHours', 'Validité du devis (heures)', s.quoteHours)}${num('onlineHours', 'Stripe et Bitcoin (heures)', s.onlineHours)}${num('transferDays', 'Virement (jours ouvrés)', s.transferDays)}</div><h2>Services en CHF</h2><div class="grid">${cash('delivery', 'Livraison', s.delivery)}${cash('collection', 'Récupération', s.collection)}${cash('setup', 'Installation', s.setup)}</div><h2>Retours</h2><p>Rappel le jour du retour et délais supplémentaires en jours. Toute pénalité nécessite une validation.</p><div class="grid">${num('pre', 'Avant le retour', s.reminders[0])}${num('first', 'Première relance', s.reminders[1])}${num('last', 'Relance prioritaire', s.reminders[2])}${cash('lateFee', 'CHF / appareil / jour', s.lateFee)}</div>${submit()}</form>`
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
    const tabs = {
      dossiers: 'Dossiers',
      parc: 'Parc',
      catalogue: 'Logiciels',
      controles: 'Contrôles',
      messages: 'Messages',
      regles: 'Réglages',
    }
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
    const terms = root.querySelector('[name=terms]')
    if (terms) terms.onchange = () => ($('rentAdvance').hidden = terms.value !== 'part')
    root.onsubmit = async (ev) => {
      ev.preventDefault()
      const form = ev.target,
        f = Object.fromEntries(new FormData(form)),
        action = form.dataset.kind
      const cents = (k) => Math.round(Number(f[k]) * 100)
      let payload = { action }
      if (action === 'finance')
        Object.assign(payload, {
          action: f.kind,
          amount: cents('amount'),
          method: f.method,
          note: f.note,
        })
      if (['extend', 'retry'].includes(action)) payload.hours = +f.hours
      if (current) Object.assign(payload, { id: current.id, version: current.version })
      if (action === 'cancel' && !confirm('Annuler cette location et libérer le matériel ?')) return
      if (action === 'quote')
        Object.assign(payload, {
          total: cents('total'),
          deposit: cents('deposit'),
          hours: +f.hours,
          message: f.message,
          terms: f.terms,
          methods: new FormData(form).getAll('methods'),
          advance: cents('advance'),
        })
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
      if (action === 'catalog')
        for (const key of ['systems', 'apps']) {
          payload[key] = [...form.querySelectorAll('[data-option=' + key + ']')]
            .map((row) => ({
              name: row.querySelector('[name=name]').value.trim(),
              price: Math.round(+row.querySelector('[name=price]').value * 100),
              rules: [...row.querySelectorAll('[data-os]')]
                .filter((o) => o.value)
                .map((o) => o.value + o.dataset.os),
            }))
            .filter((o) => o.name)
        }
      if (action === 'template') {
        payload.category = Number(slug) || 1
        for (const k of ['before', 'after'])
          payload[k] = [...form.querySelectorAll('[data-task=' + k + ']')]
            .map((row) => ({
              name: row.querySelector('input').value.trim(),
              required: row.querySelector('[type=checkbox]').checked,
            }))
            .filter((t) => t.name)
      }
      if (action === 'rules')
        Object.assign(payload, {
          gap: +f.gap,
          delivery: cents('delivery'),
          collection: cents('collection'),
          setup: cents('setup'),
          lateFee: cents('lateFee'),
          reminders: [+f.pre, +f.first, +f.last],
          onlineHours: +f.onlineHours,
          transferDays: +f.transferDays,
          quoteHours: +f.quoteHours,
        })
      await rentalAdmin(payload)
    }
    if (input) showNotice('Enregistré')
  } catch (err) {
    showNotice(err.message)
  }
}
