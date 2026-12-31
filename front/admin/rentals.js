let rentalStockDirty = false
let rentalMenuEvents
let rentalStatusFilter = 'all'
let rentalSettingsCache = null
async function rentalAdmin(input) {
  const root = $('rentalAdmin'),
    hash = location.hash
  const [, preTab = 'dossiers', preSlug] = hash.split('/')
  if (!input && ['regles', 'catalogue', 'controles'].includes(preTab)) {
    location.replace('#parametres/locations/' + preTab + (preSlug ? '/' + preSlug : ''))
    return
  }
  const e = (v) =>
    String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const fmtDate = (d) => (d ? String(d).split('-').reverse().join('.') : '')
  const num = (name, label, value, step = 1) =>
    `<label>${label}<input required type="number" min="0" step="${step}" name="${name}" value="${value}"></label>`
  const cash = (k, l, v) => num(k, l, v / 100, 0.01)
  const submit = (t = 'Enregistrer') => `<button class="primary basket-save">${t}</button>`
  const backLink = (href, label) =>
    `<a class="back-link" href="${href}"><svg aria-hidden="true"><use href="#arrow"/></svg>${label}</a>`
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
    rentalSettingsCache = result
    if (input && result.createdId) {
      rentalStockDirty = true
      formDirty = false
      showNotice('Dossier ' + (result.createdRef || 'L-' + result.createdId) + ' créé')
      location.hash = '#locations/dossiers/' + result.createdId
      return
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
      const cancelled = r.status === 'cancelled'
      const labels = {
        payment: 'Paiement',
        'refund-payment': 'Remboursement du paiement',
        receive: 'Réception de la caution',
        refund: 'Restitution caution',
        retain: 'Retenue caution',
      }
      const ledgerTone = (kind) =>
        ['refund-payment', 'retain'].includes(kind) ? 'warn' : 'ok'
      const paid = r.paid || 0
      const due = r.total - paid
      const terms = [rentTerms[r.terms], r.method && 'Moyen choisi · ' + rentMethods[r.method]].filter(Boolean)
      return `<section class="panel rent-finance">
      <div class="row between"><h2>Règlements</h2>
        ${!cancelled && due === 0 ? '<span class="badge">Payé</span>' : ''}
      </div>
      ${terms.length ? `<p>${terms.join(' · ')}</p>` : ''}
      <div class="rent-amount">Encaissé<b>${money(paid)}</b></div>
      ${cancelled ? '' : `<div class="rent-amount">Reste à payer<b>${money(due)}</b></div>`}
      ${!cancelled && r.upfront > paid ? `<div class="rent-amount">Dont à régler à l’avance<b>${money(r.upfront - paid)}</b></div>` : ''}
      <div class="rent-amount">${r.deposit || r.balance ? `Caution détenue<b>${money(r.balance || 0)} / ${money(r.deposit)}</b>` : 'Caution<b>Aucune</b>'}</div>
    ${(r.bitcoinReceipts || []).map((b) => `<p>Versement Bitcoin partiel · ${e(b.ref)} · montant signalé par Sattle.me : ${e(b.received)}. Vérifiez le montant en CHF avant de saisir le paiement.</p>`).join('')}
    ${['review', 'due'].includes(r.status) ? `<form class="row rent-inline-form" data-kind="${r.status === 'due' ? 'extend' : 'retry'}">${num('hours', 'Heures supplémentaires', 24)}${submit(r.status === 'due' ? 'Prolonger' : 'Redemander le paiement')}</form>` : ''}
    ${
      r.ledger?.length
        ? `<div class="rent-ledger">${r.ledger
            .map(
              (l) =>
                `<div class="rent-ledger-row"><span class="rent-ledger-date">${new Date(l.at).toLocaleDateString('fr-CH')}</span><span class="badge" data-tone="${ledgerTone(l.kind)}">${labels[l.kind] || e(l.kind)}</span><strong class="rent-price">${money(l.amount)}</strong><small>${rentMethods[l.method]}${l.note ? ' · ' + e(l.note) : ''}</small></div>`,
            )
            .join('')}</div>`
        : ''
    }
    ${cancelled && !r.paid ? '</section>' : `<details class="rent-accordion" ${cancelled || r.status === 'review' ? 'open' : ''}><summary class="control">Enregistrer une opération</summary><form class="rent-accordion-body" data-kind="finance"><label>Opération<select name="kind">${Object.entries(
      labels,
    )
      .filter(([k]) => !cancelled || k === 'refund-payment')
      .map(([k, l]) => `<option value="${k}">${l}</option>`)
      .join('')}</select></label>
    <div class="grid">${cash('amount', 'Montant (CHF)', cancelled ? r.paid : r.bitcoinReceipts?.length ? 0 : Math.max(0, (r.upfront > r.paid ? r.upfront : r.total) - (r.paid || 0)))}<label>Moyen<select name="method">${Object.entries(
      rentMethods,
    )
      .map(([k, l]) => `<option value="${k}" ${k === r.method ? 'selected' : ''}>${l}</option>`)
      .join('')}</select></label></div>
    <label>Motif ou référence du justificatif<input name="note" maxlength="300"></label><p>Enregistrement manuel sans mouvement bancaire.</p><div class="rent-form-actions">${submit()}</div></form></details></section>`}`
    }
    const current = result.records.find((r) => String(r.id) === slug)
    const isFile = tab === 'dossiers' && current
    if (tab === 'dossiers') {
      if (!current) {
        const groups = {
          all: () => true,
          todo: (r) => ['request', 'quote', 'due', 'review'].includes(r.status),
          active: (r) => ['confirmed', 'out'].includes(r.status),
          done: (r) => r.status === 'done',
          closed: (r) => ['cancelled', 'declined', 'expired'].includes(r.status),
        }
        const filterDefs = [
          ['all', 'Tous'],
          ['todo', 'À traiter'],
          ['active', 'En cours'],
          ['done', 'Terminés'],
          ['closed', 'Annulés'],
        ]
        const pills = `<div class="rent-filter-pills rent-dossier-filters">${filterDefs
          .map(([k, lbl]) => {
            const count = result.records.filter(groups[k]).length
            return `<button type="button" class="rent-filter-pill ${rentalStatusFilter === k ? 'active' : ''}" data-status-filter="${k}">${lbl} <span>${count}</span></button>`
          })
          .join('')}</div>`
        view = `${pills}<section class="panel rent-table"><div class="rent-table-head"><span>Dossier et client</span><span>Statut et montant</span></div>${
          result.records
            .map((r) => {
              const bucket = Object.keys(groups).find((k) => k !== 'all' && groups[k](r)) || 'all'
              const hidden = rentalStatusFilter !== 'all' && rentalStatusFilter !== bucket ? 'hidden' : ''
              const refCode = r.ref || 'L-' + r.id
              return `<div class="rent-item-row" data-bucket="${bucket}" data-filter="${e(`${refCode} ${r.contact.name} ${r.contact.email} ${result.labels[r.status]}`)}" ${hidden}><div class="rent-item-main"><b>${e(refCode)} · ${e(r.contact.name)}</b><small>${fmtDate(r.start)} → ${fmtDate(r.end)} · ${r.groups.reduce((n, g) => n + g.qty, 0)} appareil(s)</small></div><div class="rent-item-meta"><span class="badge" data-tone="${rentBadgeTone(r.status)}">${result.labels[r.status]}</span><strong class="rent-price">${money(r.total)}</strong><a class="rent-row-action" href="#locations/dossiers/${r.id}">Ouvrir →</a></div></div>`
            })
            .join('') ||
          '<p class="rent-empty">Aucune demande pour le moment. Activez les produits dans le parc.</p>'
        }</section>`
      } else {
        const r = current
        const onlineLabel = result.external
          ? 'Paiement anticipé en ligne : ' +
            [
              'virement',
              result.card ? 'Stripe' : '',
              result.bitcoin ? 'Bitcoin' : '',
            ]
              .filter(Boolean)
              .join(', ') +
            '. Les espèces sont exclues des paiements anticipés.'
          : 'Les espèces sont exclues des paiements anticipés.'
        const quoteFields = (kind, heading, btnText) => `<form class="${kind === 'revise' ? 'rent-accordion-body' : 'panel'}" data-kind="${kind}">${heading ? `<h2>${heading}</h2>` : ''}<div class="grid">${cash('total', 'Total (CHF)', r.total)}${cash('deposit', 'Caution (CHF)', r.deposit)}${num('hours', 'Validité (h)', s.quoteHours)}</div>
       ${kind === 'quote' ? `<details class="rent-accordion"><summary class="control">Adapter les quantités</summary><div class="rent-accordion-body"><p>Indiquez zéro pour enlever une ligne. Le total et la caution seront recalculés.</p>${r.groups.map((g, i) => `<label>Groupe ${i + 1} · ${e(g.name)}<input type="number" min="0" max="${g.qty}" value="${g.qty}" name="qty"></label>`).join('')}</div></details>` : ''}
       <label>Règlement<select name="terms">${[
         ['pickup', 'Au retrait'],
         ['advance', 'Intégral à l’avance'],
         ['part', 'Acompte'],
         ['invoice', 'Sur facture'],
       ]
         .map(([v, l]) => `<option value="${v}" ${(r.terms || 'pickup') === v ? 'selected' : ''}>${l}</option>`)
         .join('')}</select></label>
       <div id="rentAdvance" ${(r.terms || 'pickup') === 'part' ? '' : 'hidden'}>${cash('advance', 'Acompte en CHF', r.upfront || 0)}</div>
       <details class="rent-accordion"><summary class="control">Moyens de paiement</summary><div class="rent-accordion-body"><div class="rent-checks">${Object.entries(
         rentMethods,
       )
         .map(
           ([k, l]) =>
             `<label class="rent-check-chip"><input type="checkbox" name="methods" ${!r.methods || r.methods.includes(k) ? 'checked' : ''} value="${k}"><span>${l}</span></label>`,
         )
         .join('')}</div><small>${onlineLabel}</small></div></details>
       <label>Précisions pour le client<textarea name="message" maxlength="1000">${e(r.message || '')}</textarea></label>
       <p>${kind === 'revise' ? 'Les appareils restent bloqués. Un nouveau récapitulatif sera envoyé au client.' : 'Les appareils seront bloqués ensemble à l’envoi. Le devis expire au plus tard à la fin du premier jour de location.'}</p><div class="rent-form-actions">${submit(btnText)}</div></form>`
        const docLabel = r.method ? 'Contrat PDF' : r.terms ? 'Devis PDF' : 'Demande PDF'
        const hasFinance = ['confirmed', 'due', 'review', 'out', 'done'].includes(r.status) ||
          (r.status === 'cancelled' && r.ledger?.length)
        const operations = rentalOperations(result, r, e, money, submit)
        const count = r.groups.reduce((sum, g) => sum + g.qty, 0)
        const devices = count + (count === 1 ? ' appareil' : ' appareils')
        const contacts = [
          `<a href="mailto:${e(r.contact.email)}">${e(r.contact.email)}</a>`,
          r.contact.phone && `<a href="tel:${e(r.contact.phone)}">${e(r.contact.phone)}</a>`,
          r.contact.address && `<span>${e(r.contact.address)}</span>`,
        ].filter(Boolean).join('')
        view = `<div class="rent-file">
          <div class="row between rent-file-title">
            <div class="row"><h1>Location <span>${e(r.ref || 'L-' + r.id)}</span></h1>
              <span class="badge" data-tone="${rentBadgeTone(r.status)}">${e(result.labels[r.status])}</span>
            </div>
            <div class="row rent-file-links">
              <a class="rent-ext-link" target="_blank" rel="noopener" href="/#devis/${e(r.token)}">Suivi client ↗</a>
              <a class="rent-ext-link" target="_blank" rel="noopener" href="/api/admin/rental-document/${r.id}">${docLabel} ↗</a>
              ${operations ? '<button class="primary" type="button" id="rentJump">Voir les appareils <svg aria-hidden="true"><use href="#arrow"/></svg></button>' : ''}
            </div>
          </div>
          <div class="row rent-period">
            <strong>Du ${fmtDate(r.start)} au ${fmtDate(r.end)}</strong>
            <span>${devices}</span>
            ${!Object.keys(r.services).length ? '<span>Retrait et retour chez RecyTech</span>' : ''}
          </div>
          ${r.expires ? `<p class="warning">Échéance · ${new Date(r.expires).toLocaleString('fr-CH', { timeZone: 'Europe/Zurich' })}</p>` : ''}
          <div class="rent-file-grid">
            <section class="panel rent-client">
              <h2>${e(r.contact.name)}</h2>
              <div class="rent-contact">${contacts}</div>
              ${r.contact.note ? `<div class="rent-note"><b>Message du client</b><p>${e(r.contact.note)}</p></div>` : ''}
              ${r.message ? `<div class="rent-note"><b>Votre réponse</b><p>${e(r.message)}</p></div>` : ''}
            </section>
            ${rentalEquipment(r, e, hasFinance)}
            <div class="rent-file-side">
              ${r.status === 'request'
                ? quoteFields('quote', 'Préparer le devis', 'Envoyer le devis')
                : r.status === 'quote'
                  ? `<details class="panel rent-accordion"><summary class="control">Modifier le devis envoyé</summary>${quoteFields('revise', '', 'Mettre à jour le devis')}</details>`
                  : ''}
              ${hasFinance ? finance(r) : ''}
              ${['request', 'quote', 'confirmed', 'due', 'review'].includes(r.status) ? '<form data-kind="cancel"><button class="rent-danger">Annuler le dossier</button></form>' : ''}
            </div>
          </div>
          ${operations ? `<div id="rentDevices" tabindex="-1">${operations}</div>` : ''}
        </div>`
      }
    } else if (tab === 'nouvelle') {
      const rentable = products.filter(
        (p) => p.published && s['p:' + p.slug] && units.some((u) => u.slug === p.slug && u.mode !== 'sale'),
      )
      const defaultEnd = new Date(Date.parse(result.today) + 6 * 86400000).toISOString().slice(0, 10)
      if (!rentable.length) {
        view = `<section class="panel"><h2>Nouvelle location</h2><p>Aucun produit publié n’est encore activé pour la location.</p><div class="rent-form-actions"><a class="nav-pill-link" href="#locations/parc">Configurer le parc →</a></div></section>`
      } else {
        view = `<form class="panel rent-sections" id="rentCreateForm" data-kind="create"><h2>Créer un dossier de location</h2>
        <p>Enregistrez une location manuelle (téléphone, école, association, retrait sur place). Vous pourrez ajuster le devis et bloquer les appareils à l’étape suivante.</p>
        <h3>Période</h3>
        <div class="grid"><label>Début<input type="date" name="start" min="${result.today}" value="${result.today}" required></label><label>Retour inclus<input type="date" name="end" min="${result.today}" value="${defaultEnd}" required></label></div>
        <div class="row between rent-create-head"><h3>Matériel</h3><button type="button" id="rentAddLine">+ Ajouter un modèle</button></div>
        <div id="rentCreateLines"></div>
        <h3>Prestations</h3>
        <div class="rent-checks">${[
          ['delivery', 'Livraison', s.delivery],
          ['collection', 'Récupération', s.collection],
          ['setup', 'Installation', s.setup],
        ]
          .map(
            ([k, lbl, fee]) =>
              `<label class="rent-check-chip"><input type="checkbox" name="${k}"><span>${lbl}${fee ? ' · ' + money(fee) : ''}</span></label>`,
          )
          .join('')}</div>
        <h3>Locataire</h3>
        <div class="grid"><label>Nom ou organisation<input name="name" required maxlength="100"></label><label>E-mail<input type="email" name="email" required maxlength="240"></label><label>Téléphone (facultatif)<input type="tel" name="phone" maxlength="40"></label></div>
        <label>Adresse (facultatif)<textarea name="address" maxlength="400"></textarea></label>
        <label>Notes / précisions (facultatif)<textarea name="note" maxlength="600"></textarea></label>
        <div class="rent-form-actions"><a class="nav-pill-link" href="#locations/dossiers">Annuler</a>${submit('Créer le dossier')}</div></form>`
      }
    } else if (tab === 'calendrier') {
      view =
        rentalWeek(result, Number(slug || 0), e) +
        `<section class="panel rent-table"><div class="rent-table-head"><span>Réservations en cours et à venir</span><span>État et dossier</span></div>${
          slots
            .filter((a) => a.state !== 'done')
            .map(
              (a) =>
                `<div class="rent-item-row"><div class="rent-item-main"><b>${e(a.identifier)} · ${e(a.name)}${a.variantLabel && a.variantLabel !== 'Configuration standard' ? ' · ' + e(a.variantLabel) : ''}</b><small>${fmtDate(a.start)} → ${fmtDate(a.end)}</small></div><div class="rent-item-meta"><span class="badge" data-tone="${rentBadgeTone(a.state)}">${e(a.label)}</span><a class="rent-row-action" href="#locations/dossiers/${a.rental}">${e(a.ref || 'L-' + a.rental)} →</a></div></div>`,
            )
            .join('') || '<p class="rent-empty">Aucun appareil réservé.</p>'
        }</section>`
    } else if (tab === 'messages') {
      const msgStatus = (m) => {
        if (!result.external) return '<span class="badge" data-tone="muted">Local</span>'
        if (m.sent) return '<span class="badge" data-tone="ok">Envoyé</span>'
        if ((m.tries || 0) >= 8) return '<span class="badge" data-tone="danger">Échec</span>'
        return '<span class="badge" data-tone="warn">En attente</span>'
      }
      view = `<section class="panel"><h2>${result.external ? 'E-mails de location' : 'Messages locaux'}</h2><p>${result.external ? 'Historique des 50 derniers e-mails envoyés par le module de location.' : 'Aucun e-mail externe en mode local.'}</p><div class="rent-messages">${
        result.messages
          .map(
            (m) =>
              `<details class="rent-accordion"><summary class="control"><span class="rent-msg-title"><strong>${e(m.subject)}</strong><small>${e(m.recipient)}</small>${msgStatus(m)}</span></summary><div class="rent-accordion-body"><pre class="rent-mail-body">${e(m.body)}</pre></div></details>`,
          )
          .join('') || '<p class="rent-empty">Aucun message enregistré.</p>'
      }</div></section>`
    } else if (tab === 'parc' && selected) {
      const conf = s['p:' + slug] || {
        rates: [0, 0, 0],
        deposit: 0,
        pc: [1, 2].includes(selected.category),
      }
      view = `<form class="panel" data-kind="product"><h2>${e(selected.name)}</h2><p>Tarifs de location par appareil en CHF</p>
 <div class="grid">${['Jour', '7 jours', '30 jours'].map((l, i) => cash('t' + i, l, conf.rates[i])).join('')}${cash('deposit', 'Caution', conf.deposit)}</div>
 <label class="rent-check-inline"><input type="checkbox" name="pc" ${conf.pc ? 'checked' : ''}><span>Proposer une configuration logicielle</span></label>
 <div class="rent-unit-row rent-unit-head"><strong>Exemplaires (${units.filter((u) => u.slug === slug).length})</strong><select id="rentAll" aria-label="Appliquer à tous"><option value="">Appliquer à tous…</option>${choices('')}</select></div>
 ${units
   .filter((u) => u.slug === slug)
   .map(
     (u) =>
       `<div class="rent-unit-row line"><div class="rent-item-main"><b>${e(u.identifier)}</b><small>${e(u.label)}</small></div><select aria-label="${e(u.identifier)}" name="mode${u.id}">${choices(u.mode)}</select></div>`,
   )
   .join('')}
 <div class="rent-form-actions"><a class="nav-pill-link" href="#locations/parc">Annuler</a>${submit()}</div></form>`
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
      view = `<form class="panel rent-sections" data-kind="catalog"><h2>Systèmes</h2><p>Le premier système est présélectionné. Pour retirer une entrée, effacez son nom puis enregistrez.</p>${[...s.systems, ''].map((v) => row(v, false)).join('')}<h2>Logiciels</h2>${[...s.apps, ''].map((v) => row(v, true)).join('')}<div class="rent-form-actions">${submit()}</div></form>`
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
      view = `<form class="panel" data-kind="template"><h2>Listes de contrôle</h2><div class="rent-filter-pills">${result.categories.map((n, i) => (i && i < 6 ? `<a href="#locations/controles/${i}" class="rent-filter-pill ${category === i ? 'active' : ''}">${e(n)}</a>` : '')).join('')}</div><p>Les réglages du groupe sont ajoutés automatiquement. Effacez un libellé pour supprimer une étape.</p>
      <div class="grid rent-two-col">${['before', 'after'].map((key) => `<div><h3>${key === 'before' ? 'Avant la remise' : 'Au retour'}</h3>${[...t[key], { name: '' }].map((task) => `<div class="line rent-task-row" data-task="${key}"><input aria-label="Étape" name="task" maxlength="120" placeholder="Ajouter une étape" value="${e(task.name)}"><label class="rent-check-inline"><input type="checkbox" ${task.required ? 'checked' : ''}><span>Obligatoire</span></label></div>`).join('')}</div>`).join('')}</div><div class="rent-form-actions">${submit()}</div></form>`
    } else if (tab === 'regles') {
      view = `<form class="panel rent-sections" data-kind="rules"><h2>Réservations</h2><div class="grid">${num('gap', 'Jours entre deux locations', s.gap)}${num('quoteHours', 'Validité du devis (heures)', s.quoteHours)}${num('onlineHours', 'Stripe et Bitcoin (heures)', s.onlineHours)}${num('transferDays', 'Virement (jours ouvrés)', s.transferDays)}</div><h2>Services en CHF</h2><div class="grid">${cash('delivery', 'Livraison', s.delivery)}${cash('collection', 'Récupération', s.collection)}${cash('setup', 'Installation', s.setup)}</div><h2>Retours</h2><p>Rappel le jour du retour et délais supplémentaires en jours. Toute pénalité nécessite une validation.</p><div class="grid">${num('pre', 'Avant le retour', s.reminders[0])}${num('first', 'Première relance', s.reminders[1])}${num('last', 'Relance prioritaire', s.reminders[2])}${cash('lateFee', 'CHF / appareil / jour', s.lateFee)}</div><div class="rent-form-actions">${submit()}</div></form>`
    } else {
      view = `<section class="panel rent-table"><div class="rent-table-head"><span>Modèle</span><span>Disponibilité location</span></div>
 ${products
   .map((p) => {
     const list = units.filter((u) => u.slug === p.slug),
       n = list.filter((u) => u.mode !== 'sale').length
     return `<div class="rent-item-row" data-filter="${e(p.name)}"><div class="rent-item-main"><strong>${e(p.name)}</strong><small>${list.length} en parc${!p.published ? ' · Non publié' : ''}</small></div><div class="rent-item-meta">${n ? `<span class="badge" data-tone="ok">${n} à louer · ${money(s['p:' + p.slug].rates[0])} / j</span>` : '<span class="badge" data-tone="muted">Vente seule</span>'}<a class="rent-row-action" href="#locations/parc/${e(p.slug)}">Configurer →</a></div></div>`
   })
   .join('')}</section>`
    }
    const tabs = {
      dossiers: 'Dossiers',
      calendrier: 'Calendrier',
      parc: 'Parc',
      messages: 'Messages',
    }
    const isSecondary = tab === 'messages'
    const actions =
      `<a role="menuitem" href="#locations/messages" ${tab === 'messages' ? 'aria-current="page"' : ''}><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 5h18v14H3z M3 6l9 7 9-7"/></svg>Messages locaux</a>` +
      `<a role="menuitem" href="#parametres/locations/regles"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h5 M12 6h9 M3 18h10 M17 18h4 M8 4h4v4H8z M13 16h4v4h-4z"/></svg>Paramètres de location</a>`
    const linkTab = (k) =>
      `<a class="${k === tab ? 'active' : ''}" href="#locations/${k}">${tabs[k]}</a>`
    const showSearch =
      (tab === 'parc' && !selected) || (tab === 'dossiers' && !current && result.records.length > 0)
    const searchPlaceholder =
      tab === 'parc' ? 'Rechercher un modèle' : 'Rechercher un dossier ou client'
    const topBack =
      (tab === 'dossiers' && current) || tab === 'nouvelle'
        ? backLink('#locations/dossiers', 'Retour aux dossiers')
        : tab === 'parc' && selected
          ? backLink('#locations/parc', 'Retour au parc')
          : ''
    const showCreate = tab === 'dossiers' && !current
    const heading = isFile ? topBack : `${topBack}<div class="orders-top"><h1>${tab === 'nouvelle' ? 'Nouvelle location' : 'Locations'}</h1>${
      showSearch
        ? `<label class="find-order"><svg aria-hidden="true"><use href="#search"/></svg><input type="search" id="rentSearch" placeholder="${searchPlaceholder}" aria-label="${searchPlaceholder}"></label>`
        : ''
    }<div class="rent-top-actions">${showCreate ? '<a class="basket-save rent-new-btn" href="#locations/nouvelle">+ Nouvelle location</a>' : ''}<div class="stock-menu">
      <button type="button" class="stock-toggle ${isSecondary ? 'is-active' : ''}" id="rentalActions" aria-haspopup="menu" aria-expanded="false" aria-controls="rentalActionMenu">
        <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>${isSecondary ? 'Actions · ' + tabs[tab] : 'Actions'}
      </button>
      <div id="rentalActionMenu" class="stock-popup" role="menu" aria-labelledby="rentalActions" hidden>${actions}</div>
    </div></div></div>
    ${tab === 'nouvelle' ? '' : `<nav aria-label="Locations" class="stats-tabs rent-subnav">${['dossiers', 'calendrier', 'parc'].map(linkTab).join('')}${isSecondary ? `<a class="active" href="#locations/${tab}">${tabs[tab]}</a>` : ''}</nav>`}
    `
    const warnings = result.warnings.filter(w => !isFile || w.id === current.id)
    root.innerHTML = `${heading}${warnings.map((w) => `<p class="warning"><a href="#locations/dossiers/${w.id}">${e(w.ref || 'L-' + w.id)} · ${e(w.text)}</a></p>`).join('')}${view}`
    rentalMenuEvents?.abort()
    rentalMenuEvents = new AbortController()
    if (!isFile) bindActionMenu(root.querySelector('.stock-menu'), rentalMenuEvents.signal)
    if ($('rentJump')) {
      $('rentJump').onclick = () => {
        $('rentDevices').focus({ preventScroll: true })
        $('rentDevices').scrollIntoView()
      }
    }
    bindRentalOperations(root, current)
    const applyListFilter = () => {
      const q = ($('rentSearch')?.value || '').toLowerCase()
      root.querySelectorAll('[data-filter]').forEach((x) => {
        const matchText = x.dataset.filter.toLowerCase().includes(q)
        const matchBucket =
          !x.dataset.bucket ||
          rentalStatusFilter === 'all' ||
          x.dataset.bucket === rentalStatusFilter
        x.hidden = !(matchText && matchBucket)
      })
    }
    if ($('rentSearch')) $('rentSearch').oninput = applyListFilter
    for (const btn of root.querySelectorAll('[data-status-filter]'))
      btn.onclick = () => {
        rentalStatusFilter = btn.dataset.statusFilter
        for (const b of root.querySelectorAll('[data-status-filter]'))
          b.classList.toggle('active', b === btn)
        applyListFilter()
      }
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
    if (tab === 'nouvelle' && $('rentCreateLines')) {
      const rentable = products.filter(
        (p) => p.published && s['p:' + p.slug] && units.some((u) => u.slug === p.slug && u.mode !== 'sale'),
      )
      const systemsList = s.systems.map((o) => o.split('|')[0])
      const appsList = s.apps.map((o) => {
        const [name, , ...rules] = o.split('|')
        return { name, rules }
      })
      const variantsFor = (slugKey) => {
        const map = new Map()
        for (const u of units) {
          if (u.slug !== slugKey || u.mode === 'sale') continue
          const prev = map.get(u.variant) || { id: u.variant, label: u.label, count: 0 }
          prev.count++
          map.set(u.variant, prev)
        }
        return [...map.values()]
      }
      const addCreateRow = () => {
        const wrap = document.createElement('div')
        wrap.className = 'rent-create-line line'
        wrap.innerHTML = `<div class="grid">
          <label>Modèle<select data-c-slug>${rentable.map((p) => `<option value="${e(p.slug)}">${e(p.name)}</option>`).join('')}</select></label>
          <label>Configuration<select data-c-variant></select></label>
          <label>Quantité<input type="number" min="1" max="500" value="1" data-c-qty required></label>
        </div>
        <div data-c-pc hidden>
          <div class="grid">
            <label>Système<select data-c-os>${systemsList.map((os) => `<option value="${e(os)}">${e(os)}</option>`).join('')}</select></label>
            <label>Langue<input data-c-lang value="Français" maxlength="100"></label>
            <label>Clavier logiciel<input data-c-kb value="Français (Suisse)" maxlength="100"></label>
          </div>
          <div class="rent-checks" data-c-apps></div>
          <label>Autres logiciels (facultatif)<input data-c-extra maxlength="500" placeholder="Ex. GIMP, Zoom…"></label>
        </div>
        <div class="rent-create-row-foot"><button type="button" class="rent-danger" data-c-del>Retirer cette ligne</button></div>`
        const syncRow = () => {
          const slugVal = wrap.querySelector('[data-c-slug]').value
          const vs = variantsFor(slugVal)
          const vsel = wrap.querySelector('[data-c-variant]')
          vsel.innerHTML =
            '<option value="">Toutes configurations (auto)</option>' +
            vs.map((v) => `<option value="${v.id}">${e(v.label)} (${v.count})</option>`).join('')
          const pcBox = wrap.querySelector('[data-c-pc]')
          const isPc = !!s['p:' + slugVal]?.pc
          pcBox.hidden = !isPc
          if (isPc) {
            const osVal = wrap.querySelector('[data-c-os]').value
            const appsBox = wrap.querySelector('[data-c-apps]')
            const checked = new Set(
              [...appsBox.querySelectorAll('input:checked')].map((x) => x.value),
            )
            appsBox.innerHTML = appsList
              .map((a) => {
                const blocked = a.rules.includes('-' + osVal)
                return `<label class="rent-check-chip"><input type="checkbox" value="${e(a.name)}" ${checked.has(a.name) && !blocked ? 'checked' : ''} ${blocked ? 'disabled' : ''}><span>${e(a.name)}${blocked ? ' (incompatible)' : ''}</span></label>`
              })
              .join('')
          }
          const rows = $('rentCreateLines').querySelectorAll('.rent-create-line')
          rows.forEach((r) => (r.querySelector('[data-c-del]').hidden = rows.length <= 1))
        }
        wrap.querySelector('[data-c-slug]').onchange = syncRow
        wrap.querySelector('[data-c-os]').onchange = syncRow
        wrap.querySelector('[data-c-del]').onclick = () => {
          wrap.remove()
          const rows = $('rentCreateLines').querySelectorAll('.rent-create-line')
          rows.forEach((r) => (r.querySelector('[data-c-del]').hidden = rows.length <= 1))
        }
        $('rentCreateLines').append(wrap)
        syncRow()
      }
      addCreateRow()
      $('rentAddLine').onclick = addCreateRow
      const startEl = root.querySelector('#rentCreateForm [name=start]')
      const endEl = root.querySelector('#rentCreateForm [name=end]')
      startEl.onchange = () => {
        endEl.min = startEl.value
        if (endEl.value < startEl.value) endEl.value = startEl.value
      }
    }
    if (terms) {
      const syncTerms = () => {
        const upfront = ['advance', 'part'].includes(terms.value)
        $('rentAdvance').hidden = terms.value !== 'part'
        for (const method of ['cash', 'card', 'bitcoin']) {
          const cb = root.querySelector(`[name=methods][value=${method}]`)
          if (!cb) continue
          const blocked =
            upfront &&
            (method === 'cash' ||
              (result.external && method === 'card' && !result.card) ||
              (result.external && method === 'bitcoin' && !result.bitcoin))
          cb.disabled = blocked
          cb.closest('label').hidden = blocked
        }
      }
      terms.onchange = syncTerms
      syncTerms()
    }
    root.onsubmit = async (ev) => {
      ev.preventDefault()
      const form = ev.target,
        f = Object.fromEntries(new FormData(form)),
        action = form.dataset.kind
      const cents = (k) => Math.round(Number(f[k]) * 100)
      let payload = { action }
      if (action === 'create') {
        const lines = [...form.querySelectorAll('.rent-create-line')].map((row) => {
          const slugVal = row.querySelector('[data-c-slug]').value
          const varVal = row.querySelector('[data-c-variant]').value
          const qtyVal = Math.max(1, Math.round(Number(row.querySelector('[data-c-qty]').value)))
          const item = {
            slug: slugVal,
            qty: qtyVal,
            ...(varVal ? { variant: Number(varVal) } : {}),
          }
          if (s['p:' + slugVal]?.pc) {
            Object.assign(item, {
              os: row.querySelector('[data-c-os]').value,
              language: row.querySelector('[data-c-lang]').value.trim() || 'Français',
              keyboard: row.querySelector('[data-c-kb]').value.trim() || 'Français (Suisse)',
              apps: [...row.querySelectorAll('[data-c-apps] input:checked')].map((c) => c.value),
              extra: row.querySelector('[data-c-extra]').value.trim(),
            })
          }
          return item
        })
        Object.assign(payload, {
          start: f.start,
          end: f.end,
          lines,
          delivery: !!f.delivery,
          collection: !!f.collection,
          setup: !!f.setup,
          name: f.name,
          email: f.email,
          phone: f.phone || '',
          address: f.address || '',
          note: f.note || '',
        })
      }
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
      if (['quote', 'revise'].includes(action) && !form.reportValidity()) return
      if (action === 'cancel') {
        const confirmed = await askDecision('Annuler cette location ?', 'Annuler le dossier', {
          message: 'Le matériel réservé sera libéré.',
          cancel: 'Conserver',
          danger: true,
        })
        if (!confirmed) return
      }
      if (['quote', 'revise'].includes(action))
        Object.assign(payload, {
          total: cents('total'),
          deposit: cents('deposit'),
          hours: +f.hours,
          message: f.message,
          ...(action === 'quote'
            ? { quantities: new FormData(form).getAll('qty').map(Number) }
            : {}),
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
    if (input) {
      rentalStockDirty = true
      formDirty = false
      if (input.action === 'operate') $('rentDevices')?.scrollIntoView()
      showNotice(
        result.skipped.length ? 'Contrôles manquants · ' + result.skipped.join(', ') : 'Enregistré',
        { error: result.skipped.length > 0 },
      )
    }
  } catch (err) {
    if (!input && location.hash === hash) root.textContent = err.message
    showNotice(err.message, { error: true })
  }
}

async function rentalSettingsView(box, tab = 'regles', slug = '', input = null) {
  const hash = location.hash
  const e = (v) =>
    String(v ?? '')
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
  const num = (name, label, value, step = 1) =>
    `<label>${label}<input required type="number" min="0" step="${step}" name="${name}" value="${value}"></label>`
  const cash = (k, l, v) => num(k, l, v / 100, 0.01)
  const form = $('settingForm')
  const actionsBar = form.querySelector('.setting-actions')
  const canEdit = data.rights.includes('settings')
  try {
    let result = rentalSettingsCache
    if (input || !result) {
      if (!result) actionsBar.hidden = true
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
      result = await response.json()
      if (!data || location.hash !== hash) return
      if (!response.ok) {
        if (response.status === 401) return lock('Session expirée.')
        throw Error(result.error)
      }
      rentalSettingsCache = result
    }
    const s = result.settings
    const subTabs = [
      ['regles', 'Réglages'],
      ['catalogue', 'Logiciels'],
      ['controles', 'Contrôles'],
    ]
    let navEl = box.querySelector(':scope > .rent-subnav')
    let bodyEl = box.querySelector(':scope > .rent-settings-body')
    if (!navEl || !bodyEl) {
      box.innerHTML = `<nav aria-label="Paramètres des locations" class="stats-tabs rent-subnav">${subTabs
        .map(
          ([k, label]) =>
            `<a data-subtab="${k}" href="#parametres/locations/${k}${k === 'controles' ? '/1' : ''}">${label}</a>`,
        )
        .join('')}</nav><div class="rent-settings-body"></div>`
      navEl = box.querySelector(':scope > .rent-subnav')
      bodyEl = box.querySelector(':scope > .rent-settings-body')
    }
    for (const a of navEl.querySelectorAll('a[data-subtab]'))
      a.classList.toggle('active', a.dataset.subtab === tab)

    const systems = s.systems.map((o) => o.split('|'))
    const optionRow = (item, app) => {
      const [name, price, ...rules] = item.split('|')
      return `<div class="grid line rent-option-row" data-option="${app ? 'apps' : 'systems'}"><label>${app ? 'Logiciel' : 'Système'}<input name="name" maxlength="64" value="${e(name)}" placeholder="${app ? 'Ex. GIMP' : 'Ex. Ubuntu'}"></label>${cash('price', 'CHF par appareil', Number(price || 0))}${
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
      }${canEdit ? `<button type="button" class="control rent-danger rent-row-del" data-del-row aria-label="Supprimer cette ligne">Supprimer</button>` : ''}</div>`
    }
    const taskRow = (key, task) =>
      `<div class="line rent-task-row" data-task="${key}"><input aria-label="Étape" name="task" maxlength="120" placeholder="Libellé de l’étape" value="${e(task.name)}"><div class="rent-task-foot"><label class="rent-check-inline"><input type="checkbox" ${task.required ? 'checked' : ''}><span>Obligatoire</span></label>${canEdit ? `<button type="button" class="control rent-danger rent-row-del" data-del-row aria-label="Supprimer cette étape">Supprimer</button>` : ''}</div></div>`

    let body = ''
    if (tab === 'catalogue') {
      body = `<div class="rent-sections"><div class="rent-section-head"><h3>Systèmes</h3>${canEdit ? `<button type="button" class="control rent-add-btn" data-add-option="systems">+ Ajouter un système</button>` : ''}</div><p>Le premier système est présélectionné.</p><div class="rent-option-list" data-list="systems">${s.systems.map((v) => optionRow(v, false)).join('')}</div><div class="rent-section-head rent-section-split"><h3>Logiciels</h3>${canEdit ? `<button type="button" class="control rent-add-btn" data-add-option="apps">+ Ajouter un logiciel</button>` : ''}</div><div class="rent-option-list" data-list="apps">${s.apps.length ? s.apps.map((v) => optionRow(v, true)).join('') : '<p class="rent-empty-hint">Aucun logiciel configuré.</p>'}</div></div>`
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
      body = `<div class="rent-filter-pills">${result.categories.map((n, i) => (i && i < 6 ? `<a href="#parametres/locations/controles/${i}" class="rent-filter-pill ${category === i ? 'active' : ''}">${e(n)}</a>` : '')).join('')}</div><p>Les réglages du groupe sont ajoutés automatiquement.</p>
      <div class="grid rent-two-col">${['before', 'after']
        .map(
          (key) =>
            `<div><div class="rent-section-head"><h3>${key === 'before' ? 'Avant la remise' : 'Au retour'}</h3>${canEdit ? `<button type="button" class="control rent-add-btn" data-add-task="${key}">+ Ajouter</button>` : ''}</div><div class="rent-task-list" data-task-list="${key}">${t[key].map((task) => taskRow(key, task)).join('')}</div></div>`,
        )
        .join('')}</div>`
    } else {
      body = `<div class="rent-sections"><h3>Réservations</h3><div class="grid">${num('gap', 'Jours entre deux locations', s.gap)}${num('quoteHours', 'Validité du devis (heures)', s.quoteHours)}${num('onlineHours', 'Stripe et Bitcoin (heures)', s.onlineHours)}${num('transferDays', 'Virement (jours ouvrés)', s.transferDays)}</div><h3>Services en CHF</h3><div class="grid">${cash('delivery', 'Livraison', s.delivery)}${cash('collection', 'Récupération', s.collection)}${cash('setup', 'Installation', s.setup)}</div><h3>Retours</h3><p>Rappel le jour du retour et délais supplémentaires en jours. Toute pénalité nécessite une validation.</p><div class="grid">${num('pre', 'Avant le retour', s.reminders[0])}${num('first', 'Première relance', s.reminders[1])}${num('last', 'Relance prioritaire', s.reminders[2])}${cash('lateFee', 'CHF / appareil / jour', s.lateFee)}</div></div>`
    }
    bodyEl.innerHTML = body
    const syncDelButtons = () => {
      if (tab === 'catalogue') {
        const sysRows = [...bodyEl.querySelectorAll('[data-option="systems"]')]
        for (const row of sysRows) {
          const del = row.querySelector('[data-del-row]')
          if (del) del.disabled = sysRows.length <= 1
        }
      } else if (tab === 'controles') {
        for (const key of ['before', 'after']) {
          const rows = [...bodyEl.querySelectorAll(`[data-task="${key}"]`)]
          for (const row of rows) {
            const del = row.querySelector('[data-del-row]')
            if (del) del.disabled = rows.length <= 1
          }
        }
      }
    }
    syncDelButtons()
    if (canEdit) {
      for (const btn of bodyEl.querySelectorAll('[data-add-option]')) {
        btn.onclick = () => {
          const key = btn.dataset.addOption
          const list = bodyEl.querySelector(`[data-list="${key}"]`)
          list.querySelector('.rent-empty-hint')?.remove()
          list.insertAdjacentHTML('beforeend', optionRow('', key === 'apps'))
          syncDelButtons()
          formDirty = true
          list.lastElementChild?.querySelector('input[name="name"]')?.focus()
        }
      }
      for (const btn of bodyEl.querySelectorAll('[data-add-task]')) {
        btn.onclick = () => {
          const key = btn.dataset.addTask
          const list = bodyEl.querySelector(`[data-task-list="${key}"]`)
          list.insertAdjacentHTML('beforeend', taskRow(key, { name: '', required: false }))
          syncDelButtons()
          formDirty = true
          list.lastElementChild?.querySelector('input[name="task"]')?.focus()
        }
      }
      bodyEl.onclick = (ev) => {
        const del = ev.target.closest('[data-del-row]')
        if (!del || del.disabled) return
        const row = del.closest('[data-option], [data-task]')
        if (!row) return
        const parent = row.parentElement
        row.remove()
        if (parent?.dataset.list === 'apps' && !parent.querySelector('[data-option="apps"]'))
          parent.innerHTML = '<p class="rent-empty-hint">Aucun logiciel configuré.</p>'
        syncDelButtons()
        formDirty = true
      }
    }
    for (const field of bodyEl.querySelectorAll('input,select,textarea')) field.disabled = !canEdit
    actionsBar.hidden = !canEdit
    $('settingCancel').onclick = () => {
      formDirty = false
      rentalSettingsView(box, tab, slug)
    }
    form.onsubmit = async (ev) => {
      ev.preventDefault()
      if (!canEdit) return
      const f = Object.fromEntries(new FormData(form))
      const cents = (k) => Math.round(Number(f[k]) * 100)
      let payload
      if (tab === 'catalogue') {
        payload = { action: 'catalog' }
        for (const key of ['systems', 'apps']) {
          payload[key] = [...bodyEl.querySelectorAll('[data-option=' + key + ']')]
            .map((row) => ({
              name: row.querySelector('[name=name]').value.trim(),
              price: Math.round(+row.querySelector('[name=price]').value * 100),
              rules: [...row.querySelectorAll('[data-os]')]
                .filter((o) => o.value)
                .map((o) => o.value + o.dataset.os),
            }))
            .filter((o) => o.name)
        }
      } else if (tab === 'controles') {
        payload = { action: 'template', category: Number(slug) || 1 }
        for (const k of ['before', 'after'])
          payload[k] = [...bodyEl.querySelectorAll('[data-task=' + k + ']')]
            .map((row) => ({
              name: row.querySelector('input').value.trim(),
              required: row.querySelector('[type=checkbox]').checked,
            }))
            .filter((t) => t.name)
      } else {
        payload = {
          action: 'rules',
          gap: +f.gap,
          delivery: cents('delivery'),
          collection: cents('collection'),
          setup: cents('setup'),
          lateFee: cents('lateFee'),
          reminders: [+f.pre, +f.first, +f.last],
          onlineHours: +f.onlineHours,
          transferDays: +f.transferDays,
          quoteHours: +f.quoteHours,
        }
      }
      await rentalSettingsView(box, tab, slug, payload)
    }
    if (input) {
      rentalStockDirty = true
      formDirty = false
      showNotice('Enregistré')
    }
  } catch (err) {
    if (!input && location.hash === hash) box.textContent = err.message
    showNotice(err.message, { error: true })
  }
}

function rentalEquipment(r, e, hasFinance) {
  const config = rentalConfiguration(r.groups[0])
  const shared = config && r.groups.length > 1 && r.groups.every(g => rentalConfiguration(g) === config)
  const lines = r.groups.map((g, i) => {
    const variant = g.variantLabel && g.variantLabel !== 'Configuration standard' ? g.variantLabel : ''
    const software = shared ? '' : rentalConfiguration(g)
    const requests = [...(g.review || []), g.extra].filter(Boolean)
    return `<div class="rent-line">
      <div><strong>${g.qty} × ${e(g.name)}</strong>
        ${r.groups.length > 1 ? `<small class="rent-group">Groupe ${i + 1}</small>` : ''}
        ${variant ? `<small>${e(variant)}</small>` : ''}
        ${software ? `<small>${e(software)}</small>` : ''}
        ${requests.length ? `<small>Sur demande · ${e(requests.join(', '))}</small>` : ''}
      </div>
      <strong class="rent-price">${money(g.price)}</strong>
    </div>`
  })
  return `<section class="panel rent-equipment">
    <h2>Matériel</h2>
    ${shared ? `<div class="rent-config"><svg aria-hidden="true"><use href="#check"/></svg><span>${e(config)}</span></div>` : ''}
    ${lines.join('')}
    ${rentalCharges(r).map(([label, amount]) => `<div class="rent-amount"><span>${label}</span><b class="rent-price">${money(amount)}</b></div>`).join('')}
    <div class="rent-amount rent-summary-total"><b>${r.status === 'request' ? 'Estimation' : 'Total'}</b>
      <strong class="rent-total-amount">${money(r.total)}</strong>
    </div>
    ${!hasFinance ? `<div class="rent-amount">Caution remboursable<b>${money(r.deposit)}</b></div>
      ${r.terms && r.status !== 'cancelled' ? `<p>${rentTerms[r.terms]}${r.upfront ? ' · À régler à l’avance ' + money(r.upfront) : ''}</p>` : ''}` : ''}
  </section>`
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
    html += `<form class="panel" data-kind="penalty"><h2>Retard · ${money(fee)} proposés</h2><p>Modifiez le montant ou indiquez zéro pour renoncer aux frais. Aucun prélèvement automatique.</p><div class="row rent-inline-form"><input aria-label="Pénalité CHF" type="number" step=".01" min="0" max="${fee / 100}" name="amount" value="${fee / 100}" required>${submit('Valider la décision')}</div></form>`
  for (const state of new Set(items.map((a) => a.state))) {
    const group = items.filter((a) => a.state === state)
    const stage = state === 'reserved' ? 'before' : state === 'returned' ? 'after' : null
    const can = editable && moves[state]
    html += `<form class="panel" data-kind="operate" data-state="${state}">
      <div class="row between rent-op-head">
        <h2>${group[0].label} · ${group.length}</h2>
        ${can ? '<label class="rent-check-inline"><input type="checkbox" data-all><span>Tout sélectionner</span></label>' : ''}
      </div>
      ${stage && can ? '<p>* Contrôles obligatoires. Les appareils incomplets restent à cette étape.</p>' : ''}
      ${group.map((a, index) => {
        const variant = a.variantLabel && a.variantLabel !== 'Configuration standard' ? a.variantLabel : ''
        const photos = result.photos.filter(p => p.rental === r.id && p.unit === a.unit)
        return `<div class="line rent-op-unit">
          <label class="rent-unit-title">
            ${can ? `<input type="checkbox" name="unit" value="${a.unit}">` : ''}
            <span><b>${e(a.identifier)}</b> · ${e(a.name)} <small class="rent-group">Groupe ${a.group + 1}</small>
            ${variant ? `<small>${e(variant)}</small>` : ''}</span>
          </label>
          ${stage && can && a.tasks[stage].length ? `
            <button type="button" class="rent-expand" aria-controls="checks-${a.unit}" aria-expanded="${index === 0}">
              Contrôles <span></span><svg aria-hidden="true"><use href="#chev"/></svg>
            </button>
            <div class="rent-checks" id="checks-${a.unit}" role="group" aria-label="Contrôles de ${e(a.identifier)}">
            ${a.tasks[stage].map((t, i) => `<label class="rent-check-chip">
              <input type="checkbox" name="check${a.unit}" value="${i}" ${a[stage]?.includes(String(i)) ? 'checked' : ''}>
              <span>${e(t.name)}${t.required ? '&nbsp;*' : ''}</span></label>`).join('')}
          </div>` : ''}
          <details class="rent-history">
            <summary>Historique et photos</summary>
            <div>
              ${(a.log || []).map(l => `<p>${e(l.state)} · ${new Date(l.at).toLocaleString('fr-CH')} · ${e(l.by)}${l.note ? ' · ' + e(l.note) : ''}</p>`).join('')}
              <div class="row rent-photos">${photos.map(p => rentalPhoto(p.id)).join('')}</div>
              <label>Ajouter une photo<input type="file" accept="image/*" data-upload="${a.unit}"></label>
            </div>
          </details>
        </div>`
      }).join('')}
      ${can ? `<div class="rent-op-footer">
        <label>Note pour la sélection<input name="note" maxlength="500"></label>
        ${['returned', 'out'].includes(state) ? '<label class="rent-check-inline"><input type="checkbox" name="damage"><span>Dommage constaté · envoyer en maintenance</span></label>' : ''}
        <div class="rent-selection"><output></output>${submit(can)}</div>
      </div>` : ''}
    </form>`
  }
  const available = items.filter((a) => ['reserved', 'ready'].includes(a.state))
  if (available.length)
    html += `<details class="panel rent-accordion"><summary class="control">Remplacer un appareil</summary><div class="rent-accordion-body">${available
      .map(
        (a) =>
          `<form data-kind="swap" class="rent-unit-row line"><input type="hidden" name="unit" value="${a.unit}"><label class="rent-swap-field"><span>${e(a.identifier)}${a.variantLabel && a.variantLabel !== 'Configuration standard' ? ' (' + e(a.variantLabel) + ')' : ''} →</span><select name="target" required><option value="">Choisir un exemplaire</option>${result.units
            .filter(
              (u) =>
                u.mode !== 'sale' &&
                u.slug === r.groups[a.group].slug &&
                (!r.groups[a.group].variant || u.variant === r.groups[a.group].variant) &&
                !items.some((it) => it.unit === u.id),
            )
            .map(
              (u) =>
                `<option value="${u.id}">${e(u.identifier)}${u.label && u.label !== 'Configuration standard' ? ' · ' + e(u.label) : ''}</option>`,
            )
            .join('')}</select></label>${submit('Remplacer')}</form>`,
      )
      .join('')}</div></details>`
  return html
}
function rentalPhoto(id) {
  return `<span class="rent-photo-chip">
    <button type="button" class="rent-row-action" data-photo="${id}">Photo #${id}</button>
    <button type="button" class="rent-photo-del" data-photo-del="${id}" aria-label="Supprimer photo #${id}">×</button>
  </span>`
}

function bindRentalOperations(root, current) {
  for (const all of root.querySelectorAll('[data-all]')) {
    const form = all.form
    const units = [...form.querySelectorAll('[name=unit]')]
    const button = form.querySelector('.primary')
    const label = button.textContent
    for (const toggle of form.querySelectorAll('.rent-expand')) {
      const checks = $(toggle.getAttribute('aria-controls'))
      const count = () => {
        const checked = checks.querySelectorAll('input:checked').length
        toggle.querySelector('span').textContent = checked + '/' + checks.querySelectorAll('input').length
      }
      count()
      checks.onchange = count
      toggle.onclick = () => {
        const open = toggle.getAttribute('aria-expanded') === 'true'
        toggle.setAttribute('aria-expanded', String(!open))
      }
    }
    const update = () => {
      const count = units.filter(unit => unit.checked).length
      all.checked = count === units.length
      all.indeterminate = count > 0 && !all.checked
      form.querySelector('output').textContent = 'Sélection · ' + count + ' / ' + units.length
      button.disabled = !count
      button.textContent = form.elements.damage?.checked ? 'Envoyer en maintenance' : label
    }
    form.onchange = ({ target }) => {
      if (target === all) units.forEach(x => (x.checked = all.checked))
      if (target.name.startsWith('check')) target.closest('.line').querySelector('[name=unit]').checked = true
      update()
    }
    update()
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
  for (const list of root.querySelectorAll('.rent-photos'))
    list.onclick = async (event) => {
      const button = event.target.closest('button')
      if (!button) return
      try {
        if (button.dataset.photoDel) {
          if (!(await askDecision('Supprimer cette photo ?', 'Supprimer', { danger: true }))) return
          await send({ action: 'delete', id: +button.dataset.photoDel })
          button.closest('.rent-photo-chip').remove()
          showNotice('Photo supprimée')
          return
        }
        const img = document.createElement('img')
        img.alt = 'État du matériel'
        img.src = (await send({ action: 'get', id: +button.dataset.photo })).image
        button.replaceWith(img)
      } catch (err) {
        showNotice(err.message, { error: true })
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
        const photo = await send({ id: current.id, unit: +input.dataset.upload, image })
        showNotice('Photo enregistrée')
        input.value = ''
        const photos = input.closest('.rent-history').querySelector('.rent-photos')
        photos.insertAdjacentHTML('beforeend', rentalPhoto(photo.id))
      } catch (err) {
        showNotice(err.message, { error: true })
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
  return `<section class="panel"><div class="row between rent-cal-head"><h2>${date(day(0))} – ${date(day(6))}.${day(6).slice(0, 4)}</h2>
 <div class="row rent-cal-nav"><a class="rent-filter-pill" aria-label="Semaine précédente" href="#locations/calendrier/${offset - 1}">←</a><a class="rent-filter-pill" href="#locations/calendrier">Aujourd’hui</a><a class="rent-filter-pill" aria-label="Semaine suivante" href="#locations/calendrier/${offset + 1}">→</a></div></div>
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
             ? `<a href="#locations/dossiers/${b.rental}" title="${e(b.name)} · ${e(b.label)}" class="${b.status === 'quote' ? 'pending' : ''}">${e(b.ref || 'L-' + b.rental)}</a>`
             : `<span class="${gap ? 'buffer' : ''}">${gap ? '•' : ''}</span>`
         })
         .join(''),
   )
   .join('')}</div>
 ${
   active.length
     ? '<div class="rent-legend"><span><i class="dot ok"></i>Réservation</span><span><i class="dot pending"></i>Devis en attente</span><span><i class="dot buffer"></i>Préparation</span></div>'
     : '<small>Aucune réservation cette semaine.</small>'
 }</section>`
}
