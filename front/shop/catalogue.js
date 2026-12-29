const weightLabel = (g) => (g / 1000).toLocaleString('fr-CH', { maximumFractionDigits: 3 }) + ' kg'
const isFeatured = (p) => !!(connected ? getModel(p).featured : p[8])
const isPack = (p) => !!(connected ? getModel(p).pack : p[8])

function productWeight(p) {
  if (connected || p[6] !== 'noel') return getModel(p).weightGrams
  return bundleParts.reduce((n, [key]) => n + productModels[key].weightGrams, 0)
}
const itemVariant = (x) => getVariants(itemProduct(x)).find((v) => v.id === x.variant)
let active = 0,
  sortOrder = 'default'

function priceMatches(v) {
  const min = $('minPrice').value,
    max = $('maxPrice').value
  return (!min || v.price >= Number(min)) && (!max || v.price <= Number(max))
}

function render() {
  const query = normalizeText($('searchInput').value),
    min = $('minPrice').value,
    max = $('maxPrice').value
  const issue =
    Number(min) < 0 || Number(max) < 0
      ? 'Les prix doivent être positifs.'
      : min && max && Number(min) > Number(max)
        ? 'Le prix minimum dépasse le prix maximum.'
        : ''
  $('priceError').textContent = issue
  for (const id of ['minPrice', 'maxPrice']) $(id).setAttribute('aria-invalid', String(!!issue))
  let matches = products.map(listingProduct).filter(
    (x) =>
      (!active || active === x[2]) &&
      (x[4] > 0 || (rentalOffers.get(x[6])?.eta && !min && !max)) &&
      (!query ||
        normalizeText(
          x[0] +
            ' ' +
            x[1] +
            ' ' +
            getVariants(x)
              .map((v) => v.name)
              .join(' '),
        ).includes(query)),
  )
  const sort = sortOrder
  if (sort === 'default') matches.sort((a, b) => Number(isFeatured(b)) - Number(isFeatured(a)))
  if (sort === 'priceUp') matches.sort((a, b) => a[3] - b[3])
  if (sort === 'priceDown') matches.sort((a, b) => b[3] - a[3])
  if (sort === 'name') matches.sort((a, b) => a[0].localeCompare(b[0], 'fr'))
  $('filterButton').setAttribute('aria-label', min || max ? 'Filtres de prix actifs' : 'Filtres')
  $('filterButton').classList.toggle('has-filter', Boolean(min || max))
  $('results').textContent = matches.length + ' produit' + (matches.length === 1 ? '' : 's')
  $('categoryNav').innerHTML = categories
    .map(
      ([name, icon], i) =>
        '<button class="chip ' +
        (active === i ? 'active' : '') +
        '" aria-pressed="' +
        (active === i) +
        '" data-category="' +
        i +
        '">' +
        svg(icon) +
        escapeHTML(name) +
        '</button>',
    )
    .join('')
  photoObserver?.disconnect()
  $('products').innerHTML =
    matches
      .map(
        (p) =>
          '<a class="product' +
          (isFeatured(p) ? ' seasonal' : '') +
          (isPack(p) ? ' pack-card' : '') +
          '" href="#produit/' +
          escapeHTML(p[6]) +
          '"><div class="photo">' +
          photo(p) +
          '</div><div class="details">' +
          (connected && isFeatured(p) ? '<span class="featured-pill">À la une</span>' : '') +
          '<h2 class="title">' +
          escapeHTML(p[0]) +
          '</h2><div class="bottom"><div><div class="priceblock">' +
          (p[5] ? '<span class="from">Dès</span>' : '') +
          '<span class="price">' +
          format(p[3]) +
          '</span></div>' +
          (p[4]
            ? '<div class="stock"><span class="dot"></span>' + escapeHTML(p[4]) + ' en stock</div>'
            : '<div class="stock rented" title="' +
              escapeHTML(rentETAShort(p[6])) +
              '"><span class="dot"></span><span>En location</span><span class="rent-eta-tip" role="tooltip">' +
              escapeHTML(rentETAShort(p[6])) +
              '</span></div>') +
          '</div><span class="arrow" aria-hidden="true">' +
          svg('arrow') +
          '</span></div></div></a>',
      )
      .join('') ||
    '<div class="empty"><h2>Aucun produit trouvé</h2><p>Essayez une autre recherche ou catégorie.</p><button class="reset" data-clear>Tout réinitialiser</button></div>'
  refreshPhotos($('products'))
}
$('categoryNav').addEventListener('click', (e) => {
  const b = e.target.closest('[data-category]')
  if (b) {
    const left = $('categoryNav').scrollLeft
    active = Number(b.dataset.category)
    render()
    $('categoryNav').scrollLeft = left
    const selected = $('categoryNav').querySelector('.active')
    selected?.focus({ preventScroll: true })
  }
})
;['searchInput', 'minPrice', 'maxPrice'].forEach((x) => $(x).addEventListener('input', render))
$('filterButton').addEventListener('click', () => {
  const open = $('filterPanel').classList.toggle('open')
  $('filterButton').setAttribute('aria-expanded', open)
})

