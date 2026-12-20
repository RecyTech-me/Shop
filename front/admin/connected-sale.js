let saleItems = [],
  saleKey
function openSale() {
  saleItems = []
  saleKey = crypto.randomUUID()
  $('saleForm').reset()
  $('salePaid').value = 'due'
  $('saleHits').hidden = true
  $('saleContact').open = true
  setSaleMode(true)
}
for (const id of ['saleCamera', 'manualToggle']) $(id).hidden = true
$('saleMemo').parentElement.hidden = true
$('saleContact').querySelector('summary').textContent = 'Coordonnées'
for (const id of ['saleFirst', 'saleLast', 'saleEmail']) $(id).required = true
$('saleSearch').placeholder = 'Produit ou configuration'
$('saleSearch').setAttribute('aria-label', 'Rechercher un produit')
for (const b of $('saleModes').children) {
  b.hidden = b.dataset.mode === 'now'
  b.onclick = () => setSaleMode(b.dataset.mode === 'later')
}
function setSaleMode(pickup) {
  for (const b of $('saleModes').children)
    b.setAttribute('aria-pressed', String(b.dataset.mode === (pickup ? 'later' : 'ship')))
  $('saleAddress').hidden = $('saleAddress').disabled = pickup
  $('salePay').replaceChildren()
  for (const method of pickup ? ['cash', 'transfer'] : ['transfer'])
    $('salePay').add(new Option(checkoutMethods[method], method))
  renderSale()
}
function saleHitsList() {
  const box = $('saleHits'),
    term = normalizeSearch($('saleSearch').value)
  box.replaceChildren()
  box.hidden = false
  for (const { item } of catalog.values())
    if (item.published)
      for (const v of item.variants) {
        const limit = data.stock.find((g) => g.id === v.id)?.available
        const name = item.name + ' · ' + v.label
        if (!limit || !normalizeSearch(name).includes(term)) continue
        box.append(
          button(name + ' · ' + money(v.cents), () => {
            let line = saleItems.find((l) => l.id === v.id)
            if (!line)
              saleItems.push({
                id: v.id,
                name,
                unit: v.cents / 100,
                weights: [v.grams],
                product: item.slug,
                variant: v.code,
                quantity: 1,
                limit,
              })
            else if (line.quantity < limit) line.quantity++
            box.hidden = true
            renderSale()
          }),
        )
      }
  if (!box.children.length) box.textContent = 'Aucun article disponible.'
}
$('saleBrowse').onclick = saleHitsList
$('saleSearch').oninput = saleHitsList
$('salePay').onchange = renderSale
$('saleCancel').onclick = () => (location.hash = 'commandes')
function renderSale() {
  const rows = $('saleRows')
  rows.replaceChildren()
  for (const l of saleItems) {
    const row = el('div', '', 'co-heading')
    const add = button('+', () => {
      l.quantity++
      renderSale()
    })
    add.disabled = l.quantity >= l.limit
    row.append(
      el('span', l.name),
      button('−', () => {
        if (!--l.quantity) saleItems.splice(saleItems.indexOf(l), 1)
        renderSale()
      }),
      el('b', l.quantity),
      add,
      el('b', format(l.unit * l.quantity)),
    )
    rows.append(row)
  }
  const pickup = $('saleAddress').disabled
  const fee = pickup ? 0 : quoteDelivery(saleItems)?.fee
  const { subtotal, saving, total } = discountTotals(saleItems, $('salePay').value, null, fee)
  $('saleSubtotal').textContent = format(subtotal)
  $('saleDiscountRow').hidden = !saving
  $('saleDiscount').textContent = '− ' + format(saving)
  $('saleModeLabel').textContent = pickup ? 'Retrait' : 'Livraison'
  $('saleFee').textContent = fee == null ? '—' : format(fee)
  $('saleTotal').textContent = fee == null ? '—' : format(total)
  $('saleError').textContent = fee == null ? 'Livraison indisponible pour ces articles.' : ''
  $('saleSave').disabled = !saleItems.length || fee == null
  return Math.round(total * 100)
}
$('saleForm').onsubmit = (e) => {
  e.preventDefault()
  const value = (s) => $('sale' + s).value.trim()
  const contact = {
    firstName: value('First'),
    lastName: value('Last'),
    contactEmail: value('Email'),
    phone: value('Phone'),
    street: value('Street'),
    postal: value('Postal'),
    town: value('Town'),
  }
  api('sale', {
    key: saleKey,
    contact,
    method: value('Pay'),
    paid: value('Paid') === 'paid',
    pickup: $('saleAddress').disabled,
    expected: renderSale(),
    lines: saleItems.map(({ product, variant, quantity }) => ({
      product,
      variant,
      quantity,
      accessory: false,
    })),
  })
}
