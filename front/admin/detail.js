let order
function showOrder() {
  $('tracking').hidden = false
  renderOrder()
  transitionTo($('tracking'))
  $('trackTitle').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}
function renderOrder() {
  const { stage, payment, pickup, method, cancelled } = order
  const waiting = renderProgress(order)
  $('orderNote').textContent = cancelled
    ? payment === 'refunded'
      ? 'Remboursement enregistré.'
      : payment === 'paid'
        ? 'Remboursement à traiter.'
        : 'Aucun remboursement nécessaire.'
    : waiting
      ? 'En attente du virement.'
      : stage === 3
        ? 'Traitement terminé.'
        : ''
  $('orderContact').textContent = order.firstName + ' ' + order.lastName + '\n' + order.contactEmail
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
  manualOrderLines(order)
  refreshPhotos($('orderLines'), true)
  const { subtotal, saving, total } = orderAmounts(method)
  showPromo('track', order.promo)
  $('manualTracking').hidden = !order.manualCents
  $('manualValue').textContent = order.manualCents ? '−' + format(order.manualCents / 100) : ''
  $('trackSubtotal').textContent = format(subtotal)
  $('trackDiscount').hidden = !saving
  $('trackDiscount').firstElementChild.textContent =
    'Remise de ' + (order.rate ?? 10).toLocaleString('fr-CH') + ' %'
  $('trackSaving').textContent = '−' + format(saving)
  $('trackMode').textContent = pickup ? 'Retrait' : 'Livraison'
  $('trackFee').textContent = pickup ? 'Gratuit' : format(order.fee)
  $('trackTotal').textContent = format(total)
}

function salePicture(p) {
  const frame = makeText('div', '', 'basket-image')
  frame.innerHTML = productPicture(p)
  frame.setAttribute('aria-hidden', 'true')
  return frame
}

function manualOrderLines(o) {
  const list = $('orderLines')
  list.replaceChildren()
  for (const line of o.lines) {
    const row = makeText('div', '', 'co-item')
    const p = [...catalog.keys()].find((p) => p[6] === line.product)
    const info = makeText('div', '')
    info.append(
      makeText('b', line.name),
      makeText(
        'small',
        [
          'Qté ' + line.quantity,
          line.configuration === 'Configuration standard' ? '' : line.configuration,
          line.accessory ? 'Câble vidéo' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    )
    row.append(
      p ? salePicture(p) : makeText('div', ''),
      info,
      makeText('strong', format(line.amount == null ? lineTotal(line) : line.amount / 100)),
    )
    list.append(row)
  }
  if (o.immediate) {
    if (o.method === 'cash') $('orderMethod').textContent = 'Espèces'
    $('orderDelivery').textContent = 'Remise sur place'
    $('orderSteps').hidden = true
    $('orderState').textContent = 'Vente sur place'
    $('orderAddress').textContent = 'Remis au client'
    $('orderNote').textContent = 'Articles remis et paiement enregistré.'
  }
}