function reset() {
  active = 0
  $('searchInput').value = ''
  $('minPrice').value = ''
  $('maxPrice').value = ''
  setSort('default')
  render()
}
$('reset').addEventListener('click', () => {
  $('minPrice').value = ''
  $('maxPrice').value = ''
  render()
})

function setSort(order) {
  sortOrder = order
  const select = $('sortOrderField')
  if (select.value !== order) {
    select.value = order
    select.dispatchEvent(new Event('change'))
  }
}
$('sortOrderField').onchange = (e) => {
  setSort(e.target.value)
  render()
}
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-clear]')) {
    reset()
    $('searchInput').focus()
  }
})
let currentProduct = null,
  selectedVariant = 0,
  quantity = 1,
  accessory = false,
  selectedAddons = []
const cartItems = [],
  choices = new Map()
let listingY = 0,
  lastCard = ''

function returnHome() {
  listingY = 0
  lastCard = ''
  if (!currentProduct) window.scrollTo(0, 0)
}
document.addEventListener('click', (e) => {
  if (
    e.target.closest('a.brand') &&
    !e.defaultPrevented &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.shiftKey &&
    !e.altKey &&
    e.button === 0
  )
    returnHome()
})
if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
window.addEventListener(
  'scroll',
  () => {
    if (!currentProduct && !$('listing').hidden && !location.hash.startsWith('#produit/'))
      listingY = window.scrollY
  },
  { passive: true },
)
$('products').addEventListener('click', (e) => {
  const link = e.target.closest('a.product')
  if (link) {
    listingY = window.scrollY
    lastCard = link.hash
  }
})

function getAvailable(p, v, ignoreLine, totalPool = false) {
  if (connected && !publishedSlugs.has(p[6])) return 0
  if (connected && v?.parts?.length)
    return Math.min(
      ...v.parts.map((c) => {
        const part = products.find((item) => item[6] === c.product)
        const variant = part && getVariants(part).find((o) => o.id === c.variant)
        return variant ? Math.floor(getAvailable(part, variant, ignoreLine) / c.qty) : 0
      }),
    )
  if (!connected && p[6] === 'noel')
    return Math.min(
      ...bundleParts.map(([key, id]) => {
        const part = products.find((item) => item[6] === key)
        return getAvailable(
          part,
          getVariants(part).find((option) => option.id === id),
        )
      }),
    )
  const inPack = !connected && bundleParts.some(([key, id]) => key === p[6] && id === v.id)
  const reserved = connected
    ? []
    : [...sessionOrders.values()].filter((o) => !o.cancelled).flatMap((o) => o.lines)
  let packUsed = 0,
    exactUsed = 0
  if (connected)
    for (const line of cartItems) {
      if (line === ignoreLine) continue
      for (const part of productModels[line.product]?.parts || []) {
        if (part.product !== p[6]) continue
        const exact = part.variant === v.id
        if (exact) exactUsed += part.qty * line.quantity
        if (exact || (v.pool && getVariants(p).some((a) => a.id === part.variant && a.pool === v.pool)))
          packUsed += part.qty * line.quantity
      }
    }
  const used =
    packUsed +
    cartItems
      .concat(reserved)
      .reduce(
        (n, x) =>
          n +
          (x !== ignoreLine &&
          ((x.product === p[6] && (x.variant === v.id || (v.pool && itemVariant(x)?.pool === v.pool))) ||
            (inPack && x.product === 'noel'))
            ? x.quantity
            : 0),
        0,
      )
  if (v.orderLimit && !totalPool) {
    const taken = cartItems.reduce(
      (sum, line) =>
        sum +
        (line !== ignoreLine && line.product === p[6] && line.variant === v.id ? line.quantity : 0),
      0,
    )
    return Math.max(0, Math.min(v.stock - used, v.orderLimit - taken - exactUsed))
  }
  return Math.max(0, v.stock - used)
}

function listingProduct(p) {
  const available = getVariants(p).filter((v) => getAvailable(p, v) > 0 && priceMatches(v))
  const prices = new Set(available.map((v) => v.price)),
    card = p.slice()
  card[3] = prices.size ? Math.min(...prices) : p[3]
  card[4] = available
    .filter((v, i) => !v.pool || available.findIndex((x) => x.pool === v.pool) === i)
    .reduce((n, v) => n + getAvailable(p, v, undefined, true), 0)
  card[5] = prices.size > 1
  return card
}

