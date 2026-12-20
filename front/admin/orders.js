const samples = [
  ['paid', 'Léa', 'Morel', 'optiplex7060', 'p2417h'],
  ['pickup', 'Marc', 'Favre', 'hp240c'],
  ['preparing', 'Zoé', 'Schmid', 'noel'],
  ['transfer', 'Thomas', 'Roux', 'keyboard', 'mouse'],
  ['failed', 'Ana', 'Berger', 'epson585w'],
  ['ready', 'Elias', 'Perrin', 'p2417h'],
  ['cancelled', 'Lou', 'Aubert', 'optiplex7050'],
  ['sent', 'Arnaud', 'Henry', 'keyboard'],
  ['delivered', 'Joëlle', 'Robert', 'product-example'],
]
const todayCH = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date())
function makeSample([state, firstName, lastName, ...keys], index) {
  const pickup = state === 'pickup' || state === 'ready'
  const o = {
    ref: 'RT-' + (1009 - index),
    firstName,
    lastName,
    contactEmail: 'client' + (9 - index) + '@example.org',
    pickup,
    method: pickup ? 'cash' : 'card',
    payment: pickup ? 'due' : state === 'failed' ? 'failed' : 'paid',
    cancelled: state === 'cancelled',
    stage: Math.max(0, ['paid', 'preparing', 'sent', 'delivered'].indexOf(state)),
    street: 'Rue Exemple 12',
    postal: '2000',
    town: 'Neuchâtel',
    requests: [],
  }
  o.lines = keys.map((key) => {
    const p = products.find((item) => item[6] === key)
    return makeLine(p, getVariants(p)[key === 'optiplex7060' ? 1 : 0], key === 'p2417h', 1)
  })
  const quote = o.pickup ? null : quoteDelivery(o.lines)
  if (quote) o.parcels = quote.parcels.map((grams) => ({ grams }))
  o.fee = quote?.fee || 0
  if (state === 'ready') o.stage = 2
  if (state === 'transfer') {
    o.method = 'transfer'
    o.payment = 'due'
  }

  if (state === 'delivered')
    o.requests.push({
      index: 0,
      kind: 'Garantie',
      type: 'askWarranty',
      reason: 'Le clavier ne répond plus.',
    })
  o.time = ['17:42', '09:16', '16:35', '11:04', '14:21', '08:53', '13:08', '09:25', '15:17'][index]
  o.dates = Array.from({ length: o.stage + 1 }, (_, i) => {
    const d = new Date(todayCH())
    d.setUTCDate(d.getUTCDate() - Math.floor(index / 2) + i)
    return d.toISOString().slice(0, 10)
  })
  return o
}
const records = samples.map(makeSample)
function nextOperation(o) {
  if (o.cancelled)
    return o.payment === 'paid'
      ? [
          'refund',
          'Enregistrer le remboursement externe',
          'Confirmez que le remboursement de ' +
            format(orderAmounts(o.method, o).total) +
            ' a déjà été effectué hors de la boutique.',
        ]
      : null
  if (o.payment === 'failed' || o.stage === 3) return null
  if (o.payment === 'due' && o.method === 'transfer')
    return [
      'paid',
      'Enregistrer le virement reçu',
      'Confirmez la réception de ' + format(orderAmounts(o.method, o).total) + ' par virement.',
    ]
  if (o.stage === 0)
    return [
      'prepare',
      'Commencer la préparation',
      'Le client ne pourra plus modifier ni annuler la commande.',
    ]
  if (o.stage === 1)
    return [
      'send',
      o.pickup ? 'Marquer comme prête au retrait' : 'Marquer comme expédiée',
      o.pickup
        ? 'Les articles sont-ils prêts à être retirés ?'
        : 'Le colis a-t-il été remis au transporteur ?',
    ]
  if (o.payment === 'due')
    return [
      'paid',
      'Enregistrer les espèces reçues',
      'Confirmez l’encaissement de ' + format(orderAmounts(o.method, o).total) + ' en espèces.',
    ]
  return [
    'finish',
    o.pickup ? 'Confirmer le retrait' : 'Confirmer la livraison',
    o.pickup ? 'Le client a-t-il retiré les articles ?' : 'La livraison a-t-elle été confirmée ?',
  ]
}
function drawOperations() {
  refreshDocuments()
  showDispatch()
  drawCorrespondence()
  drawAssigned(order)
  const op = nextOperation(order)
  $('operations').hidden = false
  const model = order.stage === 3 ? 7 : order.pickup ? 4 : 5
  $('notifyCustomer').hidden =
    !!pending ||
    !order.contactEmail ||
    order.cancelled ||
    order.expired ||
    order.stage < 2 ||
    messagesFor(order).some((entry) => !entry.failed && entry.model === String(model))
  $('notifyCustomer').onclick = () => showContact(null, String(model))
  $('abortOp').hidden = !pending
  $('processOrder').hidden = !op
  $('processOrder').textContent = pending ? 'Confirmer' : op?.[1] || ''
  $('operationHint').textContent = pending
    ? op[2]
    : op
      ? ''
      : order.expired
        ? 'Réservation expirée. Les articles ont été libérés.'
        : order.payment === 'failed'
          ? 'Le client peut réessayer ou changer de moyen de paiement depuis son suivi.'
          : $('orderNote').textContent
  renderCases()
}
$('abortOp').onclick = () => {
  pending = null
  drawOperations()
  $('processOrder').focus()
}
$('processOrder').onclick = () => {
  expireReservations()
  const op = nextOperation(order)
  if (!op || $('tracking').hidden) return
  if (!pending) {
    pending = op[0]
    drawOperations()
    $('abortOp').focus()
    return
  }
  if (pending !== op[0]) return
  const states = (order.assigned || []).map((x) => unitState(x.unit))
  if (pending === 'refund') order.payment = 'refunded'
  else if (pending === 'paid') order.payment = 'paid'
  else order.dates[++order.stage] = todayCH()
  ;(order.assigned || []).forEach(({ group, unit }, i) => {
    if (states[i] !== unitState(unit))
      noteMovement(group, unit, 'Sortie', order.pickup ? 'Retrait' : 'Expédition')
  })
  pending = null
  renderOrder()
  drawOperations()
  $('trackTitle').focus()
}
function route() {
  document.querySelector('.contact-attachment[open]')?.close()
  if ($('contactDialog').open) $('contactDialog').close()
  if ($('docDialog').open) $('docDialog').close()
  stopScanner()
  pending = null
  const path = location.hash.slice(1) || 'accueil'
  if ($('categoriesDialog').open) $('categoriesDialog').close()
  if ($('dispatchDialog').open) $('dispatchDialog').close()
  const access = path === 'compte' || path === 'connexion'
  $('access').hidden = !access
  $('adminNav').hidden = path === 'connexion'
  const stats = path === 'statistiques'
  $('analytics').hidden = !stats
  if ($('promoDialog').open) $('promoDialog').close()
  const settingsView = path === 'parametres' || path.startsWith('parametres/')
  $('settings').hidden = !settingsView
  const dashboard = path === 'accueil'
  $('dashboard').hidden = !dashboard
  if ($('emails').open) $('emails').close()
  const promos = path === 'promos'
  $('promotions').hidden = !promos
  if ($('variantDialog').open) $('variantDialog').close()
  const creating = path === 'nouvelle'
  $('sale').hidden = !creating
  const selected = records.find((o) => path === 'dossier/' + o.ref)
  const productView = path === 'produits' || path.startsWith('produits/')
  const stockView = path === 'stock' || path.startsWith('stock/')
  for (const link of $('adminNav').children) {
    if (
      link.hash ===
      (access
        ? '#parametres'
        : stats
          ? '#accueil'
          : settingsView
            ? '#parametres'
            : dashboard
              ? '#accueil'
              : promos
                ? '#promos'
                : productView
                  ? '#produits'
                  : stockView
                    ? '#stock'
                    : '#commandes')
    )
      link.setAttribute('aria-current', 'page')
    else link.removeAttribute('aria-current')
  }
  $('stockPage').hidden = !stockView
  if (!productView) releasePhotoDraft()
  $('productAdmin').hidden = !productView
  $('orders').hidden =
    access ||
    stats ||
    settingsView ||
    dashboard ||
    promos ||
    creating ||
    productView ||
    stockView ||
    !!selected
  $('tracking').hidden = !selected

  if (access) {
    openAccount(path === 'connexion')
    return
  }
  if (stats) {
    drawStats()
    transitionTo($('analytics'))
    $('statsTitle').focus({ preventScroll: true })
    window.scrollTo(0, 0)
    return
  }
  if (settingsView) {
    openPrefs(path.split('/')[1])
    return
  }
  if (dashboard) {
    expireReservations()
    drawDashboard()
    transitionTo($('dashboard'))
    $('dashboardTitle').focus({ preventScroll: true })
    window.scrollTo(0, 0)
    return
  }
  if (path === 'emails') {
    location.replace('#parametres/messagerie')
    return
  }
  if (promos) {
    showCampaigns()
    transitionTo($('promotions'))
    $('promoTitle').focus({ preventScroll: true })
    window.scrollTo(0, 0)
    return
  }
  if (creating) {
    openSale()
    return
  }
  if (productView) {
    openProductAdmin(path.slice(9))
    return
  }
  if (stockView) {
    openStock(path.slice(6))
    return
  }
  if (!selected) {
    drawOrders()
    transitionTo($('orders'))
    const focusRow =
      lastOrder && [...$('orderRows').querySelectorAll('a')].find((link) => link.hash === lastOrder)
    ;(focusRow || $('ordersTitle')).focus({ preventScroll: true })
    window.scrollTo(0, listY)
    return
  }
  order = selected

  showOrder()

  drawOperations()
}
