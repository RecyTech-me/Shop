function refreshDelivery() {
  const quote = quoteDelivery(cartItems),
    pickup = $('pickup').checked
  if (!cartItems.length) basketCode.reset()
  else basketCode.validate()
  const estimated = $('estimatedDelivery')
  const count = quote ? quote.parcels.length - quote.estimatedFrom : 0
  estimated.hidden = pickup || !count
  estimated.textContent = estimated.hidden
    ? ''
    : 'Poids manquant pour ' +
      count +
      (count === 1 ? ' article' : ' articles') +
      '. Le tarif maximal par colis s’applique à chaque article concerné.'
  const subtotal = discountTotals(cartItems, '', basketCode.current).total
  $('deliveryCost').textContent = quote ? format(quote.fee) : 'À confirmer'
  $('grandTotal').textContent = pickup
    ? format(subtotal)
    : quote
      ? format(subtotal + quote.fee)
      : 'À confirmer'
  saveBasket()
  $('orderButton').disabled = editing !== -1 || (!pickup && !quote)
}
$('shippingOptions').addEventListener('change', refreshDelivery)

function cartSubtotal() {
  return cartItems.reduce((n, x) => n + lineTotal(x), 0)
}
const help = $('feeHelp'),
  wrap = $('helpWrap')
let pinned = false

function showFees(open) {
  $('feeTip').hidden = !open
  help.setAttribute('aria-expanded', String(open))
  if (!open) pinned = false
}
wrap.addEventListener('pointerenter', (e) => {
  if (e.pointerType === 'mouse') showFees(true)
})
wrap.addEventListener('pointerleave', () => {
  if (!pinned && document.activeElement !== help) showFees(false)
})
help.addEventListener('focus', () => {
  if (help.matches(':focus-visible')) showFees(true)
})
help.addEventListener('click', () => {
  pinned = !pinned
  showFees(pinned)
})
help.addEventListener('blur', () => showFees(false))
document.addEventListener('click', (e) => {
  if (!wrap.contains(e.target)) showFees(false)
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') showFees(false)
})

// Amounts are in centimes and percentages in hundredths of a percent.
const basketCode = promoControl(
  'cart',
  () => cartItems,
  refreshDelivery,
  undefined,
  connected
    ? async (code) => {
        const campaign = await shopRequest('promotion', { code })
        campaigns.splice(0, campaigns.length, campaign)
      }
    : null,
)

let editing = -1

function mergeLine(line) {
  const found = cartItems.find(
    (x) => x.product === line.product && x.variant === line.variant && addonKey(x) === addonKey(line),
  )
  if (found) found.quantity += line.quantity
  else cartItems.push(line)
  return cartItems.indexOf(found || line)
}

function editor(x, i) {
  const p = itemProduct(x),
    variants = getVariants(p)
  const options =
    connected && configurationAxes(variants)
      ? '<div class="configuration-fields" id="cartConfiguration"></div>'
      : variants.length > 1
        ? '<fieldset><legend>Configuration</legend><div class="option-grid">' +
          variants
            .map((v) => {
              const disabled = getAvailable(p, v, x) < x.quantity
              return (
                '<label class="selection-card"><input type="radio" name="cartVariant" value="' +
                escapeHTML(v.id) +
                '" ' +
                (v.id === x.variant ? 'checked ' : '') +
                (disabled ? 'disabled' : '') +
                '><strong>' +
                escapeHTML(v.name) +
                '</strong><small>' +
                (disabled ? 'Stock insuffisant' : format(v.price)) +
                '</small></label>'
              )
            })
            .join('') +
          '</div></fieldset>'
        : ''
  const modelAddons = getModel(p).addons || []
  const cable = connected
    ? modelAddons
        .map((a, idx) => {
          const checked = addonLabels(x).some((lbl) => lbl.toLowerCase() === a.label.toLowerCase())
          return (
            '<label class="accessory-option"><input type="checkbox" data-cart-addon="' +
            idx +
            '" ' +
            (checked ? 'checked' : '') +
            '><span>' +
            escapeHTML(a.label) +
            '</span><strong>+ ' +
            format(a.cents / 100) +
            '</strong></label>'
          )
        })
        .join('')
    : getModel(p).accessory
      ? '<label class="accessory-option"><input type="checkbox" id="cartCable" ' +
        (x.accessory ? 'checked' : '') +
        '><span>Câble vidéo</span><strong>+ 5.00 CHF</strong></label>'
      : ''
  return (
    '<div class="basket-editor" id="editLine">' +
    options +
    cable +
    '<div class="edit-controls"><button class="basket-cancel" data-action="cancel" data-index="' +
    i +
    '">Annuler</button><button class="basket-save" data-action="save" data-index="' +
    i +
    '">Enregistrer</button></div></div>'
  )
}

