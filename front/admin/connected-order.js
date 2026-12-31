let shopPreferences
const savingLabel = () => 'Remise de paiement'

function resetDossier() {
  for (const d of document.querySelectorAll('dialog[open]')) d.close()
  shopPreferences = null
  order = null
  for (const id of [
    'orderRef',
    'orderContact',
    'orderAddress',
    'orderBilling',
    'orderNote',
    'assigned',
    'orderLines',
    'dispatchInfo',
    'mailHistory',
    'caseList',
    'composeRecipient',
    'docAddress',
    'docRef',
    'docLines',
    'docTotals',
    'addressName',
    'addressStreet',
    'addressCity',
    'addressRef',
    'parcelRows',
    'mailText',
    'mailPreviewSubject',
    'mailEnvelope',
    'printPaper',
  ])
    $(id)?.replaceChildren()
  for (const id of [
    'newCase',
    'contactClient',
    'editDispatch',
    'dispatchForm',
    'composeForm',
    'mailForm',
  ]) {
    $(id).onclick = null
    $(id).onsubmit = null
  }
  $('operations').querySelector('.op-buttons').replaceChildren()
}

function connectedOrder(o) {
  order = o
  renderOrder()
  $('trackDiscount').firstElementChild.textContent = savingLabel()
  if (o.archived || o.expired || stateOf(o)[0] === 'wait')
    $('orderState').textContent = o.expired ? 'Commande expirée' : stateOf(o)[1]
  if (o.archived || stateOf(o)[0] === 'wait') $('orderSteps').hidden = true
  $('orderNote').textContent = [
    o.archived
      ? 'Archive · Lecture seule'
      : o.archivedAt
        ? 'Commande archivée · Historique des paiements conservé'
        : '',
    'Commandée le ' + o.dates[0].split('-').reverse().join('.') + ' à ' + o.time,
    o.customerNote,
  ]
    .filter(Boolean)
    .join('\n')
  $('orderNote').hidden = false
  if (o.phone) $('orderContact').textContent += '\n' + o.phone
  if (!o.pickup && !o.street) $('orderAddress').textContent = o.deliveryLabel || 'Adresse non renseignée'
  if (o.handoff && o.pickup) $('orderAddress').textContent = o.handoff
  if (o.archived) {
    $('trackMode').textContent = o.deliveryLabel || 'Frais de livraison'
    const diff =
      o.amount - o.subtotalCents - Math.round(o.fee * 100) + (o.promo?.cents || 0) + o.manualCents
    $('trackDiscount').hidden = !diff
    $('trackDiscount').firstElementChild.textContent = 'Écart historique'
    $('trackSaving').textContent = money(diff)
  }
  const assigned = $('assigned')
  assigned.replaceChildren()
  for (const l of o.lines)
    if (l.units?.length) assigned.append(el('p', l.name + ' · ' + l.units.join(', ')))
  assigned.hidden = !assigned.childElementCount
  const ops = $('operations').querySelector('.op-buttons')
  ops.replaceChildren()
  orderActions(o, ops)
  if (
    data.role === 'superadmin' &&
    !o.archived &&
    !o.archivedAt &&
    (o.stage === 0 || o.cancelled) &&
    o.payment !== 'paid' &&
    o.payment !== 'refunded'
  ) {
    ops.append(
      button(
        'Archiver la commande',
        async () => {
          if (
            !(await askDecision('Annuler et archiver la commande ' + o.ref + ' ?', 'Archiver', {
              message: 'Cette commande est impayée. Les exemplaires réservés seront libérés et les tentatives de paiement conservées.',
              danger: true,
            }))
          )
            return
          await api('order', { action: 'delete', ref: o.ref, version: o.version })
          location.hash = 'commandes'
        },
        'danger-pill-btn',
      ),
    )
  }
  $('operations').hidden = !ops.childElementCount
  const save = (action, fields) => api('order', { action, ref: o.ref, version: o.version, ...fields })
  $('caseList').replaceChildren()
  const canOpen = !o.archived && !o.cancelled && o.stage === 3
  $('cases').hidden = !o.requests.length && !canOpen
  $('newCase').hidden = !canOpen
  $('newCase').onclick = () => {
    if ($('caseForm')) return
    const form = el('form', '', 'co-fields'),
      kind = el('select'),
      line = el('select'),
      reason = el('textarea')
    form.id = 'caseForm'
    for (const k of ['Garantie', 'Retour']) kind.add(new Option(k, k))
    o.lines.forEach((l, i) =>
      line.add(new Option([l.name, l.configuration].filter(Boolean).join(' · '), i)),
    )
    reason.required = true
    reason.maxLength = 2000
    for (const [text, input] of [
      ['Demande', kind],
      ['Article', line],
      ['Motif', reason],
    ]) {
      const label = el('label', text, 'wide')
      label.append(input)
      form.append(label)
    }
    form.append(
      button('Annuler', () => form.remove()),
      el('button', 'Enregistrer', 'basket-save'),
    )
    form.onsubmit = (e) => {
      e.preventDefault()
      save('open-case', { kind: kind.value, index: Number(line.value), reason: reason.value })
    }
    $('caseList').prepend(form)
  }
  drawCases(o, save)
  const info = $('dispatchInfo')
  info.replaceChildren()
  for (const [k, v] of [
    ['Montant reçu', o.received == null ? '' : money(o.received)],
    ['Rendez-vous', o.handoff],
    ['Préparation', o.preparation],
    ['Note interne', o.staffNote],
    ...o.parcels.map((p, i) => [
      'Colis ' + (i + 1) + (p.estimated ? ' · Poids à vérifier' : ''),
      [p.carrier, p.parcelRef].filter(Boolean).join(' ') || 'Suivi à renseigner',
    ]),
  ]) {
    if (v) {
      const line = el('p')
      line.append(el('b', k + ' · '), String(v))
      info.append(line)
    }
  }
  $('editDispatch').hidden = !!(o.archived || o.cancelled)
  $('editDispatch').onclick = () => editShipment(o, save)
  refreshDocuments()
  if (!info.childElementCount) info.append(el('p', 'Aucune instruction enregistrée.'))
  for (const [id, fn] of [
    ['invoiceDoc', () => openDocument(true)],
    ['deliveryDoc', () => openDocument(false)],
    ['addressDoc', () => showLabel(0)],
  ])
    $(id).onclick = fn
  $('correspondence').hidden = false
  $('contactClient').hidden = !!o.archived || !o.contactEmail || o.emailVerificationPending
  $('mailHistory').replaceChildren()
  $('mailHistory').className = 'rt-mail-history'
  if (o.emailVerificationPending) {
    const review = el('div', '', 'co-panel')
    review.append(el('b', 'Nouvelle adresse à vérifier'), el('p', o.contactEmail),
      el('p', 'Les anciens messages sont suspendus. Vérifiez cette adresse avec le client avant de reprendre les envois.'))
    if (data.role === 'superadmin') review.append(button('Confirmer l’adresse vérifiée', async () => {
      if (!(await askDecision('Adresse vérifiée avec le client ?', 'Confirmer', { message: o.contactEmail }))) return
      api('order', { action: 'confirm-email', ref: o.ref, version: o.version, recipient: o.contactEmail, confirmed: true })
    }, 'basket-save'))
    $('mailHistory').append(review)
  }
  const fmtMailTime = (ts) => {
    const d = new Date(ts)
    if (Number.isNaN(d.getTime())) return String(ts || '')
    return (
      d.toLocaleDateString('fr-CH', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
      ' · ' +
      d.toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })
    )
  }
  for (const m of o.mail || []) {
    if (o.archived || m.historical) {
      const card = el('div', '', 'rt-history-card rt-mail-card')
      const top = el('div', '', 'rt-history-top')
      const who = el('span', m.audience === 'team' ? 'Équipe' : 'Client', 'rt-history-badge')
      who.dataset.tone = 'info'
      const st = el('span', m.status === 'sent' ? 'Envoyé' : m.status || 'Archivé', 'rt-history-badge')
      st.dataset.tone = m.status === 'sent' ? 'ready' : 'warn'
      top.append(who, st)
      if (m.sent) top.append(el('time', fmtMailTime(m.sent), 'rt-history-time'))
      card.append(top)
      $('mailHistory').append(card)
      continue
    }
    const row = el('details', '', 'rt-mail-item')
    const sum = el('summary')
    const head = el('div', '', 'rt-mail-summary')
    const failedMail = !m.sent && !m.held && data.external && (m.attempts || 0) >= 8
    const st = el(
      'span',
      m.sent
        ? 'Envoyé'
        : m.held
          ? 'Suspendu'
          : failedMail
            ? 'Échec d’envoi'
            : data.external
              ? 'En attente'
              : 'Local',
      'rt-history-badge',
    )
    st.dataset.tone = m.sent ? 'ready' : failedMail ? 'danger' : data.external ? 'warn' : 'info'
    head.append(el('strong', m.subject), st, el('time', fmtMailTime(m.created), 'rt-history-time'))
    sum.append(head)
    const bodyWrap = el('div', '', 'rt-mail-body')
    const meta = el('div', '', 'rt-history-meta')
    meta.append(
      el('span', 'À : ' + m.recipient),
      el(
        'span',
        m.sent
          ? 'Envoyé'
          : m.held
            ? m.held
            : failedMail
              ? 'Échec après ' + m.attempts + ' tentatives'
              : data.external
                ? 'En attente d’envoi'
                : 'Enregistré localement',
      ),
    )
    bodyWrap.append(meta, el('p', m.body, 'rt-mail-text'))
    const foot = el('div', '', 'rt-mail-foot')
    if (m.invoice || m.delivery) {
      const files = el('div', '', 'rt-mail-files')
      if (m.invoice) files.append(el('span', 'Facture.pdf', 'option-pill'))
      if (m.delivery) files.append(el('span', 'Livraison.pdf', 'option-pill'))
      foot.append(files)
    }
    if (!m.held && !o.emailVerificationPending) foot.append(button('Renvoyer', () => composeMessage(o, save, m), 'nav-pill-link'))
    bodyWrap.append(foot)
    row.append(sum, bodyWrap)
    $('mailHistory').append(row)
  }
  if (!o.mail?.length) $('mailHistory').append(el('p', 'Aucun message enregistré.', 'rt-history-empty'))
  $('contactClient').onclick = () => composeMessage(o, save)
  $('trackTitle').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}

