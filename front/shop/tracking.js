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

let copyRefTimer, copyIbanTimer
$('copyRef')?.addEventListener('click', async () => {
  if (!order?.ref || !navigator.clipboard?.writeText) return
  try {
    await navigator.clipboard.writeText(order.ref)
    $('copyRef').textContent = 'Référence copiée'
    clearTimeout(copyRefTimer)
    copyRefTimer = setTimeout(() => {
      if ($('copyRef')) $('copyRef').textContent = 'Copier la référence'
    }, 2000)
  } catch {}
})
$('copyIban')?.addEventListener('click', async () => {
  if (!shopBank?.iban || !navigator.clipboard?.writeText) return
  try {
    await navigator.clipboard.writeText(shopBank.iban)
    $('copyIban').textContent = 'IBAN copié'
    clearTimeout(copyIbanTimer)
    copyIbanTimer = setTimeout(() => {
      if ($('copyIban')) $('copyIban').textContent = 'Copier l’IBAN'
    }, 2000)
  } catch {}
})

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

  $('refreshPayment').hidden = $('paymentHelp').hidden = true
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
  const canEmbed =
    externalServices &&
    !!stripePublishableKey &&
    !cancelled &&
    !order.expired &&
    payment === 'due' &&
    method === 'card'
  $('payCard').textContent = method === 'bitcoin' ? 'Payer en bitcoin' : 'Payer par carte'
  if (canEmbed) {
    $('payCard').hidden = true
  } else {
    clearStripeWidget()
    $('payCard').hidden = !(
      externalServices &&
      !cancelled &&
      !order.expired &&
      payment === 'due' &&
      ['card', 'bitcoin'].includes(method)
    )
  }
  if (order.expired) {
    $('orderState').textContent = 'Réservation expirée'
    $('orderNote').textContent = 'Les articles sont de nouveau disponibles à la vente.'
  } else if (connected && !cancelled && payment === 'due' && ['card', 'bitcoin'].includes(method)) {
    $('orderState').textContent = 'Paiement en attente'
    $('orderNote').textContent = externalServices
      ? canEmbed
        ? 'Complétez le règlement par carte ci-dessous.'
        : 'Le statut sera actualisé après confirmation du paiement.'
      : 'Paiement local en attente de confirmation. Aucun débit réel.'
  }
  if (canEmbed) mountStripeWidget(order)
  $('resolvePayment').hidden = !canPay()
  $('editContact').hidden = $('cancelOrder').hidden = !canEdit()
  $('editDelivery').hidden = pickup || !canEdit()
  $('askReturn').hidden = $('askWarranty').hidden = stage !== 3 || !!cancelled
  $('emailReview').hidden = !order.emailVerificationPending
  $('emailReview').textContent = order.emailVerificationPending ? 'Votre nouvelle adresse doit être vérifiée par RecyTech avant la reprise des envois. Contactez-nous si nécessaire.' : ''
  const mailNotice = $('orderEmailNotice')
  if (mailNotice) {
    const showMailNotice = !cancelled && !order.expired && !order.emailVerificationPending && !!order.contactEmail
    mailNotice.hidden = !showMailNotice
    if (showMailNotice) $('orderEmailAddress').textContent = order.contactEmail
  }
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
    ? order.handoff || 'Sur rendez-vous'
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
    : {
        failed: 'Échoué',
        paid: 'Payé',
        refunded: 'Remboursé',
        due: pickup && method === 'cash' ? 'Au retrait' : 'En attente',
      }[payment]
  $('paymentBadge').dataset.state =
    cancelled && payment !== 'refunded' ? (payment === 'paid' ? 'due' : 'cancelled') : payment
  const paymentCases = order.paymentCases || []
  const pendingCase = paymentCases.some((c) => c.status === 'review' || c.status === 'refund-due')
  const casePanel = $('paymentCases')
  casePanel.replaceChildren()
  casePanel.hidden = !paymentCases.length
  for (const c of paymentCases) {
    const item = document.createElement('p')
    item.textContent = checkoutMethods[c.method] + ' · ' + {
      'refund-due': 'Remboursement à traiter par RecyTech',
      review: 'Paiement en cours de rapprochement par RecyTech',
      refunded: 'Remboursement externe enregistré',
      closed: 'Rapprochement clôturé',
    }[c.status] + (c.cents === null ? '' : ' · ' + format(c.cents / 100))
    casePanel.append(item)
  }
  if (cancelled && pendingCase) {
    $('orderNote').textContent = 'RecyTech doit vérifier ou rembourser un paiement lié à cette commande.'
    $('paymentBadge').textContent = 'À rapprocher'
    $('paymentBadge').dataset.state = 'due'
  }
  $('orderMethod').textContent = checkoutMethods[method]
  $('transferInfo').hidden = !waiting || !!cancelled
  if (!$('transferInfo').hidden) {
    $('transferAmount').textContent = 'À verser à RecyTech · ' + format(orderAmounts(method).total)
    const bankList = $('transferBank')
    const bankRows = [
      ['Bénéficiaire', shopBank?.holder],
      ['IBAN', shopBank?.iban],
      ['BIC', shopBank?.bic],
      ['Banque', shopBank?.bank],
    ].filter(([, v]) => v)
    if (bankList) {
      bankList.replaceChildren()
      bankList.hidden = !bankRows.length
      for (const [label, value] of bankRows) {
        const row = document.createElement('div')
        const dt = document.createElement('dt')
        dt.textContent = label
        const dd = document.createElement('dd')
        dd.textContent = value
        row.append(dt, dd)
        bankList.append(row)
      }
    }
    $('transferRef').textContent = 'Indiquez ' + order.ref + ' comme référence du virement.'
    const copyIban = $('copyIban')
    if (copyIban) {
      copyIban.hidden = !shopBank?.iban || !navigator.clipboard?.writeText
      copyIban.textContent = 'Copier l’IBAN'
    }
    const copy = $('copyRef')
    if (copy) {
      copy.hidden = !navigator.clipboard?.writeText
      copy.textContent = 'Copier la référence'
    }
    $('bankRequest').hidden = !!shopBank?.iban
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
        new Option([x.name, x.configuration, ...addonLabels(x)].filter(Boolean).join(' · '), i),
      ),
    )
    $('saveAction').textContent = connected ? 'Envoyer la demande' : 'Simuler la demande'
  }
  $('actionTitle').focus()
  $('trackForm').scrollIntoView?.({ block: 'nearest' })
}
let copyTimer
$('copyRef')?.addEventListener('click', async () => {
  if (!order?.ref || !navigator.clipboard?.writeText) return
  try {
    await navigator.clipboard.writeText(order.ref)
    $('copyRef').textContent = 'Référence copiée'
    clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      if ($('copyRef')) $('copyRef').textContent = 'Copier la référence'
    }, 2000)
  } catch {}
})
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
let stripeScriptPromise = null,
  stripeClient = null,
  stripeClientKey = '',
  stripeEmbedded = null,
  stripeEmbeddedRef = '',
  stripeMountSeq = 0,
  stripePollTimer = null