function cartRow(x, i) {
  const p = itemProduct(x),
    v = itemVariant(x),
    variants = getVariants(p)
  const info = [
    variants.length > 1 ? v.name : '',
    ...addonLabels(x),
    connected && getModel(p).parts?.length ? 'Pack' : p[8] ? 'Ordinateur, écran, clavier et souris' : '',
  ]
    .filter(Boolean)
    .join(' · ')
  const link = '#produit/' + x.product
  const attr = ' data-index="' + i + '"'
  const limit = getAvailable(p, v) === 0
  const edit =
    getModel(p).accessory || variants.length > 1
      ? '<button data-action="edit" aria-expanded="' +
        (i === editing) +
        '"' +
        attr +
        '>Modifier</button>'
      : ''
  return (
    '<article class="basket-item"><a class="basket-image" href="' +
    escapeHTML(link) +
    '" tabindex="-1" aria-hidden="true">' +
    photo(p) +
    '</a>' +
    '<div class="basket-info"><h2><a href="' +
    escapeHTML(link) +
    '">' +
    escapeHTML(x.name) +
    '</a></h2>' +
    (info ? '<p>' + escapeHTML(info) + '</p>' : '') +
    (connected &&
    configurationAxes(variants) &&
    variants.some((other) => other.id !== v.id && getAvailable(p, other) > 0)
      ? '<a class="other-config" href="' + escapeHTML(link) + '">+ Ajouter une autre configuration</a>'
      : '') +
    '<div class="basket-actions">' +
    edit +
    '<button data-action="remove"' +
    attr +
    ' data-remove="' +
    i +
    '" aria-label="Retirer ' +
    escapeHTML(x.name) +
    '">Retirer</button></div></div>' +
    '<div class="quantity"><button data-action="decrease"' +
    attr +
    ' aria-label="Diminuer la quantité de ' +
    escapeHTML(x.name) +
    '" ' +
    (x.quantity === 1 ? 'disabled' : '') +
    '>−</button><output>' +
    x.quantity +
    '</output><button data-action="increase"' +
    attr +
    ' aria-label="Augmenter la quantité de ' +
    escapeHTML(x.name) +
    '" ' +
    (limit ? 'disabled' : '') +
    '>+</button></div>' +
    '<div class="basket-amount"><strong>' +
    format(lineTotal(x)) +
    '</strong>' +
    (x.quantity > 1 && (Array.isArray(x.addons) || !x.accessory)
      ? '<small>' + format(lineTotal(x) / x.quantity) + ' / unité</small>'
      : '') +
    '</div>' +
    (editing === i ? editor(x, i) : '') +
    '</article>'
  )
}

