let simulated = false,
  checkoutAttempt = 0
function checkoutFields() {
  const pickup = $('pickup').checked
  $('deliveryTitle').textContent = pickup ? 'Retrait' : 'Adresse de livraison'
  $('collectNote').hidden = !pickup
  $('deliveryAddress').hidden = $('deliveryAddress').disabled = pickup
  $('differentLabel').hidden = $('differentBilling').disabled = false
  $('billingAddress').hidden = $('billingAddress').disabled = !$('differentBilling').checked
  const choices = Object.keys(checkoutMethods).map((k) => $(k + 'Pay'))
  for (const input of choices)
    input.disabled = input.parentElement.hidden =
      paymentRules[input.value] === false || (input.value === 'cash' && !pickup)
  if (!choices.some((input) => input.checked && !input.disabled))
    choices.find((input) => !input.disabled).checked = true
}
function checkoutPrice() {
  const pickup = $('pickup').checked
  const method =
    Object.keys(checkoutMethods).find((k) => $(k + 'Pay').checked && !$(k + 'Pay').disabled) || 'card'
  if (!basketCode.validate()) {
    location.hash = 'panier'
    return
  }
  const { subtotal, saving } = discountTotals(cartItems, method, basketCode.current)
  showPromo('co', basketCode.current)
  const fee = pickup ? 0 : quoteDelivery(cartItems).fee
  $('coMode').textContent = pickup ? 'Retrait' : 'Livraison'
  $('coFee').textContent = pickup ? 'Gratuit' : format(fee)
  $('coSubtotal').textContent = format(subtotal)
  $('coSavingRow').firstElementChild.textContent =
    'Remise de ' + (paymentRules[method + 'Rate'] ?? 10) + ' %'
  $('coSavingRow').hidden = !saving
  $('coSaving').textContent = '−' + format(saving)
  $('coTotal').textContent = format(discountTotals(cartItems, method, basketCode.current, fee).total)
  $('verifyPayment').textContent = checkoutMethods[method]
}
function checkoutLine(x) {
  const p = itemProduct(x)
  const options = [
    !p || getVariants(p).length > 1 ? x.configuration : '',
    x.accessory ? 'Câble vidéo' : '',
  ].filter(Boolean)
  return (
    '<div class="co-item"><div class="basket-image" aria-hidden="true">' +
    (p ? photo(p) : '') +
    '</div><div><b>' +
    escapeHTML(x.name) +
    '</b><small><span class="line-count">Qté ' +
    x.quantity +
    '</span>' +
    (options.length ? ' · ' + escapeHTML(options.join(' · ')) : '') +
    '</small></div><strong>' +
    format(lineTotal(x)) +
    '</strong></div>'
  )
}
function reviewContact() {
  const val = (id) => $(id).value.trim()
  $('verifyContact').textContent =
    val('firstName') +
    ' ' +
    val('lastName') +
    '\n' +
    val('contactEmail') +
    (val('phone') ? '\n' + val('phone') : '')
  $('noteReview').hidden = !val('customerNote')
  $('verifyNote').textContent = val('customerNote')
  $('verifyMode').textContent = $('pickup').checked ? 'Retrait' : 'Livraison'
  $('verifyAddress').textContent = $('pickup').checked
    ? $('collectNote').textContent
    : val('street') + '\n' + val('postal') + ' ' + val('town')
  $('verifyBilling').hidden = $('billingAddress').disabled
  $('verifyBilling').textContent = $('billingAddress').disabled
    ? ''
    : 'Facturation\n' +
      (val('billName') ? val('billName') + '\n' : '') +
      val('billStreet') +
      '\n' +
      val('billPostal') +
      ' ' +
      val('billTown')
}
let editSection = ''
$('reviewPanel').addEventListener('click', (event) => {
  const link = event.target.closest('[data-edit]')
  if (link && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey)
    editSection = link.dataset.edit
})
function openCheckout(step) {
  $('submitState').textContent = ''
  $('simulateButton').textContent = connected ? 'Confirmer la commande' : 'Simuler la commande'
  const done = step === 'simulation' && simulated && !cartItems.length
  if (!done) {
    if (!cartItems.length || (!$('pickup').checked && !quoteDelivery(cartItems))) return false
    checkoutFields()
  }
  const review = step === 'verification' && $('checkoutForm').checkValidity()
  currentProduct = null
  editing = -1
  $('listing').hidden = $('productPage').hidden = $('cartPage').hidden = true
  $('checkout').hidden = false
  $('checkoutDone').hidden = !done
  $('checkoutLayout').hidden = $('checkoutBack').hidden = done
  $('checkoutBack').href = review ? '#commande' : '#panier'
  $('checkoutBackLabel').textContent = review ? 'Retour aux coordonnées' : 'Retour au panier'
  $('checkoutTitle').textContent = done
    ? connected
      ? 'Commande enregistrée'
      : 'Commande simulée'
    : review
      ? 'Vérifier ma commande'
      : 'Finaliser ma commande'
  $('checkoutForm').hidden = $('reviewButton').hidden = review
  $('termsNotice').hidden = !review
  $('reviewPanel').hidden = $('simulateButton').hidden = !review
  if (!done) {
    simulated = false
    $('checkoutLines').innerHTML = cartItems.map(checkoutLine).join('')
    refreshPhotos($('checkoutLines'), true)
    checkoutPrice()
    if (review) reviewContact()
  }
  transitionTo($('checkout'))
  if (editSection && !done && !review) {
    const target =
      editSection === 'paymentMethods'
        ? $('paymentMethods').querySelector(':checked')
        : editSection === 'street' && $('pickup').checked
          ? $('deliveryTitle').nextElementSibling
          : $(editSection)
    target.focus({ preventScroll: true })
    target.closest('section').scrollIntoView?.({ block: 'center' })
  } else {
    $('checkoutTitle').focus({ preventScroll: true })
    window.scrollTo(0, 0)
  }
  editSection = ''
  return true
}
$('orderButton').addEventListener('click', () => {
  location.hash = 'commande'
})
$('differentBilling').addEventListener('change', checkoutFields)
$('paymentMethods').addEventListener('change', checkoutPrice)
$('checkoutForm').addEventListener('submit', (e) => {
  e.preventDefault()
  if (location.hash === '#verification') route()
  else location.hash = 'verification'
})
$('simulateButton').addEventListener('click', async () => {
  const button = $('simulateButton'),
    status = $('submitState')
  if (
    button.disabled ||
    !cartItems.length ||
    $('reviewPanel').hidden ||
    !$('checkoutForm').checkValidity()
  )
    return
  if (!basketCode.validate()) {
    location.hash = 'panier'
    return
  }
  const attempt = ++checkoutAttempt
  button.disabled = true
  button.setAttribute('aria-busy', 'true')
  status.textContent = 'Vérification de la commande…'
  if (connected) {
    try {
      await submitConnected()
    } catch (error) {
      status.textContent = error.message
      button.disabled = false
      button.removeAttribute('aria-busy')
      syncStore()
        .then(() => {
          cartItems.length = 0
          restoreBasket()
          updateCart()
          if (location.hash === '#verification') location.hash = 'panier'
          notifySaved(error.message)
        })
        .catch(() => {})
      return
    }
  } else await new Promise((resolve) => setTimeout(resolve, 180))
  button.disabled = false
  button.removeAttribute('aria-busy')
  status.textContent = ''
  if (
    !connected &&
    (attempt !== checkoutAttempt ||
      location.hash !== '#verification' ||
      $('reviewPanel').hidden ||
      !cartItems.length)
  )
    return
  if (!connected && !navigator.onLine) {
    status.textContent = 'Connexion perdue. Votre panier est conservé et aucune commande n’a été créée.'
    button.textContent = 'Réessayer'
    return
  }
  if (!connected) {
    usePromo(basketCode.current)
    captureOrder()
  }
  $('doneSummary').textContent =
    'Commande ' +
    order.ref +
    ' · ' +
    [$('coMode'), $('verifyPayment'), $('coTotal')].map((el) => el.textContent).join(' · ')
  $('nextStep').textContent = $('transferPay').checked
    ? 'Ouvrez le suivi pour retrouver le montant et la référence du virement.'
    : $('pickup').checked
      ? $('collectNote').textContent +
        ' ' +
        ($('cashPay').checked ? 'Le règlement se fait en espèces au retrait.' : '')
      : 'Consultez le suivi pour voir la préparation et l’expédition de vos articles.'
  simulated = true
  cartItems.length = 0
  choices.clear()
  $('ship').checked = true
  $('checkoutForm').reset()
  checkoutFields()
  reviewContact()
  $('filterPanel').classList.toggle('open', false)
  $('filterButton').setAttribute('aria-expanded', 'false')
  reset()
  returnHome()
  drawCart()
  if (connected) {
    location.replace('#suivi/' + order.ref)
  } else location.hash = 'simulation'
})
