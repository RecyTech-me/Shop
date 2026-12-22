const contactKeys = ['firstName', 'lastName', 'contactEmail', 'phone']
const addressKeys = ['street', 'postal', 'town', 'billStreet', 'billPostal', 'billTown', 'billName']
let order,
  sequence = 1000,
  action = '',
  opener
function captureOrder() {
  const pickup = $('pickup').checked
  const method = Object.keys(checkoutMethods).find((key) => $(key + 'Pay').checked)
  order = {
    promo: basketCode.current,
    ref: 'RT-' + ++sequence,
    stage: 0,
    dates: [new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date())],
    pickup,
    method,
    payment: ['cash', 'transfer'].includes(method) ? 'due' : 'paid',
    parcels: pickup ? [] : quoteDelivery(cartItems).parcels.map((grams) => ({ grams })),
    lines: cartItems.map((x) => ({ ...x })),
    fee: pickup ? 0 : quoteDelivery(cartItems).fee,
    requests: [],
  }
  for (const key of contactKeys.concat(addressKeys))
    if (!$(key).matches(':disabled')) order[key] = $(key).value.trim()
  order.customerNote = $('customerNote').value.trim()
  const key = crypto.randomUUID()
  sessionOrders.set(key, order)
  $('followOrder').href = '#suivi/' + key
}
function showOrder() {
  currentProduct = null
  editing = -1
  for (const id of ['checkout', 'cartPage', 'listing', 'productPage']) $(id).hidden = true
  $('tracking').hidden = false
  renderOrder()
  transitionTo($('tracking'))
  $('trackTitle').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}
