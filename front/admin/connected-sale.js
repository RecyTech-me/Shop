const salePromo = promoControl(
  'sale',
  () => saleItems,
  renderSale,
  (l) => [...catalog.keys()].find((p) => p[6] === l.product),
)
let immediateSale = false
$('manualToggle').onclick = () => {
  $('manualBox').hidden = !$('manualBox').hidden
  $('manualToggle').setAttribute('aria-expanded', String(!$('manualBox').hidden))
  $('manualAmount').value = ''
  renderSale()
}
$('manualAmount').oninput = renderSale

function manualDiscount() {
  return Math.round(($('manualAmount').valueAsNumber || 0) * 100)
}
let saleItems = [],
  saleKey

function openSale() {
  saleItems = []
  saleKey = crypto.randomUUID()
  $('saleForm').reset()
  $('salePaid').value = 'due'
  $('saleHits').hidden = true
  $('saleContact').open = true
  salePromo.reset()
  $('manualBox').hidden = true
  $('manualToggle').setAttribute('aria-expanded', 'false')
  setSaleMode(true)
}

function saleScan(code) {
  stopScanner()
  $('saleSearch').value = code
  saleHitsList()
  const hits = $('saleHits').querySelectorAll('button')
  if (hits.length === 1 && hits[0].dataset.serial) hits[0].click()
  else $('saleStatus').textContent = 'Vérifiez le numéro de série et la configuration.'
}
$('saleSearch').onkeydown = (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    saleScan(e.target.value)
  }
}
$('saleContact').querySelector('summary').textContent = 'Coordonnées'
for (const id of ['saleFirst', 'saleLast', 'saleEmail']) $(id).required = true
$('saleSearch').placeholder = 'Produit, config ou n° série'
$('saleSearch').setAttribute('aria-label', 'Rechercher un produit')
for (const b of $('saleModes').children) {
  b.onclick = () => setSaleMode(b.dataset.mode !== 'ship', b.dataset.mode === 'now')
}

function setSaleMode(pickup, now = false) {
  immediateSale = now
  for (const id of ['saleFirst', 'saleLast', 'saleEmail']) $(id).required = !now
  $('saleContact').querySelector('summary').textContent = now
    ? 'Coordonnées (facultatif)'
    : 'Coordonnées'
  $('salePaid').disabled = now
  if (now) $('salePaid').value = 'paid'
  else $('salePaid').value = 'due'
  for (const b of $('saleModes').children)
    b.setAttribute('aria-pressed', String(b.dataset.mode === (now ? 'now' : pickup ? 'later' : 'ship')))
  $('saleAddress').hidden = $('saleAddress').disabled = pickup
  $('salePay').replaceChildren()
  for (const method of pickup
    ? ['cash', 'transfer', 'card', 'bitcoin']
    : ['transfer', 'card', 'bitcoin'])
    if (data.rules[method])
      $('salePay').add(
        new Option(
          checkoutMethods[method] +
            (['card', 'bitcoin'].includes(method) ? ' · déjà encaissé hors boutique' : ''),
          method,
        ),
      )
  $('salePay').onchange()
}

