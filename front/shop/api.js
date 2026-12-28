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
  adminSession = null,
  shopBank = null
const logoutKey = 'recytech.admin.logout'
let adminEpoch = 0, loggingOut = false, logoutRequired = false
try { logoutRequired = localStorage.getItem(logoutKey)?.startsWith('pending:') || false } catch {}
const publishLogout = (state) => {
  try { localStorage.setItem(logoutKey, state + ':' + crypto.randomUUID()) } catch {}
}
async function shopLogout() {
  if (loggingOut) return
  adminEpoch++
  loggingOut = logoutRequired = true
  publishLogout('pending')
  adminSession = null
  renderAdminBar()
  try {
    const response = await fetch('/api/admin/logout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}', cache: 'no-store',
    })
    if (!response.ok || (await response.json()).ok !== true) throw Error('Déconnexion non confirmée.')
    logoutRequired = false
    publishLogout('confirmed')
  } catch {
    notifySaved('Déconnexion non confirmée. Votre session peut être encore active. Réessayez.')
  } finally {
    loggingOut = false
    renderAdminBar()
  }
}
if (connected) {
  window.addEventListener('storage', (event) => {
    if (event.key !== logoutKey) return
    adminEpoch++
    logoutRequired = event.newValue?.startsWith('pending:') || false
    adminSession = null
    renderAdminBar()
  })
  window.addEventListener('pageshow', (event) => {
    if (!event.persisted) return
    adminEpoch++
    try { logoutRequired = localStorage.getItem(logoutKey)?.startsWith('pending:') || false } catch {}
    adminSession = null
    renderAdminBar()
    syncStore().catch(() => {})
  })
}
const publishedSlugs = new Set()
const adminGearSvg =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 2h5l.7 3 2 .9 2.7-1.2 2.5 4.2-2.3 2v2.2l2.3 2-2.5 4.2-2.7-1.2-2 .9-.7 3h-5l-.7-3-2-.9-2.7 1.2-2.5-4.2 2.3-2v-2.2l-2.3-2 2.5-4.2 2.7 1.2 2-.9z"/><circle cx="12" cy="12" r="3.6"/></svg>'

function closeAdminMenu() {
  const menu = $('shopAdminMenu'),
    toggle = $('shopAdminToggle')
  if (menu) menu.hidden = true
  if (toggle) toggle.setAttribute('aria-expanded', 'false')
}

function renderAdminBar() {
  const nav = $('shopAdminNav')
  const wrap = $('shopAdminMenuWrap')
  const menu = $('shopAdminMenu')
  const footerLink = $('shopAdminLink')
  if (!nav || !wrap || !menu) return
  closeAdminMenu()
  document.body.classList.toggle('has-shop-admin', !!adminSession || logoutRequired || loggingOut)
  if (logoutRequired || loggingOut) {
    const retry = (id) => {
      const b = document.createElement('button')
      b.type = 'button'
      if (id) b.id = id
      b.className = 'shop-admin-logout'
      b.textContent = loggingOut ? 'Déconnexion en cours…' : 'Déconnexion non confirmée · Réessayer'
      b.disabled = loggingOut
      b.onclick = shopLogout
      return b
    }
    nav.replaceChildren(retry('shopAdminLogout'))
    menu.replaceChildren(retry())
    nav.hidden = wrap.hidden = false
    if (footerLink) footerLink.hidden = true
    if (typeof currentProduct !== 'undefined' && currentProduct) updateProductAdmin(currentProduct)
    return
  }
  if (!adminSession) {
    nav.hidden = true
    wrap.hidden = true
    nav.replaceChildren()
    menu.replaceChildren()
    if (footerLink) footerLink.hidden = false
    if (typeof currentProduct !== 'undefined' && currentProduct) updateProductAdmin(currentProduct)
    return
  }
  const rights = adminSession.rights || []
  const items = [
    ['Accueil', '/admin#accueil', true],
    ['Commandes', '/admin#commandes', rights.includes('orders')],
    ['Produits', '/admin#produits', rights.includes('catalog')],
    ['Locations','/admin#locations',rights.includes('catalog') && rights.includes('orders') && !externalServices],
    ['Stock', '/admin#stock', rights.includes('catalog')],
    ['Promos', '/admin#promos', rights.includes('promotions')],
    ['Paramètres', '/admin#parametres', true, false, true],
    ['Boutique', '#catalogue', true, true],
  ].filter(([, , allowed]) => allowed)
  const makeLink = ([label, href, , current, iconOnly], compact) => {
    const a = document.createElement('a')
    a.href = href
    if (iconOnly && !compact) {
      a.innerHTML = adminGearSvg
      a.setAttribute('aria-label', label)
      a.title = label
    } else {
      a.textContent = label
    }
    if (current) a.setAttribute('aria-current', 'page')
    if (compact) a.onclick = closeAdminMenu
    return a
  }
  const makeLogout = (id) => {
    const b = document.createElement('button')
    b.type = 'button'
    if (id) b.id = id
    b.className = 'shop-admin-logout'
    b.textContent = 'Déconnexion'
    b.onclick = shopLogout
    return b
  }
  nav.replaceChildren(...items.map((item) => makeLink(item, false)), makeLogout('shopAdminLogout'))
  menu.replaceChildren(...items.map((item) => makeLink(item, true)), makeLogout())
  nav.hidden = false
  wrap.hidden = false
  if (footerLink) footerLink.hidden = true
  if (typeof currentProduct !== 'undefined' && currentProduct) updateProductAdmin(currentProduct)
}
$('shopAdminToggle')?.addEventListener('click', (e) => {
  e.stopPropagation()
  const menu = $('shopAdminMenu')
  const open = menu.hidden
  menu.hidden = !open
  $('shopAdminToggle').setAttribute('aria-expanded', String(open))
})
document.addEventListener('click', (e) => {
  if (!$('shopAdminMenuWrap')?.contains(e.target)) closeAdminMenu()
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeAdminMenu()
})
if (connected) {
  window.addEventListener('hashchange', () => {
    const slug = currentProductSlug()
    if (!slug || slug === lastVisitedProduct || adminSession) return
    lastVisitedProduct = slug
    shopRequest('visit', { product: slug }).catch(() => {})
  })
}
let initialVisitSent = false,
  lastVisitedProduct = ''