function canEdit() {
  return !order.cancelled && order.stage === 0
}
function canPay() {
  return canEdit() && order.payment === 'failed'
}
function renderOrder(message = '') {
  action = ''
  $('trackForm').hidden = true
  $('actionFields').replaceChildren()
  $('orderDetails').hidden = false
  $('cancelOrder').parentElement.hidden = false
  $('trackMessage').textContent = message

  const { stage, payment, pickup, method, cancelled } = order
  const waiting = renderProgress(order)
  $('orderNote').textContent = cancelled
    ? payment === 'refunded'
      ? 'RecyTech a confirmé le remboursement.'
      : payment === 'paid'
        ? 'Votre remboursement reste à traiter par RecyTech.'
        : 'Aucun remboursement nécessaire.'
    : canPay()
      ? 'Vous pouvez reprendre le paiement sans créer une nouvelle commande.'
      : waiting
        ? 'La préparation débutera après réception de votre virement.'
        : stage === 3
          ? 'Pour une demande de retour ou de garantie, sélectionnez l’article concerné.'
          : pickup
            ? $('collectNote').textContent
            : stage === 0
              ? 'Vous pouvez modifier vos coordonnées et votre adresse avant la préparation.'
              : stage === 1
                ? 'Nous préparons vos articles pour l’envoi.'
                : 'Votre commande est en route.'
  $('payCard').textContent = method === 'bitcoin' ? 'Payer en bitcoin' : 'Payer par carte'
  $('payCard').hidden = !(
    externalServices &&
    !cancelled &&
    payment === 'due' &&
    ['card', 'bitcoin'].includes(method)
  )
  if (order.expired) {
    $('orderState').textContent = 'Réservation expirée'
    $('orderNote').textContent = 'Les articles sont de nouveau disponibles à la vente.'
  } else if (connected && !cancelled && payment === 'due' && ['card', 'bitcoin'].includes(method)) {
    $('orderState').textContent = 'Paiement en attente'
    $('orderNote').textContent = externalServices
      ? 'Le statut sera actualisé après confirmation du paiement.'
      : 'Paiement local en attente de confirmation. Aucun débit réel.'
  }
  $('resolvePayment').hidden = !canPay()
  $('editContact').hidden = $('cancelOrder').hidden = !canEdit()
  $('editDelivery').hidden = pickup || !canEdit()
  $('askReturn').hidden = $('askWarranty').hidden = stage !== 3 || !!cancelled
  $('orderContact').textContent =
    order.firstName +
    ' ' +
    order.lastName +
    '\n' +
    order.contactEmail +
    (order.phone ? '\n' + order.phone : '') +
    (order.customerNote ? '\nNote · ' + order.customerNote : '')
  $('orderDelivery').textContent = pickup ? 'Retrait' : 'Adresse de livraison'
  $('orderAddress').textContent = pickup
    ? 'Sur rendez-vous'
    : order.street + '\n' + order.postal + ' ' + order.town
  $('orderBilling').hidden = !order.billStreet
  $('orderBilling').textContent = order.billStreet
    ? 'Facturation\n' +
      (order.billName ? order.billName + '\n' : '') +
      order.billStreet +
      '\n' +
      order.billPostal +
      ' ' +
      order.billTown
    : ''
  $('paymentBadge').textContent = cancelled
    ? payment === 'refunded'
      ? 'Remboursé'
      : payment === 'paid'
        ? 'À rembourser'
        : 'Annulé'
    : { failed: 'Échoué', paid: 'Payé', due: pickup && method === 'cash' ? 'Au retrait' : 'En attente' }[
        payment
      ]
  $('paymentBadge').dataset.state =
    cancelled && payment !== 'refunded' ? (payment === 'paid' ? 'due' : 'cancelled') : payment
  $('orderMethod').textContent = checkoutMethods[method]
  $('transferInfo').hidden = !waiting || !!cancelled
  if (!$('transferInfo').hidden) {
    $('transferAmount').textContent = 'À verser à RecyTech · ' + format(orderAmounts(method).total)
    $('transferRef').textContent = 'Indiquez ' + order.ref + ' comme référence du virement.'
    $('bankRequest').href =
      'mailto:contact@recytech.me?subject=' +
      encodeURIComponent('Coordonnées bancaires pour la commande ' + order.ref)
  }
  $('orderLines').innerHTML = order.lines.map(checkoutLine).join('')
  refreshPhotos($('orderLines'), true)
  const { subtotal, saving, total } = orderAmounts(method)
  showPromo('track', order.promo)
  $('trackSubtotal').textContent = format(subtotal)
  $('trackDiscount').hidden = !saving
  $('trackDiscount').firstElementChild.textContent = connected
    ? 'Remise de paiement'
    : 'Remise de ' + (order.rate ?? 10).toLocaleString('fr-CH') + ' %'
  $('trackSaving').textContent = '−' + format(saving)
  $('trackMode').textContent = pickup ? 'Retrait' : 'Livraison'
  $('trackFee').textContent = pickup ? 'Gratuit' : format(order.fee)
  $('trackTotal').textContent = format(total)
  $('parcelInfo').textContent = cancelled ? '' : pickup ? order.handoff || '' : shipmentSummary(order)
  const requests = $('requestHistory')
  requests.replaceChildren()
  requests.hidden = !order.requests.length
  if (order.requests.length) {
    const heading = document.createElement('h2')
    heading.textContent = 'Retours et garanties'
    requests.append(heading)
    for (const r of order.requests) {
      const row = document.createElement('p')
      row.textContent =
        r.kind + ' · ' + order.lines[r.index].name + ' · ' + (r.status || 'Demande enregistrée')
      requests.append(row)
    }
  }
}
function editFields(keys) {
  const fields = document.createElement('div')
  fields.className = 'co-fields'
  for (const key of keys) {
    const label = $(key).closest('label').cloneNode(true),
      input = label.querySelector('input')
    input.id = 'track-' + key
    input.value = order[key] || ''
    fields.append(label)
  }
  $('actionFields').append(fields)
}
function paymentPreview() {
  const method = $('actionFields').querySelector(':checked').value
  $('actionNote').textContent = 'Total à régler · ' + format(orderAmounts(method).total)
  $('saveAction').textContent =
    connected || method === 'transfer' || method === 'cash'
      ? 'Confirmer le choix'
      : 'Simuler le paiement'
}
function beginAction(id) {
  if (id === 'resolvePayment' && !canPay()) return
  if (['editContact', 'editDelivery', 'cancelOrder'].includes(id) && !canEdit()) return
  if (id === 'editDelivery' && order.pickup) return
  if (['askReturn', 'askWarranty'].includes(id) && order.stage !== 3) return
  action = id
  opener = $(id)
  $('trackMessage').textContent = ''
  $('trackForm').hidden = false
  $('orderDetails').hidden = true
  $('cancelOrder').parentElement.hidden = true
  $('resolvePayment').hidden = true
  $('actionTitle').textContent = {
    editContact: 'Mes coordonnées',
    editDelivery: 'Adresse de livraison',
    cancelOrder: 'Annuler la commande ?',
    resolvePayment: 'Mode de paiement',
    askReturn: 'Demander un retour',
    askWarranty: 'Demande de garantie',
  }[id]
  const fields = $('actionFields')
  fields.replaceChildren()
  $('actionNote').textContent = ''
  $('saveAction').classList.toggle('danger', id === 'cancelOrder')
  $('saveAction').textContent = 'Enregistrer'
  if (id === 'editContact') {
    editFields(contactKeys)
    if (order.billStreet) editFields(addressKeys.slice(3))
  }
  if (id === 'editDelivery') editFields(addressKeys.slice(0, 3))
  if (id === 'cancelOrder') {
    $('actionNote').textContent =
      order.payment === 'paid'
        ? 'RecyTech devra traiter le remboursement de ' +
          format(orderAmounts(order.method).total) +
          ' après l’annulation.'
        : 'Cette action est définitive.'
    $('saveAction').textContent = 'Confirmer l’annulation'
  }
  if (id === 'resolvePayment') {
    const methods = $('paymentMethods').cloneNode(true)
    methods.removeAttribute('id')
    for (const radio of methods.querySelectorAll('input')) {
      radio.removeAttribute('id')
      radio.name = 'retry'
      if (radio.value === 'cash') {
        radio.parentElement.removeAttribute('id')
        radio.disabled = radio.parentElement.hidden = !order.pickup || paymentRules.cash === false
      }
      radio.checked = !radio.disabled && radio.value === order.method
    }
    if (!methods.querySelector(':checked')) methods.querySelector('input:not(:disabled)').checked = true
    fields.append(methods)
    methods.addEventListener('change', paymentPreview)
    paymentPreview()
  }
  if (id === 'askReturn' || id === 'askWarranty') {
    fields.innerHTML =
      '<label>Article<select id="supportItem"></select></label><label>Motif<textarea id="supportReason" rows="3" required maxlength="1000"></textarea></label>'
    order.lines.forEach((x, i) =>
      $('supportItem').add(
        new Option(x.name + ' · ' + x.configuration + (x.accessory ? ' · Câble vidéo' : ''), i),
      ),
    )
    $('saveAction').textContent = connected ? 'Envoyer la demande' : 'Simuler la demande'
  }
  $('actionTitle').focus()
  $('trackForm').scrollIntoView?.({ block: 'nearest' })
}
for (const id of [
  'editContact',
  'editDelivery',
  'cancelOrder',
  'resolvePayment',
  'askReturn',
  'askWarranty',
])
  $(id).addEventListener('click', () => beginAction(id))
