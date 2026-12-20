// Keep the original assignment even after a returned unit goes on sale again.
const caseLabels = {
  new: 'À traiter',
  expected: 'Retour attendu',
  received: 'À contrôler',
  refused: 'Refusée',
  closed: 'Clôturée',
}
const activeCase = (r) => !['closed', 'refused'].includes(r.state)
const pendingRefund = (o) => o.requests.some((r) => r.refund && !r.recorded)
const recordedCents = (o) => o.requests.reduce((n, r) => n + (r.recorded ? r.refund : 0), 0)
const remainingCents = (o) =>
  Math.round(orderAmounts(o.method, o).total * 100) - o.requests.reduce((n, r) => n + (r.refund || 0), 0)
const caseTitle = (r) => r.kind + ' · ' + order.lines[r.index].name
const assignedLabel = (a) => a.group.name + ' · ' + (a.serial || a.unit.id)
function logCase(r, event) {
  ;(r.events ??= []).unshift({ time: swissDate.format(new Date()), event })
}
function refreshCases(r, event) {
  logCase(r, event)

  renderOrder()
  drawOperations()
  $('cases').scrollIntoView?.({ block: 'nearest' })
}
function caseSelect(label, options) {
  const select = document.createElement('select')
  select.required = true
  for (const [value, text] of options) select.add(new Option(text, value))
  caseField(label, select)
  return select
}
function caseField(text, input) {
  const label = makeText('label', text, 'wide')
  label.append(input)
  $('dialogFields').append(label)
  return input
}
function caseAction(box, key, label, fn, primary = false) {
  const button = actionButton(label, fn)
  button.dataset.caseAction = key
  button.className = primary ? 'basket-save' : 'case-secondary'
  box.append(button)
}
function eligibleAssignments() {
  return order.assigned.filter(
    (a) =>
      !a.returned &&
      a.unit.ref === order &&
      !order.requests.some(
        (r) => activeCase(r) && (r.assignment === a || (!r.assignment && r.index === a.index)),
      ),
  )
}
function newCase() {
  const choices = eligibleAssignments()
  actionDialog('Ouvrir une demande SAV', order.ref, 'Créer la demande', () => {
    const assignment = choices[Number(item.value)]
    if (!eligibleAssignments().includes(assignment))
      return 'Cet exemplaire ne peut plus être sélectionné.'
    if (!reason.value.trim()) return 'Indiquez le motif de la demande.'
    const r = {
      index: assignment.index,
      assignment,
      kind: kind.value,
      reason: reason.value.trim(),
      state: 'new',
    }
    order.requests.push(r)
    refreshCases(r, 'Demande créée')
    return
  })
  const item = caseSelect(
    'Exemplaire',
    choices.map((a, i) => [i, assignedLabel(a)]),
  )
  const kind = caseSelect('Demande', [
    ['Retour', 'Retour'],
    ['Garantie', 'Garantie'],
  ])
  const reason = caseField('Motif', field('Motif de la demande', ''))
  reason.maxLength = 500
}
function decideCase(r, accept) {
  actionDialog(
    accept ? 'Accepter la demande ?' : 'Refuser la demande ?',
    caseTitle(r),
    accept ? 'Accepter' : 'Refuser',
    () => {
      if (!accept && !note.value.trim()) return 'Précisez le motif du refus.'
      r.state = accept ? 'expected' : 'refused'
      refreshCases(r, accept ? 'Demande acceptée' : 'Refus · ' + note.value.trim())
    },
  )
  const note = accept ? null : caseField('Motif du refus', field('Motif', ''))
}
function receiveCase(r) {
  const a = r.assignment
  actionDialog(
    'Confirmer la réception ?',
    assignedLabel(a) + '. L’article restera indisponible pendant le contrôle.',
    'Confirmer la réception',
    () => {
      if (a.unit.ref !== order || unitState(a.unit) !== 'gone' || a.returned)
        return 'Vérifiez l’exemplaire attribué.'
      r.state = 'received'
      a.unit.inService = true
      a.unit.reason = 'SAV · ' + order.ref
      noteMovement(a.group, a.unit, 'Réception SAV', r.kind)
      refreshCases(r, 'Article reçu et mis de côté')
    },
  )
}
function disposeCase(r) {
  const a = r.assignment,
    u = a.unit
  actionDialog('Après contrôle', assignedLabel(a), 'Confirmer', () => {
    if (!u.inService || u.ref !== order) return 'Vérifiez la réception de cet article.'
    if (choice.value === 'stock' && (a.group.archived || catalog.get(a.group.p)?.state === 'archived'))
      return 'Restaurez cette configuration avant de la remettre en vente.'
    if (choice.value === 'exit' && !note.value.trim()) return 'Indiquez le motif de la sortie.'
    const event = choice.selectedOptions[0].textContent
    r.disposition = choice.value
    const reason = note.value.trim()
    noteMovement(a.group, u, event, reason || r.kind)
    u.inService = false
    u.reason = ''
    if (choice.value !== 'client') {
      a.returned = true
      u.ref = null
      if (choice.value === 'exit') u.exit = reason
    }
    refreshCases(r, event + (reason ? ' · ' + reason : ''))
  })
  const choice = caseSelect('Destination', [
    ['', 'Choisir une destination'],
    ['client', 'Restitué au client'],
    ['stock', 'Remis en stock après contrôle'],
    ['exit', 'Sorti du stock'],
  ])
  const note = caseField('Note interne', field('Résultat du contrôle', ''))
  note.required = false
  choice.onchange = () => {
    note.required = choice.value === 'exit'
  }
}
function planRefund(r) {
  const max = remainingCents(order)
  actionDialog(
    'Prévoir un remboursement',
    'Montant encore remboursable sur cette commande · ' +
      format(max / 100) +
      '. Aucun paiement ne sera déclenché.',
    'Ajouter aux remboursements',
    () => {
      const cents = Math.round(amount.valueAsNumber * 100)
      if (!Number.isSafeInteger(cents) || cents < 1 || cents > remainingCents(order) || r.refund)
        return 'Vérifiez le montant.'
      r.refund = cents
      refreshCases(r, 'Remboursement prévu · ' + format(cents / 100))
    },
  )
  const amount = caseField('Montant (CHF)', field('Montant', '', 'number'))
  amount.min = '0.01'
  amount.max = (max / 100).toFixed(2)
}
function recordRefund(r) {
  actionDialog(
    'Enregistrer le remboursement externe ?',
    'Confirmez que ' +
      format(r.refund / 100) +
      ' ont déjà été remboursés au client en dehors de la boutique.',
    'Confirmer',
    () => {
      if (!r.refund || r.recorded) return 'Vérifiez ce remboursement.'
      r.recorded = true
      if (!remainingCents(order) && !pendingRefund(order)) order.payment = 'refunded'
      refreshCases(
        r,
        'Remboursement externe enregistré · ' +
          format(r.refund / 100) +
          (reference.value.trim() ? ' · ' + reference.value.trim() : ''),
      )
    },
  )
  const reference = caseField('Référence externe (facultatif)', field('Référence', ''))
  reference.required = false
}
function renderCases() {
  const list = $('caseList')
  list.replaceChildren()
  $('cases').hidden = order.stage !== 3 || !!order.cancelled
  if ($('cases').hidden) return
  $('newCase').hidden = !eligibleAssignments().length
  $('newCase').onclick = newCase
  if (order.requests.length) $('operationHint').textContent = ''
  if (recordedCents(order) || pendingRefund(order)) {
    $('paymentBadge').textContent = paymentOf(order)[1]
    $('paymentBadge').dataset.state = pendingRefund(order) ? 'due' : 'refunded'
    if (recordedCents(order))
      $('orderMethod').textContent += ' · ' + format(recordedCents(order) / 100) + ' remboursés'
  }
  for (const r of order.requests) {
    const a = r.assignment
    const card = makeText('article', '', 'case-card'),
      head = makeText('div', '', 'case-head')
    const status =
      r.refund && !r.recorded
        ? format(r.refund / 100) + ' à rembourser'
        : r.disposition && activeCase(r)
          ? 'À clôturer'
          : caseLabels[r.state || 'new']
    head.append(makeText('strong', caseTitle(r)), makeText('span', status, 'case-state'))
    card.append(head, makeText('small', a.serial || a.unit.id), makeText('p', r.reason))
    const buttons = makeText('div', '', 'case-buttons')
    if (!r.state || r.state === 'new') {
      caseAction(buttons, 'accept', 'Accepter', () => decideCase(r, true), true)
      caseAction(buttons, 'refuse', 'Refuser', () => decideCase(r, false))
    } else if (r.state === 'expected') {
      caseAction(buttons, 'receive', 'Confirmer la réception', () => receiveCase(r), true)
    } else if (r.state === 'received') {
      if (r.disposition && (!r.refund || r.recorded))
        caseAction(
          buttons,
          'finish',
          'Clôturer la demande',
          () =>
            actionDialog(
              'Clôturer la demande ?',
              r.refund
                ? 'Le remboursement externe a été enregistré.'
                : 'La demande sera clôturée sans remboursement.',
              'Clôturer',
              () => {
                r.state = 'closed'
                refreshCases(r, 'Demande clôturée')
              },
            ),
          true,
        )
      if (!r.disposition)
        caseAction(buttons, 'inspect', 'Choisir la destination', () => disposeCase(r), !r.refund)
      if (r.refund && !r.recorded) {
        caseAction(buttons, 'record', 'Enregistrer le remboursement', () => recordRefund(r), true)
        caseAction(buttons, 'undo', 'Annuler la prévision', () =>
          actionDialog('Annuler la prévision ?', caseTitle(r), 'Confirmer', () => {
            delete r.refund
            refreshCases(r, 'Prévision de remboursement annulée')
          }),
        )
      } else if (!r.refund && order.payment === 'paid' && remainingCents(order) > 0) {
        caseAction(buttons, 'refund', 'Prévoir un remboursement', () => planRefund(r))
      }
    }
    if (buttons.childElementCount) card.append(buttons)
    if (r.events?.length) {
      const history = actionButton('Historique', () => openCaseHistory(r))
      history.className = 'case-history'
      history.prepend($('historyBtn').querySelector('svg').cloneNode(true))
      history.setAttribute('aria-haspopup', 'dialog')
      card.append(history)
    }
    list.append(card)
  }
}

function openCaseHistory(r) {
  const dialog = document.createElement('dialog')
  dialog.className = 'warehouse-dialog'
  dialog.setAttribute('aria-label', 'Historique de la demande')
  const panel = makeText('div', '', 'co-panel')
  const header = makeText('div', '', 'co-heading')
  header.append(
    makeText('h2', 'Historique'),
    actionButton('Fermer', () => dialog.close()),
  )
  panel.append(header, makeText('strong', caseTitle(r)))
  const items = makeText('ol', '', 'case-events')
  for (const event of r.events) {
    const item = document.createElement('li')
    item.append(makeText('small', event.time), makeText('div', event.event))
    items.append(item)
  }
  panel.append(items)
  dialog.append(panel)
  document.body.append(dialog)
  dialog.onclose = () => dialog.remove()
  dialog.showModal()
}