function clearStripeWidget() {
  stripeMountSeq++
  if (stripePollTimer) {
    clearTimeout(stripePollTimer)
    stripePollTimer = null
  }
  if (stripeEmbedded) {
    try {
      stripeEmbedded.destroy()
    } catch {}
    stripeEmbedded = null
    stripeEmbeddedRef = ''
  }
  const box = $('stripeWidget')
  if (box) {
    box.hidden = true
    box.replaceChildren()
  }
}

function loadStripeClient(key) {
  if (stripeClient && stripeClientKey === key) return Promise.resolve(stripeClient)
  const ready =
    typeof window.Stripe === 'function'
      ? Promise.resolve()
      : (stripeScriptPromise ||= new Promise((resolve, reject) => {
          const script = document.createElement('script')
          script.src = 'https://js.stripe.com/v3/'
          script.onload = resolve
          script.onerror = () => {
            stripeScriptPromise = null
            reject(Error('Impossible de charger Stripe.'))
          }
          document.head.append(script)
        }))
  return ready.then(() => {
    if (typeof window.Stripe !== 'function') throw Error('Impossible de charger Stripe.')
    stripeClient = window.Stripe(key, { locale: 'fr' })
    stripeClientKey = key
    return stripeClient
  })
}

function pollStripePaid(ref, attempt = 0) {
  if (location.hash !== '#suivi/' + ref || order?.ref !== ref) return
  clearStripeWidget()
  const seq = stripeMountSeq
  $('payCard').hidden = true
  $('refreshPayment').hidden = $('paymentHelp').hidden = true
  $('orderNote').textContent = 'Vérification du paiement en cours…'
  stripePollTimer = setTimeout(
    async () => {
      if (seq !== stripeMountSeq || location.hash !== '#suivi/' + ref) return
      try {
        await syncStore()
        const updated = sessionOrders.get(ref)
        if (seq !== stripeMountSeq || location.hash !== '#suivi/' + ref) return
        if (updated && (updated.payment !== 'due' || updated.cancelled)) {
          order = updated
          renderOrder(updated.payment === 'paid' ? 'Paiement confirmé.' : '')
          render()
          return
        }
      } catch {}
      if (seq !== stripeMountSeq || location.hash !== '#suivi/' + ref) return
      if (attempt < 8) pollStripePaid(ref, attempt + 1)
      else {
        $('orderNote').textContent =
          'Le paiement n’est pas encore confirmé. Ne réglez pas une seconde fois. Actualisez le statut ou contactez-nous avec votre référence.'
        $('refreshPayment').hidden = $('paymentHelp').hidden = false
      }
    },
    attempt === 0 ? 600 : 1200,
  )
}
$('refreshPayment').onclick = () => pollStripePaid(order.ref)