function drawCart() {
  const count = cartItems.reduce((n, x) => n + x.quantity, 0)
  $('cartCount').textContent = count
  $('cartButton').setAttribute('aria-label', 'Panier, ' + count + ' article' + (count === 1 ? '' : 's'))
  $('itemCount').textContent = count
  $('cartLayout').hidden = !count
  $('cartEmpty').hidden = !!count
  $('continueShopping').hidden = !count
  $('cartItems').innerHTML = cartItems.map(cartRow).join('')
  if ($('cartConfiguration')) {
    const line = cartItems[editing],
      p = itemProduct(line),
      variants = getVariants(p)
    configurationPicker(
      $('cartConfiguration'),
      variants,
      variants.findIndex((v) => v.id === line.variant),
      (v) => getAvailable(p, v, line) >= line.quantity,
    )
  }
  $('cartTotal').textContent = format(cartSubtotal())
  refreshDelivery()
  if (!$('cartPage').hidden) refreshPhotos($('cartItems'), true)
}

function updateCart() {
  render()
  drawCart()
  if (currentProduct) updatePurchase()
}

function changeLine(i, action, id, cable) {
  const x = cartItems[i]
  if (!x) return
  const p = itemProduct(x),
    v = itemVariant(x)
  let focus = action
  if (action === 'increase' && getAvailable(p, v) > 0) x.quantity++
  if (action === 'decrease' && x.quantity > 1) x.quantity--
  if (action === 'remove') {
    cartItems.splice(i, 1)
    editing = -1
    i = Math.min(i, cartItems.length - 1)
  }
  if (action === 'edit') {
    editing = editing === i ? -1 : i
  }
  if (action === 'cancel') {
    editing = -1
    focus = 'edit'
  }
  if (action === 'save') {
    const next = getVariants(p).find((opt) => opt.id === id)
    if (!next || getAvailable(p, next, x) < x.quantity) return
    const updated = makeLine(
      p,
      next,
      Array.isArray(cable) ? cable : !!cable && !!getModel(p).accessory,
      x.quantity,
    )
    cartItems.splice(i, 1)
    const duplicate = cartItems.some(
      (y) => y.product === x.product && y.variant === next.id && addonKey(y) === addonKey(updated),
    )
    if (duplicate) i = mergeLine(updated)
    else cartItems.splice(i, 0, updated)
    choices.set(p[6], {
      selectedVariant: getVariants(p).findIndex((opt) => opt.id === id),
      quantity: 1,
      accessory: updated.accessory,
      addons: addonLabels(updated),
    })
    editing = -1
    focus = 'edit'
    notifySaved('Panier mis à jour.')
  }
  updateCart()
  const panel = $('cartItems')
  const target =
    panel.querySelector('[data-index="' + i + '"][data-action="' + focus + '"]:not(:disabled)') ||
    panel.querySelector('[data-index="' + i + '"]:not(:disabled)') ||
    $('cartEmpty').querySelector('a')
  target?.focus({ preventScroll: true })
}
$('addButton').addEventListener('click', () => {
  const p = currentProduct,
    v = getVariants(p)[selectedVariant]
  if (quantity > getAvailable(p, v)) return
  mergeLine(makeLine(p, v, connected ? selectedAddons.slice() : accessory, quantity))
  updateCart()
  location.hash = 'panier'
})
$('cartButton').addEventListener('click', () => {
  location.hash = 'panier'
  window.scrollTo(0, 0)
})
$('cartItems').addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]')
  if (!b) return
  const i = Number(b.dataset.index),
    action = b.dataset.action
  if (action === 'save') {
    const id =
      $('cartConfiguration')?.dataset.variant ||
      $('cartItems').querySelector('input[name="cartVariant"]:checked')?.value ||
      cartItems[i].variant
    const p = itemProduct(cartItems[i])
    const addonSelection = connected
      ? [...$('cartItems').querySelectorAll('input[data-cart-addon]:checked')]
          .map((el) => (getModel(p).addons || [])[Number(el.dataset.cartAddon)])
          .filter(Boolean)
      : $('cartCable')?.checked
    changeLine(i, action, id, addonSelection)
  } else changeLine(i, action)
})
