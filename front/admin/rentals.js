let rentalStockDirty = false
let rentalMenuEvents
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
    if (!response.ok) {
      if (response.status === 401) return lock('Session expirée.')
      throw Error(result.error)
    }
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
    const link = (r) => '/#devis/' + r.token
    if (tab === 'dossiers') {
      if (!current)
        view = `<section class="panel"><h2>Demandes et locations</h2>${result.records.map((r) => `<div class="row line"><div class="fill"><b>L-${r.id} · ${e(r.contact.name)}</b><br><small>${r.start} → ${r.end} · ${r.groups.reduce((n, g) => n + g.qty, 0)} appareil(s)</small></div><span class="badge">${result.labels[r.status]}</span><b>${money(r.total)}</b><a class="pill" href="#locations/dossiers/${r.id}">Ouvrir</a></div>`).join('') || '<p>Aucune demande pour le moment. Activez les produits dans le parc.</p>'}</section>`
      else {
        const r = current
        view = `<a class="pill" href="#locations/dossiers">Retour aux dossiers</a><div class="rentLayout"><section class="panel"><h2>L-${r.id} · ${e(r.contact.name)}</h2><p>${e(r.contact.email)}${r.contact.address ? ' · ' + e(r.contact.address) : ''}</p><p>${e(r.contact.note)}</p>${rentalSummary({ ...r, label: result.labels[r.status] }, e, money)}
       <a target="_blank" rel="noopener" href="${link(r)}">Ouvrir le suivi client ↗</a></section>
       <div>${
         r.status === 'request'
           ? `<form class="panel" data-kind="quote"><h2>Préparer le devis</h2><div class="grid">${cash('total', 'Total (CHF)', r.total)}${cash('deposit', 'Caution (CHF)', r.deposit)}${num('hours', 'Validité (h)', s.quoteHours)}</div>
       <details><summary>Adapter les quantités</summary><p>Indiquez zéro pour enlever une ligne. Le total et la caution seront recalculés.</p>${r.groups.map((g, i) => `<label>Groupe ${i + 1} · ${e(g.name)}<input type="number" min="0" max="${g.qty}" value="${g.qty}" name="qty"></label>`).join('')}</details>
       <label>Règlement<select name="terms"><option value="pickup">Au retrait</option><option value="advance">Intégral à l’avance</option><option value="part">Acompte</option><option value="invoice">Sur facture</option></select></label>
       <div id="rentAdvance" hidden>${cash('advance', 'Acompte en CHF', 0)}</div>
       <details><summary>Moyens de paiement</summary>${Object.entries(rentMethods)
         .map(
           ([k, l]) =>
             `<label><input type="checkbox" name="methods" checked value="${k}"> ${l}</label>`,
         )
         .join('')}<small>Les espèces sont exclues des paiements anticipés.</small></details>
       <label>Précisions pour le client<textarea name="message" maxlength="1000"></textarea></label>
       <p>Les appareils seront bloqués ensemble à l’envoi. Le devis expire au plus tard à la fin du premier jour de location.</p>${submit('Envoyer le devis')}</form>`
           : ''
       }
       ${['confirmed', 'due', 'review', 'out', 'done'].includes(r.status) ? finance(r) : ''}
       ${['request', 'quote', 'confirmed', 'due'].includes(r.status) ? '<form data-kind="cancel"><button>Annuler le dossier</button></form>' : ''}</div></div>`
      }
      if (current) view += rentalOperations(result, current, e, money, submit)
    } else if (tab === 'calendrier') {
      view =
        rentalWeek(result, Number(slug || 0), e) +
        `<section class="panel"><h2>Réservations en cours et à venir</h2>${
          slots
            .filter((a) => a.state !== 'done')
            .map(
              (a) =>
                `<div class="row line"><div class="fill"><b>${e(a.identifier)} · ${e(a.name)}</b><br>${a.start} → ${a.end}</div><span class="badge">${e(a.label)}</span><a class="pill" href="#locations/dossiers/${a.rental}">L-${a.rental}</a></div>`,
            )
            .join('') || '<p>Aucun appareil réservé.</p>'
        }</section>`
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
     return `<div class="row line" data-model="${e(p.name)}"><div class="fill"><strong>${e(p.name)}</strong><br><small>${list.length} en parc${!p.published ? ' · Non publié' : ''}</small></div>${n ? `<span class="badge">${n} à louer · ${money(s['p:' + p.slug].rates[0])} / j</span>` : '<small>Vente seule</small>'}<a class="pill" href="#locations/parc/${e(p.slug)}">Configurer</a></div>`
   })
   .join('')}</section>`
    }
    const tabs = {
      dossiers: 'Dossiers',
      calendrier: 'Calendrier',
      parc: 'Parc',
      catalogue: 'Logiciels',
      controles: 'Contrôles',
      messages: 'Messages',
      regles: 'Réglages',
    }
    const secondary = ['catalogue', 'controles', 'messages', 'regles']
    const icons = {
      catalogue: 'M3 4h18v13H3z M8 21h8 M12 17v4',
      controles: 'M3 6l2 2 4-5 M12 6h9 M3 15l2 2 4-5 M12 15h9',
      messages: 'M3 5h18v14H3z M3 6l9 7 9-7',
      regles: 'M3 6h5 M12 6h9 M3 18h10 M17 18h4 M8 4h4v4H8z M13 16h4v4h-4z',
    }
    const actions = secondary.map(k => `<a role="menuitem" href="#locations/${k}" ${k===tab?'aria-current="page"':''}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[k]}"/></svg>${tabs[k]}</a>`).join('')
    const linkTab = (k) =>
      `<a class="pill ${k === tab ? 'active' : ''}" href="#locations/${k}">${tabs[k]}</a>`
    root.innerHTML = `<div class="row between"><h1>Locations</h1><nav aria-label="Locations" class="row rentTabs">${['dossiers', 'calendrier', 'parc'].map(linkTab).join('')}<div class="stock-menu">
      <button type="button" class="stock-toggle" id="rentalActions" aria-haspopup="menu" aria-expanded="false" aria-controls="rentalActionMenu">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>Actions
      </button>
      <div id="rentalActionMenu" class="stock-popup" role="menu" aria-labelledby="rentalActions" hidden>${actions}</div>
    </div></nav></div>${result.warnings.map((w) => `<p class="warning"><a href="#locations/dossiers/${w.id}">L-${w.id} · ${e(w.text)}</a></p>`).join('')}${view}`
    rentalMenuEvents?.abort()
    rentalMenuEvents = new AbortController()
    bindActionMenu(root.querySelector('.stock-menu'), rentalMenuEvents.signal)
    bindRentalOperations(root, current)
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
          root.querySelectorAll('[name^=mode]').forEach((x) => {
            x.value = ev.target.value
            x.dispatchEvent(new Event('change'))
          })
      }
    const terms = root.querySelector('[name=terms]')
    for (const input of root.querySelectorAll('[name=qty]'))
      input.onchange = () => {
        let total = current.total,
          deposit = current.deposit
        const values = new FormData(input.form).getAll('qty')
        current.groups.forEach((g, i) => {
          total += ((Number(values[i]) - g.qty) * g.price) / g.qty
          deposit += ((Number(values[i]) - g.qty) * g.deposit) / g.qty
        })
        input.form.elements.total.value = (total / 100).toFixed(2)
        input.form.elements.deposit.value = (deposit / 100).toFixed(2)
      }
    if (terms)
      terms.onchange = () => {
        $('rentAdvance').hidden = terms.value !== 'part'
        const cash = root.querySelector('[name=methods][value=cash]')
        cash.disabled = ['advance', 'part'].includes(terms.value)
        cash.closest('label').hidden = cash.disabled
      }
    root.onsubmit = async (ev) => {
      ev.preventDefault()
      const form = ev.target,
        f = Object.fromEntries(new FormData(form)),
        action = form.dataset.kind
      const cents = (k) => Math.round(Number(f[k]) * 100)
      let payload = { action }
      if (action === 'operate') {
        const fd = new FormData(form)
        payload.units = fd.getAll('unit').map(Number)
        payload.checked = Object.fromEntries(
          payload.units.map((id) => [id, fd.getAll('check' + id)]),
        )
        payload.note = f.note
        payload.damage = !!f.damage
      }
      if (action === 'swap') Object.assign(payload, { unit: +f.unit, target: +f.target })
      if (action === 'penalty') payload.amount = cents('amount')
      if (action === 'finance')
        Object.assign(payload, {
          action: f.kind,
          amount: cents('amount'),
          method: f.method,
          note: f.note,
        })
      if (['extend', 'retry'].includes(action)) payload.hours = +f.hours
      if (current) Object.assign(payload, { id: current.id, version: current.version })
      if (action === 'quote' && !form.reportValidity()) return
      if (action === 'cancel' && !confirm('Annuler cette location et libérer le matériel ?')) return
      if (action === 'quote')
        Object.assign(payload, {
          total: cents('total'),
          deposit: cents('deposit'),
          hours: +f.hours,
          message: f.message,
          quantities: new FormData(form).getAll('qty').map(Number),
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
    if (input) rentalStockDirty = true
    if (input)
      showNotice(
        result.skipped.length ? 'Contrôles manquants · ' + result.skipped.join(', ') : 'Enregistré',
      )
  } catch (err) {
    if (!input && location.hash === hash) root.textContent = err.message
    showNotice(err.message)
  }
}

function rentalOperations(result, r, e, money, submit) {
  const items = result.slots.filter((a) => a.rental === r.id)
  if (!items.length) return ''
  const fee = result.fees[r.id]
  const moves = {
    reserved: 'Valider la préparation',
    ready: 'Remettre au client',
    out: 'Enregistrer le retour',
    returned: 'Remettre en stock',
    repair: 'Repasser au contrôle',
  }
  const editable = ['confirmed', 'out'].includes(r.status)
  let html = ''
  if (fee && r.penalty == null)
    html += `<form class="panel" data-kind="penalty"><h2>Retard · ${money(fee)} proposés</h2><p>Modifiez le montant ou indiquez zéro pour renoncer aux frais. Aucun prélèvement automatique.</p><div class="row"><input aria-label="Pénalité CHF" type="number" step=".01" min="0" max="${fee / 100}" name="amount" value="${fee / 100}" required>${submit('Valider la décision')}</div></form>`
  for (const state of new Set(items.map((a) => a.state))) {
    const group = items.filter((a) => a.state === state)
    const stage = state === 'reserved' ? 'before' : state === 'returned' ? 'after' : null
    const can = editable && moves[state]
    html += `<form class="panel" data-kind="operate"><div class="row between"><h2>${group[0].label} · ${group.length}</h2>${can ? '<label><input type="checkbox" data-all> Tout sélectionner</label>' : ''}</div>
 ${group
   .map(
     (
       a,
     ) => `<div class="line"><label><input type="checkbox" name="unit" value="${a.unit}" ${can ? '' : 'disabled'}> ${e(a.identifier)} · ${e(a.name)} · Groupe ${a.group + 1}</label>
 ${stage && can ? `<div class="grid">${a.tasks[stage].map((t, i) => `<label><input type="checkbox" name="check${a.unit}" value="${i}" ${a[stage]?.includes(String(i)) ? 'checked' : ''}> ${e(t.name)} ${t.required ? '*' : ''}</label>`).join('')}</div>` : ''}
 <details><summary>Historique et photos</summary>
 ${(a.log || []).map((l) => `<p>${e(l.state)} · ${new Date(l.at).toLocaleString('fr-CH')} · ${e(l.by)} · ${e(l.note)}</p>`).join('')}
 ${result.photos
   .filter((p) => p.rental === r.id && p.unit === a.unit)
   .map((p) => `<button type="button" data-photo="${p.id}">Photo #${p.id}</button>`)
   .join('')}
 <label>Ajouter une photo<input type="file" accept="image/*" data-upload="${a.unit}"></label></details></div>`,
   )
   .join('')}
 ${
   can
     ? `<label>Note pour la sélection<input name="note" maxlength="500"></label>
 ${['returned', 'out'].includes(state) ? '<label><input type="checkbox" name="damage"> Dommage constaté · envoyer en maintenance</label>' : ''}
 <p>${stage ? '* Contrôles obligatoires. Les appareils incomplets restent à cette étape.' : ''}</p>${submit(can)}`
     : ''
 }</form>`
  }
  const available = items.filter((a) => ['reserved', 'ready'].includes(a.state))
  if (available.length)
    html += `<details class="panel"><summary>Remplacer un appareil</summary>${available
      .map(
        (a) =>
          `<form data-kind="swap" class="row line"><input type="hidden" name="unit" value="${a.unit}"><label class="fill">${e(a.identifier)} → <select name="target" required><option value="">Choisir un exemplaire</option>${result.units
            .filter(
              (u) =>
                u.mode !== 'sale' &&
                u.slug === r.groups[a.group].slug &&
                !items.some((it) => it.unit === u.id),
            )
            .map((u) => `<option value="${u.id}">${e(u.identifier)}</option>`)
            .join('')}</select></label>${submit('Remplacer')}</form>`,
      )
      .join('')}</details>`
  return html
}
function bindRentalOperations(root, current) {
  for (const all of root.querySelectorAll('[data-all]'))
    all.onchange = () =>
      all.form.querySelectorAll('[name=unit]').forEach((x) => (x.checked = all.checked))
  for (const box of root.querySelectorAll('[name^=check]'))
    box.onchange = () => {
      box.closest('.line').querySelector('[name=unit]').checked = true
    }
  async function send(input) {
    const res = await fetch('/api/admin/rental-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    const v = await res.json()
    if (!res.ok) throw Error(v.error)
    return v
  }
  for (const button of root.querySelectorAll('[data-photo]'))
    button.onclick = async () => {
      try {
        const img = document.createElement('img')
        img.alt = 'État du matériel'
        img.src = (await send({ action: 'get', id: +button.dataset.photo })).image
        img.style.maxWidth = '100%'
        button.replaceWith(img)
      } catch (err) {
        showNotice(err.message)
      }
    }
  for (const input of root.querySelectorAll('[data-upload]'))
    input.onchange = async () => {
      if (!input.files.length) return
      try {
        const bitmap = await createImageBitmap(input.files[0]),
          canvas = document.createElement('canvas'),
          scale = Math.min(1, 720 / Math.max(bitmap.width, bitmap.height))
        canvas.width = bitmap.width * scale
        canvas.height = bitmap.height * scale
        canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
        bitmap.close()
        const image = canvas.toDataURL('image/jpeg', 0.65).split(',')[1]
        await send({ id: current.id, unit: +input.dataset.upload, image })
        showNotice('Photo enregistrée')
        input.value = ''
      } catch (err) {
        showNotice(err.message)
      }
    }
}

function rentalWeek({ today, slots, settings }, offset, e) {
  const base = new Date(today)
  base.setUTCDate(base.getUTCDate() - ((base.getUTCDay() + 6) % 7) + offset * 7)
  if (!Number.isInteger(offset) || Math.abs(offset) > 520) return ''
  const day = (i) => new Date(base.getTime() + i * 86400000).toISOString().slice(0, 10)
  const days = Array.from({ length: 7 }, (_, i) => day(i))
  const active = slots.filter(
    (a) => a.start <= day(6) && a.end >= day(-settings.gap) && a.state !== 'done',
  )
  const devices = new Map(active.map((a) => [a.unit, a]))
  const date = (d) => d.slice(5).split('-').reverse().join('.')
  return `<section class="panel"><div class="row between"><h2>${date(day(0))} – ${date(day(6))}.${day(6).slice(0, 4)}</h2>
 <div class="row"><a class="pill" aria-label="Semaine précédente" href="#locations/calendrier/${offset - 1}">←</a><a class="pill" href="#locations/calendrier">Aujourd’hui</a><a class="pill" aria-label="Semaine suivante" href="#locations/calendrier/${offset + 1}">→</a></div></div>
 <div class="rentWeek"><div>Appareil</div>${days.map((d, i) => `<b>${['Lu', 'Ma', 'Me', 'Je', 'Ve', 'Sa', 'Di'][i]}<br>${d.slice(8)}</b>`).join('')}
 ${[...devices.values()]
   .map(
     (a) =>
       `<strong title="${e(a.name)}">${e(a.identifier)}</strong>` +
       days
         .map((d) => {
           const b = active.find((b) => b.unit === a.unit && b.start <= d && b.end >= d)
           const gap = active.some(
             (b) =>
               b.unit === a.unit &&
               b.end < d &&
               Date.parse(d) - Date.parse(b.end) <= settings.gap * 86400000,
           )
           return b
             ? `<a href="#locations/dossiers/${b.rental}" title="${e(b.name)} · ${e(b.label)}" class="${b.status === 'quote' ? 'pending' : ''}">L-${b.rental}</a>`
             : `<span class="${gap ? 'buffer' : ''}">${gap ? '•' : ''}</span>`
         })
         .join(''),
   )
   .join('')}</div>
 <small>${active.length ? 'Vert · réservation   Jaune · devis en attente   • · préparation' : 'Aucune réservation cette semaine.'}</small></section>`
}