function productPrice() {
  return getVariants(currentProduct)[selectedVariant].price
}

function updatePurchase() {
  const variants = getVariants(currentProduct),
    v = variants[selectedVariant],
    stock = getAvailable(currentProduct, v)
  quantity = Math.min(Math.max(quantity, 1), Math.max(stock, 1))
  $('unitPrice').textContent = format(productPrice())
  rentalDetail(currentProduct)
  $('detailStock').textContent = stock
    ? v.orderLimit
      ? '1 par configuration et par commande'
      : stock + ' en stock'
    : 'Indisponible'
  $('detailStock').parentElement?.classList.toggle('unavailable', stock === 0)
  $('qtyValue').textContent = quantity
  $('decreaseQty').disabled = quantity <= 1
  $('increaseQty').disabled = quantity >= stock
  $('addButton').disabled = stock === 0
  const extraPerUnit = connected ? selectedAddons.reduce((s, a) => s + a.cents, 0) / 100 : 0
  $('addTotal').hidden = (quantity === 1 && !accessory && !selectedAddons.length) || !stock
  $('addTotal').textContent = format(
    connected
      ? (productPrice() + extraPerUnit) * quantity
      : productPrice() * quantity + (accessory ? cablePrice : 0),
  )
  const selectedSpecs = new Map()
  if (connected) {
    for (const option of v.name.split(' · ')) {
      const match = option.match(/^(.+?)\s*:\s*(.+)$/)
      if (match) selectedSpecs.set(match[1], match[2])
    }
  }
  const grams = v.parts?.some((part) => part.grams === 0)
    ? 0
    : (v.grams ?? productWeight(currentProduct))
  $('specList').innerHTML = [
    ...getModel(currentProduct).specs,
    ['Poids', grams > 0 ? weightLabel(grams) : 'À confirmer'],
  ]
    .map(
      ([key, val]) =>
        '<div><dt>' +
        escapeHTML(key) +
        '</dt><dd>' +
        escapeHTML(
          connected
            ? selectedSpecs.get(key) || val
            : key === 'Mémoire vive'
              ? /^\d+$/.test(v.id)
                ? v.id + ' Go'
                : v.name
              : val,
        ) +
        '</dd></div>',
    )
    .join('')
  for (const radio of $('variantOptions').querySelectorAll('input')) {
    const variant = variants[Number(radio.value)]
    radio.disabled = !getAvailable(currentProduct, variant)
    radio.closest('label').querySelector('small').textContent = radio.disabled
      ? 'Indisponible'
      : format(variant.price)
  }
  choices.set(currentProduct[6], {
    selectedVariant,
    variantId: variants[selectedVariant]?.id,
    quantity,
    accessory,
    addons: selectedAddons.map((a) => a.label),
  })
}

function updateProductAdmin(p) {
  const box = $('productAdminActions')
  if (!box) return
  const canCatalog = !!(connected && adminSession?.rights?.includes('catalog'))
  const canStock = canCatalog && !isPack(p)
  box.hidden = !canCatalog
  if (!canCatalog) return
  const edit = $('editProductLink')
  edit.textContent = isPack(p) ? 'Modifier le pack' : 'Modifier le produit'
  edit.href = '/admin#produits/' + encodeURIComponent(p[6])
  const stock = $('manageStockLink')
  stock.hidden = !canStock
  stock.href = '/admin#stock/' + encodeURIComponent(p[6])
}