function saleHitsList() {
  const box = $('saleHits'),
    term = normalizeSearch($('saleSearch').value)
  box.replaceChildren()
  $('saleStatus').textContent = ''
  box.hidden = false
  for (const { item } of catalog.values())
    if (item.published)
      for (const v of item.variants) {
        if (v.archived) continue
        const group = data.stock.find((g) => g.id === v.id)
        const limit = item.pack ? item.packStock : group?.available
        const serial =
          term &&
          !group?.pool &&
          group?.units.find((u) => !u.blocked && !u.ref && normalizeSearch(u.identifier) === term)
            ?.identifier
        const name = item.name + ' · ' + v.label
        if (!limit || (!serial && !normalizeSearch(name).includes(term))) continue
        const availableAddons =
          item.addons ??
          (!item.pack &&
          !item.variants.some((x) => /c[aâ]ble vid[eé]o/i.test(x.label)) &&
          [3, 5].includes(item.category)
            ? [{ label: 'Câble vidéo', cents: 500 }]
            : [])
        const hit = button(
          '',
          () => {
            const sameVariant = saleItems.filter((l) => l.id === v.id)
            const used = sameVariant.reduce((sum, l) => sum + l.quantity, 0)
            if (serial && sameVariant.some((l) => l.serials.includes(serial))) {
              $('saleStatus').textContent = 'Exemplaire déjà ajouté.'
            } else {
              const plain = sameVariant.find((l) => !l.addons.length)
              if (plain && used < limit) {
                plain.quantity++
                if (serial) plain.serials.push(serial)
                formDirty = true
              } else if (used < limit) {
                saleItems.push({
                  id: v.id,
                  name,
                  unit: v.cents / 100,
                  weights: item.pack
                    ? item.parts.flatMap((c) =>
                        Array(c.qty).fill(
                          data.products.flatMap((p) => p.variants).find((x) => x.id === c.part)
                            ?.grams,
                        ),
                      )
                    : [v.grams],
                  product: item.slug,
                  variant: v.code,
                  quantity: 1,
                  limit,
                  serials: serial ? [serial] : [],
                  availableAddons,
                  addons: [],
                  accessory: false,
                })
                formDirty = true
              } else if (serial) {
                const target = sameVariant.find((l) => l.serials.length < l.quantity)
                if (target) {
                  target.serials.push(serial)
                  formDirty = true
                }
              }
            }
            if (serial) $('saleSearch').value = ''
            box.hidden = true
            renderSale()
          },
          'sale-hit',
        )
        const info = el('span', item.name)
        const detail = [v.label === 'Configuration standard' ? '' : v.label, serial]
          .filter(Boolean)
          .join(' · ')
        if (detail) info.append(el('small', detail))
        hit.append(info, el('b', money(v.cents)))
        if (serial) hit.dataset.serial = serial
        box.append(hit)
      }
  if (!box.children.length) box.textContent = 'Aucun article disponible.'
}
$('saleBrowse').onclick = saleHitsList
$('saleSearch').oninput = saleHitsList
$('salePay').onchange = () => {
  $('salePaid').disabled = immediateSale || ['card', 'bitcoin'].includes($('salePay').value)
  $('salePaid').value = $('salePaid').disabled ? 'paid' : 'due'
  renderSale()
}
$('salePaid').onchange = renderSale
$('saleCancel').onclick = () => (location.hash = 'commandes')

