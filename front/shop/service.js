const sessionOrders = new Map()
const cartKey = 'recytech.shop.cart.2'

function saveBasket() {
  try {
    if (!cartItems.length) {
      sessionStorage.removeItem(cartKey)
      return
    }
    const lines = cartItems.map(({ product, variant, accessory, addons, quantity }) => ({
      product,
      variant,
      accessory,
      ...(Array.isArray(addons) ? { addons: addons.map((a) => a.label) } : {}),
      quantity,
    }))
    sessionStorage.setItem(
      cartKey,
      JSON.stringify({ lines, pickup: $('pickup').checked, code: basketCode.current?.code }),
    )
  } catch {
    /* Private browsing may disable storage. */
  }
}

function restoreBasket() {
  let data
  try {
    const saved = sessionStorage.getItem(cartKey)
    if (!saved || saved.length > 250000) return
    data = JSON.parse(saved)
  } catch {
    return
  }
  if (
    !Array.isArray(data?.lines) ||
    data.lines.length > products.reduce((n, p) => n + 2 * getVariants(p).length, 0)
  )
    return
  let changed = false
  for (const stored of data.lines) {
    const p = stored && itemProduct(stored),
      v = p && itemVariant(stored)
    if (!v || !Number.isInteger(stored.quantity) || stored.quantity < 1) {
      changed = true
      continue
    }
    const quantity = Math.min(getAvailable(p, v), stored.quantity)
    if (quantity !== stored.quantity) changed = true
    if (quantity) {
      const addonArg = connected
        ? Array.isArray(stored.addons)
          ? stored.addons
          : stored.accessory === true
            ? ['Câble vidéo']
            : []
        : stored.accessory === true && !!getModel(p).accessory
      mergeLine(makeLine(p, v, addonArg, quantity))
    }
  }
  if (data.pickup === true) $('pickup').checked = true
  if (data.code && typeof data.code === 'string' && data.code.length <= 100 && cartItems.length) {
    $('cartCode').value = data.code
    $('cartApply').click()
  }
  if (changed) notifySaved('Panier ajusté aux disponibilités.')
}

function servicePage(id, title) {
  const main = $(id),
    h = main.querySelector('h1')
  main.hidden = false
  currentProduct = null
  h.textContent = title
  transitionTo(main)
  window.scrollTo(0, 0)
  h.focus({ preventScroll: true })
}

function showInfo(slug) {
  const page = Object.hasOwn(pages, slug) ? pages[slug] : null,
    body = $('pageBody')
  body.replaceChildren()
  const add = (parent, tag, value) => {
    const el = document.createElement(tag)
    el.textContent = value
    parent.append(el)
    return el
  }
  if (!page) {
    servicePage('information', 'Page introuvable')
    add(body, 'p', 'Cette page ou ce produit n’est plus disponible.')
    add(body, 'a', 'Voir les produits').href = '#catalogue'
    return
  }
  servicePage('information', page.title)
  add(body, 'p', page.intro)
  if (slug === 'remboursements-retours')
    add(body, 'a', 'Faire une demande depuis ma commande').href = '#suivi'
  for (const block of page.sections) {
    const section = add(body, 'section', '')
    add(section, 'h2', block.title)
    for (const p of block.paragraphs) add(section, 'p', p)
    if (block.bullets.length) {
      const ul = add(section, 'ul', '')
      for (const bullet of block.bullets) add(ul, 'li', bullet)
    }
  }
}
let lookupTask