function showProduct(p) {
  currentProduct = p
  updateProductAdmin(p)
  const saved = choices.get(p[6])
  const model = getModel(p),
    variants = getVariants(p)
  if (!variants.length) {
    showInfo('produit-indisponible')
    return
  }
  const byId = saved?.variantId != null ? variants.findIndex((v) => v.id === saved.variantId) : -1
  selectedVariant =
    byId >= 0 ? byId : Math.min(Math.max(0, saved?.selectedVariant ?? 0), variants.length - 1)
  quantity = saved?.quantity ?? 1
  accessory = saved?.accessory ?? false
  selectedAddons = connected ? (model.addons || []).filter((a) => saved?.addons?.includes(a.label)) : []
  const match = variants.findIndex((v) => getAvailable(p, v) > 0 && priceMatches(v))
  if (!saved?.explicit && match >= 0 && variants[selectedVariant] && !priceMatches(variants[selectedVariant])) {
    selectedVariant = match
    quantity = 1
  }
  if (!variants[selectedVariant] || !getAvailable(p, variants[selectedVariant])) {
    selectedVariant = Math.max(
      0,
      variants.findIndex((v) => getAvailable(p, v) > 0),
    )
    quantity = 1
  }
  $('listing').hidden = true
  $('productPage').hidden = false
  const contents = $('packContents')
  contents.replaceChildren()
  const composition = connected
    ? (getModel(p).parts || []).map((c) => [c.product, c.variant, c.qty])
    : p[8]
      ? bundleParts
      : []
  contents.hidden = !composition.length
  if (composition.length) {
    const heading = document.createElement('h2')
    heading.textContent = 'Contenu du pack'
    contents.append(heading)
    for (const [key, id, qty = 1] of composition) {
      const item = products.find((a) => a[6] === key),
        v = getVariants(item).find((v) => v.id === id)
      const link = document.createElement('a')
      link.href = '#produit/' + key
      link.onclick = () =>
        choices.set(key, {
          selectedVariant: getVariants(item).findIndex((option) => option.id === id),
          quantity: 1,
          accessory: false,
          explicit: true,
        })
      link.textContent =
        (qty > 1 ? qty + ' × ' : '') +
        item[0] +
        (id === 'base' || !v || v.name === 'Configuration standard' ? '' : ' · ' + v.name) +
        ' →'
      contents.append(link)
    }
  }
  $('detailTitle').textContent = p[0]
  const description = $('productDescription')
  description.hidden = !model.description?.trim()
  description.querySelector('p').textContent = model.description || ''
  renderGallery(p)
  $('configuration').hidden = variants.length === 1
  const picker = $('variantOptions')
  if (
    !configurationPicker(
      picker,
      variants,
      selectedVariant,
      (v) => getAvailable(p, v) > 0,
      (index) => {
        selectedVariant = index
        quantity = 1
        updatePurchase()
      },
    )
  )
    picker.innerHTML = variants
      .map(
        (v, i) =>
          '<label class="selection-card"><input type="radio" name="configuration" value="' +
          i +
          '" ' +
          (i === selectedVariant ? 'checked' : '') +
          '><strong>' +
          escapeHTML(v.name) +
          '</strong><small>' +
          format(v.price) +
          '</small></label>',
      )
      .join('')
  $('includedPower').hidden = p[2] === 4
  $('powerLabel').textContent = isPack(p)
    ? 'Câbles d’alimentation fournis'
    : p[2] === 1
      ? 'Chargeur fourni'
      : 'Câble d’alimentation fourni'
  if (connected) {
    const list = model.addons || []
    $('accessoryField').hidden = !list.length
    $('addonOptions').innerHTML = list
      .map((a, i) => {
        const checked = selectedAddons.some((s) => s.label === a.label)
        return (
          '<label class="accessory-option"><input type="checkbox" data-addon-index="' +
          i +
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
  } else {
    $('accessoryField').hidden = !model.accessory
    $('videoCable').checked = accessory
  }
  updatePurchase()
}
$('variantOptions').addEventListener('change', (e) => {
  if (e.target.name === 'configuration') {
    selectedVariant = Number(e.target.value)
    quantity = 1
    updatePurchase()
  }
})
$('addonOptions').addEventListener('change', (e) => {
  if (connected) {
    const list = getModel(currentProduct).addons || []
    selectedAddons = [...$('addonOptions').querySelectorAll('input:checked')]
      .map((el) => list[Number(el.dataset.addonIndex)])
      .filter(Boolean)
    accessory = selectedAddons.length > 0
  } else {
    accessory = getModel(currentProduct).accessory && e.target.checked
  }
  updatePurchase()
})
$('decreaseQty').addEventListener('click', () => {
  quantity--
  updatePurchase()
})
$('increaseQty').addEventListener('click', () => {
  quantity++
  updatePurchase()
})

function updateDock() {
  const slot = $('buySlot'),
    button = $('addButton')
  const rect = slot.getBoundingClientRect()
  const dock = innerWidth <= 720 && rect.width > 0 && rect.bottom < 0
  if (dock) slot.style.minHeight = button.offsetHeight + 'px'
  else slot.style.minHeight = ''
  slot.classList.toggle('docked', dock)
}
if (window.ResizeObserver) {
  const sizeWatcher = new ResizeObserver(updateDock)
  sizeWatcher.observe($('productPage'))
  sizeWatcher.observe($('addButton'))
  window.addEventListener('resize', updateDock)
  window.addEventListener('scroll', updateDock, { passive: true })
  window.addEventListener('hashchange', () => requestAnimationFrame(updateDock))
}