const stripeElementsAppearance = {
  theme: 'stripe',
  variables: {
    colorPrimary: '#0c7548',
    colorBackground: '#ffffff',
    colorText: '#102f24',
    colorTextSecondary: '#475c51',
    colorDanger: '#963d33',
    fontFamily: '"DM Sans", system-ui, -apple-system, sans-serif',
    fontSizeBase: '15px',
    spacingUnit: '4px',
    borderRadius: '11px',
  },
  rules: {
    '.Input': {
      border: '1px solid #aebfb4',
      boxShadow: 'none',
      padding: '11px 12px',
    },
    '.Input:focus': {
      border: '1px solid #0c7548',
      boxShadow: '0 0 0 3px rgba(12, 117, 72, 0.14)',
    },
    '.Label': {
      fontWeight: '650',
      fontSize: '14px',
      color: '#102f24',
      marginBottom: '6px',
    },
    '.Tab': {
      border: '1px solid #ced7c9',
      boxShadow: 'none',
    },
    '.Tab--selected': {
      border: '1px solid #0c7548',
      color: '#0c7548',
      boxShadow: 'none',
    },
  },
}

async function createStripeElementsForm({
  container,
  clientSecret,
  amountText,
  onComplete,
  isStale,
}) {
  const stripe = await loadStripeClient(stripePublishableKey)
  if (isStale()) return null
  const opts = { elementsOptions: { appearance: stripeElementsAppearance } }
  let checkout
  if (typeof stripe.initCheckoutElementsSdk === 'function') {
    checkout = stripe.initCheckoutElementsSdk({
      clientSecret: Promise.resolve(clientSecret),
      ...opts,
    })
  } else if (typeof stripe.initCheckout === 'function') {
    checkout = await stripe.initCheckout({
      fetchClientSecret: async () => clientSecret,
      ...opts,
    })
  } else {
    throw Error('Paiement intégré indisponible.')
  }
  if (isStale()) return null
  const paymentElement = checkout.createPaymentElement({ layout: 'tabs' })
  const form = document.createElement('form')
  form.className = 'stripe-pay-form'
  const slot = document.createElement('div')
  slot.className = 'stripe-el-slot'
  const errEl = document.createElement('p')
  errEl.className = 'stripe-pay-error'
  errEl.setAttribute('role', 'alert')
  const submit = document.createElement('button')
  submit.type = 'submit'
  submit.className = 'primary basket-save stripe-pay-submit'
  const payLabel = amountText ? 'Payer ' + amountText : 'Payer'
  submit.textContent = payLabel
  form.append(slot, errEl, submit)
  container.replaceChildren(form)
  paymentElement.mount(slot)
  form.onsubmit = async (ev) => {
    ev.preventDefault()
    if (submit.disabled) return
    submit.disabled = true
    submit.textContent = 'Validation en cours…'
    errEl.textContent = ''
    try {
      const loaded = await checkout.loadActions()
      if (loaded?.type === 'error') throw Error(loaded.error?.message || 'Paiement indisponible.')
      const actions = loaded?.actions || checkout
      const res = await actions.confirm({ redirect: 'if_required' })
      if (res?.type === 'error' || res?.error) {
        throw Error(res.error?.message || 'Paiement refusé. Vérifiez vos informations.')
      }
      if (!isStale()) onComplete()
    } catch (err) {
      if (!isStale()) {
        errEl.textContent = err.message
        submit.disabled = false
        submit.textContent = payLabel
      }
    }
  }
  return {
    destroy() {
      try {
        paymentElement.destroy()
      } catch {}
    },
  }
}

async function mountStripeWidget(current) {
  if (stripeEmbedded && stripeEmbeddedRef === current.ref) return
  clearStripeWidget()
  const seq = ++stripeMountSeq
  const box = $('stripeWidget')
  const loading = document.createElement('p')
  loading.className = 'stripe-loading'
  loading.textContent = 'Chargement du paiement sécurisé…'
  box.replaceChildren(loading)
  box.hidden = false
  try {
    const data = await shopRequest('checkout', { ref: current.ref })
    if (seq !== stripeMountSeq || order !== current || location.hash !== '#suivi/' + current.ref) return
    if (data.complete) {
      pollStripePaid(current.ref)
      return
    }
    if (data.url) {
      clearStripeWidget()
      $('payCard').hidden = false
      return
    }
    if (typeof data.clientSecret !== 'string' || !data.clientSecret.includes('_secret_'))
      throw Error('Lien de paiement invalide.')
    const instance = await createStripeElementsForm({
      container: box,
      clientSecret: data.clientSecret,
      amountText: format(orderAmounts(current.method).total),
      onComplete: () => pollStripePaid(current.ref),
      isStale: () =>
        seq !== stripeMountSeq || order !== current || location.hash !== '#suivi/' + current.ref,
    })
    if (!instance) return
    stripeEmbedded = instance
    stripeEmbeddedRef = current.ref
  } catch (error) {
    if (seq !== stripeMountSeq) return
    clearStripeWidget()
    $('orderNote').textContent = error.message
    $('payCard').hidden = false
  }
}
$('payCard').onclick = async () => {
  const current = order
  if (current.method === 'card' && stripePublishableKey) {
    $('payCard').hidden = true
    mountStripeWidget(current)
    return
  }
  $('payCard').disabled = true
  try {
    const { url, complete } = await shopRequest('checkout', { ref: current.ref })
    if (current !== order || location.hash !== '#suivi/' + current.ref) return
    if (complete) {
      pollStripePaid(current.ref)
      return
    }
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