function currentProductSlug() {
  const m = /^#produit\/([a-z0-9-]+)$/i.exec(location.hash)
  return m ? m[1].toLowerCase() : ''
}

async function syncStore() {
  const epoch = adminEpoch
  const qs = new URLSearchParams(location.search)
  const src = qs.get('src') || qs.get('utm_source')
  const params = new URLSearchParams()
  if (src) params.set('src', src)
  if (initialVisitSent) {
    params.set('refresh', '1')
  } else {
    initialVisitSent = true
    if (document.referrer) {
      try {
        const refHost = new URL(document.referrer).hostname
        if (refHost && refHost !== location.hostname) params.set('ref', refHost)
      } catch {}
    }
    const slug = currentProductSlug()
    if (slug) {
      params.set('page', slug)
      lastVisitedProduct = slug
    }
  }
  const sessionPath = 'session' + (params.toString() ? '?' + params.toString() : '')
  if (src) {
    qs.delete('src')
    qs.delete('utm_source')
    const clean = location.pathname + (qs.toString() ? '?' + qs.toString() : '') + location.hash
    history.replaceState(null, '', clean)
  }
  const data = await shopRequest(sessionPath)
  if (epoch === adminEpoch && !logoutRequired && !loggingOut) adminSession = data.admin || null
  checkoutScope = data.checkoutScope
  shopBank = data.bank || null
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
  rentalOffers = new Map((data.rentals || []).map(x => [x.slug, x]))
  $('rentLink').hidden = !rentalOffers.size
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
const pendingCheckoutKey = 'recytech.shop.pending-checkout.1'
let checkoutScope

function pendingCheckout() {
  const saved = sessionStorage.getItem(pendingCheckoutKey)
  if (!saved) return null
  const pending = JSON.parse(saved)
  if (pending.scope !== checkoutScope)
    throw Error('Session de commande expirée. Contactez RecyTech avant de renouveler cet achat.')
  return pending
}

function acceptCheckout(record) {
  // Clear the basket first: a reload between these operations still recovers the order.
  sessionStorage.removeItem(cartKey)
  sessionStorage.removeItem(pendingCheckoutKey)
  sessionOrders.set(record.ref, record)
  order = record
  $('followOrder').href = '#suivi/' + record.ref
}

async function recoverPendingCheckout() {
  // Storage-disabled visitors may browse, but cannot create an unsafe checkout.
  try { sessionStorage.getItem(pendingCheckoutKey) } catch { return false }
  const pending = pendingCheckout()
  if (!pending) return false
  const { order: record } = await shopRequest('orders/pending', { key: pending.key })
  if (!record) return false
  acceptCheckout(record)
  cartItems.length = 0
  history.replaceState(null, '', '#suivi/' + record.ref)
  return true
}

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
  let pending = pendingCheckout()
  if (!pending) {
    pending = { key: crypto.randomUUID(), scope: checkoutScope }
    // Fail closed if persistent tab storage is unavailable.
    sessionStorage.setItem(pendingCheckoutKey, JSON.stringify(pending))
  }
  // The key stays unchanged if the form is edited after an ambiguous failure.
  try {
    acceptCheckout(await shopRequest('orders', { ...request, key: pending.key }))
  } catch (error) {
    const { order: record } = await shopRequest('orders/pending', { key: pending.key })
    if (!record) throw error
    acceptCheckout(record)
  }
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