function editShipment(o, save) {
  $('actualReceived').disabled = o.payment !== 'paid'
  $('actualReceived').value = o.received == null ? '' : o.received / 100
  $('actualReceived').placeholder = money(o.totalCents)
  $('placedDate').value = o.dates[0]
  $('placedDate').max = o.dates[1] || promoToday()
  $('dispatchPhone').value = o.phone || ''
  for (const id of ['handoff', 'preparation', 'staffNote']) $(id).value = o[id] || ''
  $('handoffLabel').hidden = !o.pickup
  $('parcelFields').hidden = !!o.pickup
  const parcelRows = $('parcelRows')
  parcelRows.replaceChildren()
  function numberParcels() {
    for (const [index, row] of [...parcelRows.children].entries()) {
      row.querySelector('.parcel-carrier').firstChild.textContent =
        'Colis ' + (index + 1) + ' · Transporteur'
    }
  }
  function addParcel(p) {
    const row = el('div', '', 'co-fields')
    const carrier = el('label', 'Transporteur', 'parcel-carrier')
    const number = el('label', 'N° de suivi')
    carrier.append(Object.assign(el('input'), { value: p.carrier || '', maxLength: 90 }))
    number.append(Object.assign(el('input'), { value: p.parcelRef || '', maxLength: 120 }))
    row.append(carrier, number)
    if (!p.grams) {
      const rm = button('Retirer', () => {
        row.remove()
        numberParcels()
      })
      rm.setAttribute('aria-label', 'Retirer le colis')
      row.append(rm)
    }
    parcelRows.append(row)
    numberParcels()
    return carrier.querySelector('input')
  }
  if (!o.pickup) o.parcels.forEach(addParcel)
  $('addParcel').onclick = () => addParcel({}).focus()
  $('dispatchCancel').onclick = () => $('dispatchDialog').close()
  $('dispatchForm').onsubmit = (e) => {
    e.preventDefault()
    const rows = [...$('parcelRows').children].map((r) => r.querySelectorAll('input'))
    const parcels = rows.map(([a, b]) => ({ carrier: a.value.trim(), parcelRef: b.value.trim() }))
    save('dispatch', {
      placedDate: $('placedDate').value,
      received:
        $('actualReceived').value === '' ? null : Math.round($('actualReceived').valueAsNumber * 100),
      phone: $('dispatchPhone').value,
      handoff: $('handoff').value,
      preparation: $('preparation').value,
      staffNote: $('staffNote').value,
      parcels: o.pickup ? null : parcels,
    })
  }
  $('dispatchDialog').showModal()
}

