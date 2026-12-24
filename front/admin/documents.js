function issuerDetails() {
  const { name, support, billing, holder, bank, iban, bic } = shopPreferences
  return { name, support, billing, holder, bank, iban, bic }
}

function refreshDocuments() {
  const blocked = order.cancelled || order.expired || order.payment === 'failed'
  $('orderDocs').hidden = !!blocked
  $('parcelLabels').replaceChildren()
  if (!order.pickup && order.street && order.postal && order.town && order.parcels?.length > 1) {
    order.parcels.forEach((_, i) => {
      const button = actionButton('Étiquette · Colis ' + (i + 1), () => showLabel(i))
      $('parcelLabels').append(button)
    })
  }
  $('addressDoc').hidden =
    $('parcelLabels').childElementCount > 0 ||
    !!(order.pickup || !order.street || !order.postal || !order.town)
  if (blocked && $('docDialog').open) $('docDialog').close()
}

function selectPaper(label) {
  $('paper').hidden = label
  $('addressPaper').hidden = !label
  $('docDialog').setAttribute('aria-labelledby', label ? 'addressHeading' : 'docHeading')
}
$('addressDoc').onclick = () => showLabel(0)

function showLabel(i) {
  if ($('orderDocs').hidden || order.pickup) return
  selectPaper(true)
  $('printDoc').dataset.file = 'etiquette-' + i
  const s = shopPreferences
  $('addressPaper').querySelector('.address-from').lastChild.textContent = [
    s.name,
    s.sameAddress ? s.billing : s.sender,
  ]
    .filter(Boolean)
    .join(' · ')
  $('addressPaper').querySelector('img').src = brand.querySelector('img').src
  $('addressName').textContent = [order.firstName, order.lastName].filter(Boolean).join(' ')
  $('addressStreet').textContent = order.street
  $('addressCity').textContent = order.postal + ' ' + order.town
  $('addressRef').textContent =
    'Commande ' +
    order.ref +
    (order.parcels?.length > 1 ? ' · Colis ' + (i + 1) + '/' + order.parcels.length : '')
  $('docDialog').showModal()
  $('docDialog').scrollTop = 0
}

function renderPaper(invoice) {
  const o = order
  if ($('orderDocs').hidden) return
  selectPaper(false)
  $('printDoc').dataset.file = invoice ? 'facture-0' : 'livraison-0'
  const issuer = o.issuer || issuerDetails()
  const logo = $('paper').querySelector('.doc-brand')
  logo.lastChild.textContent = issuer.name
  logo.parentElement.lastChild.textContent = [issuer.billing, issuer.support].filter(Boolean).join('\n')
  $('bankDetails').hidden = !invoice || o.method !== 'transfer' || o.payment !== 'due' || !issuer.iban
  $('bankDetails').textContent = $('bankDetails').hidden
    ? ''
    : [
        issuer.holder,
        issuer.bank,
        'IBAN ' + issuer.iban,
        issuer.bic && 'BIC ' + issuer.bic,
        'Référence ' + o.ref,
      ]
        .filter(Boolean)
        .join('\n')
  $('paper').querySelector('img').src = brand.querySelector('img').src
  $('docHeading').textContent = invoice ? 'Facture' : 'Bon de livraison'
  $('docRef').textContent = 'Commande ' + o.ref
  $('docRecipient').textContent = invoice ? 'Facturation' : o.pickup ? 'Retrait' : 'Livraison'
  const locationLines =
    invoice && o.billStreet
      ? [o.billStreet, o.billPostal + ' ' + o.billTown]
      : o.pickup
        ? []
        : [o.street, o.postal + ' ' + o.town]
  $('docAddress').textContent = [
    invoice && o.billName ? o.billName : [o.firstName, o.lastName].filter(Boolean).join(' '),
    ...locationLines,
  ].join('\n')
  const method = o.method === 'cash' && o.immediate ? 'Espèces' : checkoutMethods[o.method]
  $('docMode').textContent = invoice
    ? method + ' · ' + (o.payment === 'paid' ? 'Payé' : 'En attente')
    : o.immediate
      ? 'Remise sur place'
      : o.pickup
        ? 'Retrait sur rendez-vous'
        : 'Expédition'
  $('docDate').textContent = 'Commande du ' + o.dates[0].split('-').reverse().join('.')
  $('docPrice').hidden = !invoice
  const lines = $('docLines'),
    totals = $('docTotals')
  lines.replaceChildren()
  totals.replaceChildren()
  totals.hidden = !invoice
  function addLine(name, detail, qty, amount) {
    const row = lines.insertRow(),
      item = row.insertCell()
    item.append(makeText('b', name))
    if (detail) item.append(makeText('small', detail))
    row.insertCell().textContent = qty
    if (invoice) row.insertCell().textContent = format(amount)
  }
  for (const x of o.lines) {
    const config = x.configuration === 'Configuration standard' ? '' : x.configuration
    addLine(x.name, config, x.quantity, x.unit * x.quantity)
    if (x.addons?.length) {
      for (const a of x.addons) {
        const qty = x.addonCents && x.addons.length === 1 && x.addonCents === a.cents ? 1 : x.quantity
        addLine(a.label, x.name, qty, (a.cents / 100) * qty)
      }
    } else if (x.accessory) addLine('Câble vidéo', x.name, 1, cablePrice)
  }
  if (invoice) {
    function sum(label, value) {
      const row = document.createElement('div')
      row.append(makeText('span', label), makeText('b', value))
      totals.append(row)
    }
    const { subtotal, saving, total } = orderAmounts(o.method, o)
    sum('Sous-total', format(subtotal))
    if (o.manualCents) sum('Remise manuelle', '−' + format(o.manualCents / 100))
    if (o.promo) sum('Code ' + o.promo.code, '−' + format(o.promo.cents / 100))
    if (saving) sum(savingLabel(o), '−' + format(saving))
    if (!o.pickup) sum('Livraison', format(o.fee))
    sum('Total', format(total))
  }
}

function openDocument(invoice) {
  if ($('orderDocs').hidden) return
  renderPaper(invoice)
  $('docDialog').showModal()
  $('docDialog').scrollTop = 0
}
$('invoiceDoc').onclick = () => openDocument(true)
$('deliveryDoc').onclick = () => openDocument(false)
$('closeDoc').onclick = () => $('docDialog').close()
$('printDoc').onclick = () => {
  if (!document.body.classList.contains('connected-admin')) return window.print()
  window.open(
    '/api/admin/documents/' + encodeURIComponent(order.ref) + '/' + $('printDoc').dataset.file + '.pdf',
    '_blank',
    'noopener',
  )
}
// Print in normal flow so long orders can span multiple sheets.
window.addEventListener('beforeprint', () => {
  if (!$('docDialog').open || $('printPaper')) return
  const sheet = ($('addressPaper').hidden ? $('paper') : $('addressPaper')).cloneNode(true)
  sheet.id = 'printPaper'
  for (const el of sheet.querySelectorAll('[id]')) {
    el.classList.add(el.id)
    el.removeAttribute('id')
  }
  document.body.append(sheet)
})
window.addEventListener('afterprint', () => $('printPaper')?.remove())
