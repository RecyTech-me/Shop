function route(initial = false) {
  lookupTask?.abort()
  checkoutAttempt++
  const slug = location.hash.slice(1) || 'catalogue'
  if (!slug.startsWith('suivi/')) clearStripeWidget()
  if ($('photoZoom').open) $('photoZoom').close()
  for (const page of document.querySelectorAll('main')) page.hidden = true
  currentProduct = null
  editing = -1
  if (connected && slug.startsWith('devis/')) return rentalTracking(slug.slice(6))
  if (connected && (slug === 'location' || slug.startsWith('location/'))) {
    openRental(slug.split('/')[1])
    return
  }
  if (slug === 'suivi') {
    showLookup()
    return
  }
  if (slug.startsWith('suivi/')) {
    const ref = slug.slice(6)
    const selected = sessionOrders.get(ref)
    if (!selected) {
      showLookup(true, /^RT-[A-Z0-9-]+$/i.test(ref) ? ref.toUpperCase() : '')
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

async function redeemAccessLink(hash) {
  history.replaceState(null, '', '#suivi')
  let destination = '#suivi/invalide'
  try {
    const { ref } = await shopRequest('exchange', { key: hash.slice(7) })
    await syncStore()
    destination = '#suivi/' + ref
  } catch {
    // The lookup page can request a replacement for an invalid or used link.
  }
  if (location.hash === '#suivi') history.replaceState(null, '', destination)
}

function initializeShop() {
  window.addEventListener('hashchange', async () => {
    let hash = location.hash
    if (connected && hash.startsWith('#acces/')) {
      await redeemAccessLink(hash)
      hash = location.hash
    }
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
  const accessHash = location.hash.startsWith('#acces/') ? location.hash : null
  try {
    await syncStore()
    if (accessHash && location.hash === accessHash) await redeemAccessLink(accessHash)
    await recoverPendingCheckout()
    initializeShop()
  } catch (error) {
    showInfo('indisponible')
    $('information').querySelector('h1').textContent = 'Boutique indisponible'
    const retry = document.createElement('button')
    retry.className = 'basket-save'
    retry.textContent = 'Réessayer'
    retry.onclick = () => location.reload()
    $('pageBody').replaceChildren(document.createTextNode(error.message || 'Réessayez.'), retry)
  }
}
if (connected) openConnected()
else initializeShop()