function paymentResolutionActions(o, ops) {
  for (const c of o.paymentCases || []) {
    const panel = el('div', '', 'co-panel')
    const status = { 'refund-due': 'Remboursement à traiter', review: 'Paiement à rapprocher', refunded: 'Remboursement enregistré', closed: 'Rapprochement clôturé' }[c.status]
    panel.append(el('b', (checkoutMethods[c.method] || c.method) + ' · ' + status))
    panel.append(el('p', 'Référence prestataire : ' + c.providerRef + (c.cents === null ? '' : ' · ' + money(c.cents))))
    for (const h of c.history)
      panel.append(el('p', (h.outcome === 'refunded' ? 'Remboursé · ' + money(h.cents) : 'Aucun encaissement à rembourser') + ' · ' + h.reference + ' · ' + h.actor + ' · ' + new Date(h.created).toLocaleString('fr-CH')))
    if (['review','refund-due'].includes(c.status) && data.role === 'superadmin') {
      const form = el('form', '', 'co-fields')
      const outcome = el('select')
      if (c.canRefund) outcome.add(new Option('Remboursement effectué', 'refunded'))
      if (c.status === 'review') outcome.add(new Option('Aucun encaissement à rembourser', 'no-funds'))
      const amount = el('input')
      amount.type = 'number'
      amount.min = '0.01'
      amount.step = '0.01'
      amount.required = true
      amount.value = c.cents === null ? '' : (c.cents / 100).toFixed(2)
      amount.readOnly = c.cents !== null
      const reference = el('input')
      reference.required = true
      reference.maxLength = 200
      const confirmed = el('input')
      confirmed.type = 'checkbox'
      confirmed.required = true
      const field = (name, control) => {
        const label = el('label', name, 'wide')
        label.append(control)
        form.append(label)
        return label
      }
      field('Décision après vérification auprès du prestataire', outcome)
      const amountField = field('Montant effectivement remboursé (CHF)', amount)
      field('Référence externe unique (preuve de remboursement ou contrôle)', reference)
      field('Je confirme avoir vérifié l’opération chez le prestataire. Aucun remboursement ne sera déclenché ici.', confirmed)
      outcome.onchange = () => {
        amountField.hidden = amount.disabled = outcome.value !== 'refunded'
      }
      outcome.onchange()
      form.append(el('button', 'Enregistrer la résolution', 'basket-save'))
      form.onsubmit = (e) => {
        e.preventDefault()
        api('order', { action: 'payment-resolution', ref: o.ref, version: o.version, attempt: c.attempt,
          outcome: outcome.value, cents: amount.disabled ? 0 : Math.round(amount.valueAsNumber * 100),
          reference: reference.value.trim(), confirmed: confirmed.checked })
      }
      panel.append(form)
    }
    ops.append(panel)
  }
}

