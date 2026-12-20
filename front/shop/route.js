function route(initial = false) {
  lookupTask?.abort()
  checkoutAttempt++
  const slug = location.hash.slice(1) || 'catalogue'
  if ($('photoZoom').open) $('photoZoom').close()
  for (const page of document.querySelectorAll('main')) page.hidden = true
  currentProduct = null
  editing = -1
  if (slug === 'suivi') {
    showLookup()
    return
  }
  if (slug.startsWith('suivi/')) {
    const selected = sessionOrders.get(slug.slice(6))
    if (!selected) {
      showLookup(true)
      return
    }
    order = selected
    showOrder()
    return
  }
  if (['commande', 'verification', 'simulation'].includes(slug)) {
    if (!openCheckout(slug)) location.replace('#panier')
    return
  }
  if (slug === 'panier') {
    $('cartPage').hidden = false
    drawCart()
    transitionTo($('cartPage'))
    $('cartTitle').focus({ preventScroll: true })
    window.scrollTo(0, 0)
    return
  }
  const p = slug.startsWith('produit/') ? products.find((x) => x[6] === slug.slice(8)) : null
  if (p && (!connected || publishedSlugs.has(p[6]))) {
    showProduct(p)
    transitionTo($('productPage'))
    $('detailTitle').focus({ preventScroll: true })
    window.scrollTo(0, 0)
    return
  }
  if (slug !== 'catalogue') {
    showInfo(slug)
    return
  }
  $('listing').hidden = false
  transitionTo($('listing'))
  const target = listingY
  const last =
    lastCard && [...$('products').querySelectorAll('a')].find((link) => link.hash === lastCard)
  if (!initial) (last || $('listing').querySelector('h1')).focus({ preventScroll: true })
  window.scrollTo(0, target)
  requestAnimationFrame(() => {
    if (!$('listing').hidden) window.scrollTo(0, target)
  })
}
function initializeShop() {
  window.addEventListener('hashchange', async () => {
    const hash = location.hash
    if (connected && (hash === '#suivi' || hash.startsWith('#suivi/'))) {
      try {
        await syncStore()
        render()
      } catch {
        notifySaved('Actualisation impossible. Rechargez la page.')
      }
      if (location.hash !== hash) return
    }
    route()
    setPageTitle()
  })
  restoreBasket()
  updateCart()
  route(true)
  setPageTitle()
}
async function openConnected() {
  const link = location.hash.startsWith('#acces/') ? location.hash.slice(7) : null
  if (link) history.replaceState(null, '', '#suivi')
  try {
    await syncStore()
    if (link) {
      try {
        const { ref } = await shopRequest('exchange', { key: link })
        await syncStore()
        history.replaceState(null, '', '#suivi/' + ref)
      } catch {
        history.replaceState(null, '', '#suivi/invalide')
      }
    }
    initializeShop()
  } catch {
    showInfo('indisponible')
    $('information').querySelector('h1').textContent = 'Boutique indisponible'
    const retry = document.createElement('button')
    retry.className = 'basket-save'
    retry.textContent = 'Réessayer'
    retry.onclick = () => location.reload()
    $('pageBody').replaceChildren(retry)
  }
}
if (connected) openConnected()
else initializeShop()