function showLookup(expired = false, prefillRef = '') {
  $('lookupHeading').textContent = prefillRef
    ? 'Vérifiez votre accès'
    : expired
      ? 'Lien expiré ou invalide'
      : 'Retrouver une commande'
  $('lookupHint').textContent = prefillRef
    ? 'Pour votre sécurité, confirmez l’adresse e-mail utilisée lors de la commande pour recevoir un lien d’accès unique.'
    : expired
      ? 'Indiquez votre numéro de commande et votre adresse e-mail pour demander un nouveau lien.'
      : 'Utilisez les coordonnées renseignées lors de votre achat.'
  $('requestLink').hidden = expired
  $('findMyOrder').textContent = expired ? 'Demander un nouveau lien' : 'Retrouver ma commande'
  $('lookupForm').dataset.recover = String(expired)
  $('lookupForm').reset()
  if (prefillRef) $('lookupRef').value = prefillRef
  servicePage('lookup', 'Suivre ma commande')
  $('lookupResult').textContent = ''
  const list = $('recentOrders')
  list.replaceChildren()
  for (const [key, o] of [...sessionOrders].reverse()) {
    const a = document.createElement('a')
    a.href = '#suivi/' + key
    a.textContent = 'Commande ' + o.ref + ' · ' + format(orderAmounts(o.method, o).total) + ' →'
    list.append(a)
  }
}
$('requestLink').onclick = () => {
  const form = $('lookupForm')
  form.dataset.recover = 'true'
  $('lookupHeading').textContent = 'Nouveau lien de suivi'
  $('lookupHint').textContent = 'Utilisez l’adresse e-mail renseignée lors de votre achat.'
  $('requestLink').hidden = true
  $('findMyOrder').textContent = 'Demander un nouveau lien'
  $('lookupResult').textContent = ''
  $('lookupRef').focus()
}
$('lookupForm').onsubmit = async (e) => {
  e.preventDefault()
  const form = e.target,
    button = $('findMyOrder'),
    result = $('lookupResult')
  if (button.disabled) return
  const task = (lookupTask = new AbortController())
  const recover = form.dataset.recover === 'true'
  const ref = normalizeText($('lookupRef').value).toUpperCase(),
    email = $('lookupEmail').value.trim().toLowerCase()
  form.setAttribute('aria-busy', 'true')
  button.disabled = $('requestLink').disabled = true
  result.textContent = 'Vérification en cours…'
  try {
    await new Promise((resolve) => setTimeout(resolve, 180))
    if (task.signal.aborted) return
    const found = [...sessionOrders].find(
      ([, o]) => o.ref === ref && o.contactEmail.toLowerCase() === email,
    )
    if (!recover && found) {
      location.hash = 'suivi/' + found[0]
      return
    }
    if (!navigator.onLine) {
      result.textContent = 'Connexion perdue. Vos informations ont été conservées.'
      button.textContent = 'Réessayer'
      return
    }
    if (!recover) {
      result.textContent =
        'Commande introuvable dans cette session. Vous pouvez demander un nouveau lien.'
      return
    }
    if (connected) {
      await shopRequest('recover', { ref, email })
      result.textContent = externalServices
        ? 'Si les informations correspondent, vous recevrez un lien par e-mail.'
        : 'Demande enregistrée localement. Aucun e-mail envoyé.'
      return
    }
    result.textContent = 'Demande simulée. Aucun e-mail envoyé dans cette version locale.'
    if (found) {
      const key = crypto.randomUUID()
      sessionOrders.delete(found[0])
      sessionOrders.set(key, found[1])
      history.replaceState(null, '', '#suivi')
      showLookup()
      $('lookupResult').textContent =
        'Lien renouvelé localement. Ouvrez votre commande ci-dessus. Aucun e-mail envoyé.'
    }
  } catch (error) {
    result.textContent = error.message
  } finally {
    button.disabled = $('requestLink').disabled = false
    form.removeAttribute('aria-busy')
  }
}
let photos = [],
  photoIndex = 0

function paintPhoto(box) {
  const current = photos[photoIndex]
  if (current.image) {
    box.replaceChildren(current.image.cloneNode())
    return
  }
  box.innerHTML = photo(current, true)
  refreshPhotos(box, true)
}

function selectPhoto(index) {
  photoIndex = (index + photos.length) % photos.length
  const current = photos[photoIndex]
  $('detailVisual').classList.toggle('seasonal', !current.image && isFeatured(current))
  $('detailVisual').classList.toggle('pack-visual', !current.image && isPack(current))
  $('detailVisual').setAttribute('aria-label', 'Agrandir · ' + current[0])
  paintPhoto($('detailVisual'))
  ;[...$('thumbnails').children].forEach((b, i) =>
    b.setAttribute('aria-pressed', String(i === photoIndex)),
  )
  if ($('photoZoom').open) paintPhoto($('photoZoom').querySelector('div'))
}

function renderGallery(p) {
  const strip = $('thumbnails')
  strip.replaceChildren()
  const keys = !connected && p[8] ? bundleParts.map(([key]) => key) : getModel(p).gallery || []
  photos = [p, ...keys.map((key) => products.find((item) => item[6] === key)).filter(Boolean)]
  for (const [i, url] of (getModel(p).extraPhotos || []).entries()) {
    if (!Object.values(originalPhotos).includes(url) && !/^\/api\/photos\/\d+\/\d+$/.test(url)) continue
    const image = new Image()
    image.alt = p[0] + ' · Vue ' + (i + 2)
    image.referrerPolicy = 'no-referrer'
    image.src = url
    photos.push({ image, 0: image.alt })
  }
  if (photos.length > 1)
    photos.forEach((item, i) => {
      const b = document.createElement('button'),
        img = new Image()
      img.alt = ''
      img.referrerPolicy = 'no-referrer'
      img.src = item.image?.src || getModel(p).cover || imageAssets[item[6]]
      b.append(img)
      if (item.image) {
        b.hidden = true
        img.onload = () => {
          b.hidden = false
        }
        img.onerror = () => {
          b.hidden = true
          if (photos[photoIndex] === item) selectPhoto(0)
        }
      }
      b.setAttribute('aria-label', 'Photo ' + (i + 1) + ' · ' + item[0])
      b.onclick = () => selectPhoto(i)
      strip.append(b)
    })
  selectPhoto(0)
}
$('detailVisual').onclick = () => {
  const box = $('photoZoom')
  paintPhoto(box.querySelector('div'))
  box.showModal()
}
$('photoZoom').querySelector('button').onclick = () => $('photoZoom').close()
$('photoZoom').onclick = (e) => {
  if (e.target === $('photoZoom')) $('photoZoom').close()
}
for (const panel of [$('photoZoom'), $('thumbnails')])
  panel.onkeydown = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key) || photos.length < 2) return
    e.preventDefault()
    const step = e.key === 'ArrowLeft' ? -1 : 1
    let next = photoIndex
    do {
      next = (next + step + photos.length) % photos.length
    } while ($('thumbnails').children[next].hidden)
    selectPhoto(next)
    if (panel === $('thumbnails')) panel.children[photoIndex].focus()
  }