function orderActions(o, ops) {
  const act = (action, extra = {}) => api('order', { ref: o.ref, version: o.version, action, ...extra })
  const confirmAction = (title, action, primary = true) => {
    const btn = button(
      '',
      () => {
        ops.classList.add('op-confirming')
        ops.replaceChildren(
          el('b', title + ' ?'),
          button('Annuler', draw, 'nav-pill-link'),
          button('Confirmer', () => act(action), 'basket-save'),
        )
      },
      primary ? 'basket-save op-primary' : 'nav-pill-link op-secondary',
    )
    btn.append(title)
    if (primary)
      btn.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
    ops.append(btn)
  }
  ops.classList.remove('op-confirming')
  if (o.archived) return
  const online = data.external && ['card', 'bitcoin'].includes(o.method)
  paymentResolutionActions(o, ops)
  if (!online && o.cancelled && o.payment === 'paid')
    confirmAction('Enregistrer le remboursement externe', 'refund', true)
  if (!o.cancelled) {
    if (!online && o.payment === 'due') {
      confirmAction(
        ['card', 'bitcoin'].includes(o.method)
          ? 'Simuler la confirmation du paiement'
          : 'Confirmer l’encaissement',
        'paid',
        true,
      )
      if (['card', 'bitcoin'].includes(o.method)) confirmAction('Simuler un échec', 'failed', false)
    }
    if (o.stage < 3 && (o.payment === 'paid' || (o.method === 'cash' && o.stage < 2)))
      confirmAction(
        [
          'Commencer la préparation',
          o.pickup ? 'Prête au retrait' : 'Confirmer l’expédition',
          o.pickup ? 'Confirmer le retrait' : 'Confirmer la livraison',
        ][o.stage],
        'advance',
        true,
      )
  }
}