function renderSale() {
  const rows = $('saleRows')
  rows.replaceChildren()
  for (const l of saleItems) {
    const used = saleItems.filter((x) => x.id === l.id).reduce((sum, x) => sum + x.quantity, 0)
    const itemBox = el('div', '', 'sale-row-item')
    const row = el('div', '', 'co-heading')
    const add = button('+', () => {
      l.quantity++
      formDirty = true
      renderSale()
    })
    add.disabled = used >= l.limit
    row.append(
      el('span', [l.name, ...l.serials].join(' · ')),
      button('−', () => {
        if (l.serials.length === l.quantity) l.serials.pop()
        if (!--l.quantity) saleItems.splice(saleItems.indexOf(l), 1)
        formDirty = true
        renderSale()
      }),
      el('b', l.quantity),
      add,
      el('b', format(lineTotal(l))),
    )
    itemBox.append(row)
    if (l.availableAddons?.length) {
      const box = el('div', '', 'sale-addons')
      for (const opt of l.availableAddons) {
        const lbl = el('label', '', 'co-check')
        const cb = Object.assign(el('input'), {
          type: 'checkbox',
          checked: l.addons.some((a) => a.label === opt.label),
        })
        cb.onchange = () => {
          if (cb.checked) {
            if (!l.addons.some((a) => a.label === opt.label)) l.addons.push(opt)
          } else {
            l.addons = l.addons.filter((a) => a.label !== opt.label)
          }
          l.accessory = l.addons.some((a) => /c[aâ]ble/i.test(a.label))
          formDirty = true
          renderSale()
        }
        lbl.append(cb, el('span', opt.label), el('strong', '+ ' + money(opt.cents)))
        box.append(lbl)
      }
      if (l.quantity > 1) {
        box.append(
          button(
            'Séparer',
            () => {
              const moved = l.serials.length >= l.quantity ? [l.serials.pop()] : []
              l.quantity--
              saleItems.splice(saleItems.indexOf(l) + 1, 0, {
                ...l,
                quantity: 1,
                serials: moved,
                addons: [...l.addons],
              })
              formDirty = true
              renderSale()
            },
            'pref-link',
          ),
        )
      }
      itemBox.append(box)
    }
    rows.append(itemBox)
  }
  const pickup = $('saleAddress').disabled
  const fee = pickup ? 0 : quoteDelivery(saleItems)?.fee
  salePromo.validate()
  const manual = manualDiscount()
  $('manualToggle').disabled = !!salePromo.current
  $('manualAmount').disabled = !!salePromo.current
  $('saleToggle').disabled = !!manual
  $('saleApply').disabled = !!manual
  $('manualRow').hidden = !manual
  $('manualSum').textContent = '− ' + money(manual)
  const { subtotal, saving, total } = discountTotals(
    saleItems,
    $('salePay').value,
    salePromo.current,
    fee,
    undefined,
    manual,
  )
  $('manualAmount').max = subtotal
  $('saleSubtotal').textContent = format(subtotal)
  $('saleHint').textContent = immediateSale
    ? 'Les articles seront marqués comme remis et sortiront du stock.'
    : $('salePaid').value === 'due' && $('salePay').value === 'transfer'
      ? 'Réservation pour ' + data.rules.transferDays + ' jour(s).'
      : $('salePaid').value === 'due' && $('salePay').value === 'cash'
        ? 'Réservation pour ' + data.rules.cashDays + ' jour(s).'
        : 'Réservation jusqu’à la remise ou à l’expédition.'
  $('saleDiscountRow').firstChild.textContent =
    'Remise de ' + (data.rules[$('salePay').value + 'Rate'] || 0) + ' % '
  $('saleDiscountRow').hidden = !saving
  $('saleDiscount').textContent = '− ' + format(saving)
  $('saleModeLabel').textContent = pickup ? 'Retrait' : 'Livraison'
  $('saleFee').textContent = fee == null ? '—' : format(fee)
  $('saleTotal').textContent = fee == null ? '—' : format(total)
  $('saleError').textContent = fee == null ? 'Livraison indisponible pour ces articles.' : ''
  $('saleSave').disabled = !$('salePay').value || !saleItems.length || fee == null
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
  const externalReceipt = ['card', 'bitcoin'].includes(value('Pay'))
  if (
    externalReceipt &&
    !confirm(
      'Confirmer que ' +
        $('saleTotal').textContent +
        ' ont déjà été reçus hors de la boutique ? Aucun débit ne sera effectué.',
    )
  )
    return
  api('sale', {
    externalReceipt,
    key: saleKey,
    memo: value('Memo'),
    code: salePromo.current?.code,
    manualCents: manualDiscount(),
    immediate: immediateSale,
    contact,
    method: value('Pay'),
    paid: value('Paid') === 'paid',
    pickup: $('saleAddress').disabled,
    expected: renderSale(),
    lines: Object.values(
      saleItems.reduce((acc, { id, product, variant, quantity, serials, addons = [] }) => {
        const labels = addons.map((a) => a.label)
        const key = id + '|' + [...labels].map((s) => s.toLowerCase()).sort().join('|')
        if (!acc[key])
          acc[key] = {
            serials: [...serials],
            product,
            variant,
            quantity,
            accessory: labels.some((s) => /c[aâ]ble/i.test(s)),
            addons: labels,
          }
        else {
          acc[key].quantity += quantity
          acc[key].serials.push(...serials)
        }
        return acc
      }, {}),
    ),
  })
}
