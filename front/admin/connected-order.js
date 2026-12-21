let shopPreferences
const savingLabel = () => 'Remise de 10 %'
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
  if (o.archived || o.expired || stateOf(o)[0] === 'wait')
    $('orderState').textContent = o.expired ? 'Commande expirée' : stateOf(o)[1]
  if (o.archived || stateOf(o)[0] === 'wait') $('orderSteps').hidden = true
  $('orderNote').textContent = [
    o.archived ? 'Archive · Lecture seule' : '',
    o.dates[0].split('-').reverse().join('.') + ' · ' + o.time,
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
  for (const c of o.requests) {
    const row = el('div')
    row.append(el('b', c.kind + ' · ' + o.lines[c.index].name), el('p', c.reason), el('p', c.status))
    if (!o.cancelled && c.status !== 'Clôturée')
      row.append(
        button(c.status === 'En cours' ? 'Clôturer' : 'Prendre en charge', () =>
          save('claim', { claim: c.id, status: c.status === 'En cours' ? 'Clôturée' : 'En cours' }),
        ),
      )
    $('caseList').append(row)
  }
  const info = $('dispatchInfo')
  info.replaceChildren()
  for (const [k, v] of [
    ['Rendez-vous', o.handoff],
    ['Préparation', o.preparation],
    ['Note interne', o.staffNote],
    ...o.parcels.map((p, i) => [
      'Colis ' + (i + 1),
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
  const legacy = '/admin/orders/' + o.id
  if (o.archived) {
    const link = el('a', 'Ouvrir le dossier historique →', 'pref-link')
    link.href = legacy
    info.append(link)
  } else if (!info.childElementCount) info.append(el('p', 'Aucune instruction enregistrée.'))
  for (const [id, file, fn] of [
    ['invoiceDoc', 'invoice.pdf', () => openDocument(true)],
    ['deliveryDoc', 'delivery-slip.pdf', () => openDocument(false)],
    ['addressDoc', 'shipping-label.pdf', () => showLabel(0)],
  ])
    $(id).onclick = o.archived ? () => location.assign(legacy + '/' + file) : fn
  $('correspondence').hidden = false
  $('contactClient').hidden = !!o.archived
  $('mailHistory').replaceChildren()
  for (const m of o.mail || []) {
    if (o.archived) {
      $('mailHistory').append(
        el(
          'p',
          [
            m.audience === 'team' ? 'Équipe' : 'Client',
            m.status === 'sent' ? 'Envoyé' : m.status,
            m.sent,
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      )
      continue
    }
    const row = el('details')
    row.append(
      el('summary', m.subject + ' · ' + new Date(m.created).toLocaleString('fr-CH')),
      el(
        'small',
        m.recipient +
          ' · ' +
          (m.sent ? 'Envoyé' : data.external ? 'En attente d’envoi' : 'Enregistré localement'),
      ),
      el('p', m.body),
    )
    $('mailHistory').append(row)
  }
  if (!o.mail?.length) $('mailHistory').append(el('p', 'Aucun message enregistré.'))
  $('contactClient').onclick = () => composeMessage(o, save)
  $('trackTitle').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}
function editShipment(o, save) {
  for (const id of ['actualReceived', 'placedDate']) {
    $(id).disabled = true
    $(id).parentElement.hidden = true
  }
  $('dispatchPhone').value = o.phone || ''
  for (const id of ['handoff', 'preparation', 'staffNote']) $(id).value = o[id] || ''
  $('handoffLabel').hidden = !o.pickup
  $('parcelFields').hidden = !o.parcels.length
  $('addParcel').hidden = true
  $('parcelRows').replaceChildren()
  const rows = o.parcels.map((p, i) => {
    const row = el('div', '', 'co-fields')
    $('parcelRows').append(row)
    return ['carrier', 'parcelRef'].map((key, j) => {
      const label = el('label', j ? 'N° de suivi' : 'Colis ' + (i + 1) + ' · Transporteur')
      const field = Object.assign(el('input'), { value: p[key] || '', maxLength: j ? 120 : 90 })
      label.append(field)
      row.append(label)
      return field
    })
  })
  $('dispatchCancel').onclick = () => $('dispatchDialog').close()
  $('dispatchForm').onsubmit = (e) => {
    e.preventDefault()
    const parcels = rows.map(([a, b]) => ({ carrier: a.value.trim(), parcelRef: b.value.trim() }))
    save('dispatch', {
      phone: $('dispatchPhone').value,
      handoff: $('handoff').value,
      preparation: $('preparation').value,
      staffNote: $('staffNote').value,
      parcels: parcels.some((p) => p.carrier || p.parcelRef) ? parcels : null,
    })
  }
  $('dispatchDialog').showModal()
}
function orderActions(o, ops) {
  const act = (action, extra = {}) => api('order', { ref: o.ref, version: o.version, action, ...extra })
  const confirmAction = (title, action) =>
    ops.append(
      button(title, () => {
        ops.replaceChildren(
          el('b', title + ' ?'),
          button('Annuler', draw),
          button('Confirmer', () => act(action), 'basket-save'),
        )
      }),
    )
  if (o.archived) return
  const online = data.external && ['card', 'bitcoin'].includes(o.method)
  if (!online && o.cancelled && o.payment === 'paid')
    confirmAction('Enregistrer le remboursement externe', 'refund')
  if (!o.cancelled) {
    if (!online && o.payment === 'due') {
      confirmAction(
        ['card', 'bitcoin'].includes(o.method)
          ? 'Simuler la confirmation du paiement'
          : 'Confirmer l’encaissement',
        'paid',
      )
      if (['card', 'bitcoin'].includes(o.method)) confirmAction('Simuler un échec', 'failed')
    }
    if (o.stage < 3 && (o.payment === 'paid' || (o.method === 'cash' && o.stage < 2)))
      confirmAction(
        [
          'Commencer la préparation',
          o.pickup ? 'Prête au retrait' : 'Confirmer l’expédition',
          o.pickup ? 'Confirmer le retrait' : 'Confirmer la livraison',
        ][o.stage],
        'advance',
      )
  }
}
