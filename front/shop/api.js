// The static design preview has no network permissions.
const connected = document.documentElement.hasAttribute('data-connected')
async function shopRequest(path, input) {
  const response = await fetch(
    '/api/' + path,
    input
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }
      : { cache: 'no-store' },
  )
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Service indisponible.')
  return data
}
let externalServices = false,
  stripePublishableKey = '',
  adminSession = null
const publishedSlugs = new Set()
function renderAdminBar() {
  const bar = $('shopAdminBar')
  const nav = $('shopAdminNav')
  const footerLink = $('shopAdminLink')
  if (!bar || !nav) return
  if (!adminSession) {
    bar.hidden = true
    nav.replaceChildren()
    if (footerLink) footerLink.hidden = false
    if (typeof currentProduct !== 'undefined' && currentProduct) updateProductAdmin(currentProduct)
    return
  }
  const rights = adminSession.rights || []
  const items = [
    ['Accueil', '/admin#accueil', true],
    ['Commandes', '/admin#commandes', rights.includes('orders')],
    ['Produits', '/admin#produits', rights.includes('catalog')],
    ['Stock', '/admin#stock', rights.includes('catalog')],
    ['Promos', '/admin#promos', rights.includes('promotions')],
    ['Paramètres', '/admin#parametres', true],
    ['Boutique', '#catalogue', true, true],
  ]
  const logout = document.createElement('button')
  logout.type = 'button'
  logout.id = 'shopAdminLogout'
  logout.className = 'shop-admin-logout'
  logout.textContent = 'Déconnexion'
  logout.onclick = async () => {
    try {
      await fetch('/api/admin/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      })
    } catch {}
    adminSession = null
    renderAdminBar()
  }
  nav.replaceChildren(
    ...items
      .filter(([, , allowed]) => allowed)
      .map(([label, href, , current]) => {
        const a = document.createElement('a')
        a.href = href
        a.textContent = label
        if (current) a.setAttribute('aria-current', 'page')
        return a
      }),
    logout,
  )
  bar.hidden = false
  if (footerLink) footerLink.hidden = true
  if (typeof currentProduct !== 'undefined' && currentProduct) updateProductAdmin(currentProduct)
}
async function syncStore() {
  const data = await shopRequest('session')
  adminSession = data.admin || null
  externalServices = !!data.external
  stripePublishableKey = data.stripeKey || ''
  Object.assign(shippingRules, data.rules)
  Object.assign(paymentRules, data.rules)
  if (externalServices && !data.bitcoin) paymentRules.bitcoin = false
  for (const key of ['cash', 'bitcoin']) {
    const label = $(key + 'Pay').parentElement.querySelector('small')
    label.textContent = paymentRules[key + 'Rate'] ? '−' + paymentRules[key + 'Rate'] + ' %' : ''
  }
  $('feeTip').replaceChildren(
    'Par colis, emballage compris',
    document.createElement('br'),
    'Jusqu’à ' + shippingRules.lightLimit / 1000 + ' kg · ' + format(shippingRules.lightFee),
    document.createElement('br'),
    'Au-delà · ' + format(shippingRules.heavyFee),
  )
  checkoutFields()
  if (!document.getElementById('shopAdminLink')) {
    const link = document.createElement('a')
    link.id = 'shopAdminLink'
    link.href = '/admin'
    link.textContent = 'Administration'
    document.querySelector('.site-footer nav').append(link)
  }
  renderAdminBar()
  if (externalServices && !data.bitcoin)
    $('bitcoinPay').disabled = $('bitcoinPay').parentElement.hidden = true
  sessionOrders.clear()
  for (const record of data.orders) sessionOrders.set(record.ref, record)
  publishedSlugs.clear()
  const bySlug = new Map(products.map((p) => [p[6], p]))
  for (const p of products) {
    p[4] = 0
    for (const variant of getVariants(p)) variant.stock = 0
  }
  const pools = new Set()
  for (const item of data.stock) {
    const key = item.product
    let p = bySlug.get(key)
    if (!p) {
      p = [item.name, item.label, item.category, 0, 0, false, key, false]
      products.push(p)
      bySlug.set(key, p)
      productModels[key] = { specs: [], accessory: [3, 5].includes(item.category) }
    }
    const model = getModel(p)
    if (!publishedSlugs.has(key)) {
      publishedSlugs.add(key)
      p[0] = item.name
      p[1] = item.label
      p[3] = item.cents / 100
      if (item.photos?.length) {
        model.cover = item.photos[0]
        model.extraPhotos = item.photos.slice(1)
      }
      model.description = item.description
      model.specs = item.specs || []
      model.weightGrams = item.grams
      model.parts = item.parts || []
      model.pack = !!item.pack
      model.featured = !!item.featured
      model.addons = item.addons || []
      model.accessory = model.addons.length > 0
      model.variants = []
    }
    if (item.cableVariant) {
      model.addons = []
      model.accessory = false
    }
    model.variants.push({
      parts: item.parts,
      pool: item.pool,
      orderLimit: item.orderLimit,
      id: item.variant,
      grams: item.grams,
      name: item.config,
      stock: item.stock,
      price: item.cents / 100,
    })
    if (!item.pool || !pools.has(item.pool)) p[4] += item.stock
    if (item.pool) pools.add(item.pool)
    p[3] = Math.min(p[3], item.cents / 100)
  }
}
let pendingCheckout
async function submitConnected() {
  const method = $('paymentMethods').querySelector(':checked').value
  const pickup = $('pickup').checked
  const fields = contactKeys
    .concat(addressKeys, 'customerNote')
    .filter((key) => !$(key).matches(':disabled'))
  const request = {
    method,
    pickup,
    contact: Object.fromEntries(fields.map((key) => [key, $(key).value.trim()])),
    lines: cartItems.map(({ product, variant, quantity, accessory, addons }) => ({
      product,
      variant,
      quantity,
      accessory: !!accessory,
      ...(Array.isArray(addons) ? { addons: addons.map((a) => a.label) } : {}),
    })),
    code: basketCode.current?.code,
    expected: Math.round(
      discountTotals(cartItems, method, basketCode.current, pickup ? 0 : quoteDelivery(cartItems).fee)
        .total * 100,
    ),
  }
  const payload = JSON.stringify(request)
  if (pendingCheckout?.payload !== payload) pendingCheckout = { payload, key: crypto.randomUUID() }
  const record = await shopRequest('orders', { ...request, key: pendingCheckout.key })
  pendingCheckout = null
  sessionOrders.set(record.ref, record)
  order = record
  $('followOrder').href = '#suivi/' + record.ref
}
async function changeConnected() {
  const record = order
  const change = { action, ref: record.ref, version: record.version }
  if (action.startsWith('edit'))
    change.fields = Object.fromEntries(
      [...$('actionFields').querySelectorAll('input')].map((input) => [
        input.id.slice(6),
        input.value.trim(),
      ]),
    )
  if (action === 'resolvePayment') change.method = $('actionFields').querySelector(':checked').value
  if (action === 'askReturn' || action === 'askWarranty') {
    change.reason = $('supportReason').value
    change.index = Number($('supportItem').value)
  }
  $('saveAction').disabled = true
  try {
    const changed = await shopRequest('order', change)
    sessionOrders.set(record.ref, changed)
    if (order === record && location.hash === '#suivi/' + record.ref) {
      order = changed
      const message =
        {
          cancelOrder: 'Commande annulée.',
          resolvePayment: 'Mode de paiement mis à jour.',
          askReturn: 'Demande de retour enregistrée.',
          askWarranty: 'Demande de garantie enregistrée.',
        }[change.action] || 'Modifications enregistrées.'
      renderOrder(message)
    }
    await syncStore()
    render()
  } catch (error) {
    $('actionNote').textContent = error.message
  } finally {
    $('saveAction').disabled = false
  }
}