function closeAction() {
  renderOrder()
  opener.focus()
}
$('closeAction').addEventListener('click', closeAction)
$('trackForm').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAction()
})
$('trackForm').addEventListener('submit', (e) => {
  e.preventDefault()
  if (!action) return
  if (connected) return changeConnected()
  if (action === 'resolvePayment' && canPay()) {
    order.method = $('actionFields').querySelector(':checked').value
    order.payment = ['transfer', 'cash'].includes(order.method) ? 'due' : 'paid'
  } else if (action === 'cancelOrder' && canEdit()) {
    order.cancelled = true
    render()
  } else if (['editDelivery', 'editContact'].includes(action) && canEdit()) {
    for (const input of $('actionFields').querySelectorAll('input'))
      order[input.id.slice(6)] = input.value.trim()
  } else if (order.stage === 3 && ['askReturn', 'askWarranty'].includes(action)) {
    const reason = $('supportReason').value.trim(),
      index = Number($('supportItem').value)
    if (!reason) {
      $('actionNote').textContent = 'Précisez le motif de votre demande.'
      return
    }
    if (order.requests.some((r) => r.index === index && r.type === action)) {
      $('actionNote').textContent = 'Une demande existe déjà pour cet article.'
      return
    }
    order.requests.push({
      index,
      reason,
      type: action,
      kind: action === 'askReturn' ? 'Retour' : 'Garantie',
    })
  } else return
  renderOrder(action.startsWith('edit') ? 'Modifications enregistrées.' : '')
  $('trackTitle').focus()
  window.scrollTo(0, 0)
})
$('payCard').onclick = async () => {
  $('payCard').disabled = true
  try {
    const current = order
    const { url } = await shopRequest('checkout', { ref: current.ref })
    if (current !== order || location.hash !== '#suivi/' + current.ref) return
    if (
      current.method === 'bitcoin'
        ? new URL(url).protocol !== 'https:'
        : !url.startsWith('https://checkout.stripe.com/')
    )
      throw Error('Lien de paiement invalide.')
    location.assign(url)
  } catch (error) {
    $('orderNote').textContent = error.message
  } finally {
    $('payCard').disabled = false
  }
}
