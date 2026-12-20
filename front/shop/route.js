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
  if (p) {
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
window.addEventListener('hashchange', () => {
  route()
  setPageTitle()
})
restoreBasket()
updateCart()
route(true)
setPageTitle()
