// A draft holds references only. Reserve the complete set once the operator confirms.
let saleMode = 'now',
  saleItems = [],
  saleActive = false
const saleModes = { now: 'Sur place', later: 'Retrait sur rendez-vous', ship: 'Livraison' }
const saleKeys = ['First', 'Last', 'Email', 'Street', 'Postal', 'Town']
function saleOptions() {
  const options = []
  for (const [p, m] of catalog) {
    if (m.state !== 'live') continue
    if (m.parts) options.push({ p, parts: m.parts, price: m.price })
    else
      for (const group of variantsOf(p))
        options.push({ p, group, parts: [{ group, qty: 1 }], price: group.v.price })
  }
  return options
}
function salePlan(items) {
  const assigned = [],
    used = new Set()
  for (const item of items) {
    const parts = catalog.get(item.p)?.parts
    if (
      !item.group &&
      (!parts ||
        parts.length !== item.parts.length ||
        parts.some((part, i) => part.group !== item.parts[i].group || part.qty !== item.parts[i].qty))
    )
      return null
  }
  // Pinned serials always take precedence over automatic allocations, including packs.
  for (const item of items)
    if (item.unit) {
      if (
        used.has(item.unit) ||
        !item.group.units.includes(item.unit) ||
        unitState(item.unit) !== 'free'
      )
        return null
      used.add(item.unit)
    }
  for (const [index, item] of items.entries()) {
    if (
      !Number.isInteger(item.qty) ||
      item.qty < 1 ||
      item.qty > 999 ||
      catalog.get(item.p)?.state !== 'live'
    )
      return null
    for (const { group, qty } of item.parts) {
      if (
        !inventory.includes(group) ||
        group.archived ||
        !catalog.has(group.p) ||
        catalog.get(group.p).state === 'archived'
      )
        return null
      let remaining = qty * item.qty
      if (item.unit) {
        assigned.push({ group, unit: item.unit, index, serial: item.unit.serial })
        remaining--
      }
      for (const unit of group.units) {
        if (!remaining) break
        if (used.has(unit) || unitState(unit) !== 'free') continue
        used.add(unit)
        assigned.push({ group, unit, index, serial: unit.serial })
        remaining--
      }
      if (remaining) return null
    }
  }
  return assigned
}
function salePicture(p) {
  const frame = makeText('div', '', 'basket-image')
  frame.innerHTML = productPicture(p)
  frame.setAttribute('aria-hidden', 'true')
  return frame
}
function saleButton(text, fn) {
  const button = makeText('button', text)
  button.type = 'button'
  button.onclick = fn
  return button
}
function saleName(item) {
  const label = makeText('span', '')
  label.append(
    makeText('b', item.p[0]),
    makeText(
      'small',
      item.group?.v.name === 'Configuration standard' ? item.p[1] : item.group?.v.name || 'Pack',
    ),
  )
  return label
}
function saleAdd(option, unit = null) {
  const item = { ...option, unit, qty: 1, cable: false }
  if (unit && saleItems.some((x) => x.unit === unit))
    return saleProblem('Cet exemplaire est déjà dans la commande.')
  if (!salePlan([...saleItems, item]))
    return saleProblem('Stock insuffisant ou exemplaire indisponible.')
  saleItems.push(item)
  $('saleSearch').value = ''
  $('saleStatus').textContent = ''
  $('saleHits').hidden = true
  renderSaleRows()
  if (innerWidth > 720) $('saleSearch').focus({ preventScroll: true })
}
function saleProblem(text) {
  $('saleStatus').textContent = text
}
function saleFind(enter = false) {
  const term = normalizeSearch($('saleSearch').value),
    box = $('saleHits')
  box.replaceChildren()
  box.hidden = false
  saleProblem('')
  const results = []
  for (const option of saleOptions()) {
    const { group, p } = option
    const unit =
      term &&
      group &&
      !group.bulk &&
      group.units.find((u) => [u.serial, u.id].some((s) => s && normalizeSearch(s) === term))
    if (unit) {
      results.splice(0, results.length, { option, unit })
      break
    }
    if (normalizeSearch([p[0], p[1], group?.v.name].join(' ')).includes(term)) results.push({ option })
  }
  if (enter && term && results.length === 1) return saleAdd(results[0].option, results[0].unit)
  for (const { option, unit } of results) {
    const button = saleButton('', () => saleAdd(option, unit))
    button.className = 'sale-hit'
    button.disabled = !salePlan([...saleItems, { ...option, unit, qty: 1 }])
    const label = saleName(option)
    if (unit) label.append(makeText('small', unit.serial || unit.id))
    button.append(
      salePicture(option.p),
      label,
      makeText('b', button.disabled ? 'Indisponible' : format(option.price) + ' ＋'),
    )
    box.append(button)
  }
  if (!results.length) box.append(makeText('p', 'Aucun article trouvé.'))
  refreshPhotos(box, true)
}
$('saleSearch').oninput = () => {
  if ($('saleSearch').value) saleFind()
  else {
    $('saleHits').hidden = true
    saleProblem('')
  }
}
$('saleSearch').onkeydown = (e) => {
  if (e.key === 'Enter') {
    e.preventDefault()
    saleFind(true)
  }
  if (e.key === 'Escape') $('saleHits').hidden = true
}
$('saleBrowse').onclick = () => {
  if (!$('saleHits').hidden) {
    $('saleHits').hidden = true
    return
  }
  $('saleSearch').value = ''
  saleFind()
}
let cameraStream = null,
  scanSession = 0
function stopScanner() {
  scanSession++
  cameraStream?.getTracks().forEach((t) => t.stop())
  cameraStream = null
  $('saleVideo').srcObject = null
  $('saleVideo').hidden = true
  $('saleCamera').querySelector('span').textContent = 'Scanner'
  $('saleCamera').setAttribute('aria-pressed', 'false')
}
async function startScanner() {
  const status = $('saleStatus'),
    button = $('saleCamera')
  if (cameraStream) {
    stopScanner()
    return
  }
  if (!window.BarcodeDetector || !navigator.mediaDevices?.getUserMedia) {
    status.textContent =
      'Lecture par caméra indisponible sur ce navigateur. Utilisez le champ de saisie ou un lecteur USB.'
    return
  }
  const token = ++scanSession
  try {
    const detector = new BarcodeDetector()
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' } },
      audio: false,
    })
    if (token !== scanSession) {
      stream.getTracks().forEach((t) => t.stop())
      return
    }
    cameraStream = stream
    const video = $('saleVideo')
    video.hidden = false
    video.srcObject = stream
    button.querySelector('span').textContent = 'Arrêter'
    button.setAttribute('aria-pressed', 'true')
    await video.play()
    while (token === scanSession) {
      const [result] = await detector.detect(video)
      if (token !== scanSession) break
      if (result?.rawValue) {
        saleScan(result.rawValue)
        return
      }
      await new Promise((r) => setTimeout(r, 350))
    }
  } catch {
    if (token === scanSession) {
      stopScanner()
      status.textContent = 'Caméra inaccessible. Vous pouvez saisir les codes manuellement.'
    }
  }
}
window.addEventListener('pagehide', stopScanner)
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopScanner()
})
$('saleCamera').onclick = startScanner
function saleScan(code) {
  $('saleSearch').value = code
  const match = saleOptions().find(
    (o) =>
      o.group &&
      !o.group.bulk &&
      o.group.units.some((u) =>
        [u.id, u.serial].some((s) => s && normalizeSearch(s) === normalizeSearch(code)),
      ),
  )
  saleFind(!!match)
  if (!$('saleStatus').textContent && !$('saleHits').hidden)
    saleProblem('Code inconnu. Vérifiez le numéro de série.')
  stopScanner()
}
function saleField(parent, text, input, cls = '') {
  const label = makeText('label', text, cls)
  label.append(input)
  parent.append(label)
}
function saleNumber(value, min, step, max, handler) {
  const input = document.createElement('input')
  input.type = 'number'
  input.min = min
  input.max = max
  input.step = step
  input.required = true
  input.inputMode = step === 1 ? 'numeric' : 'decimal'
  input.value = value
  input.oninput = () => {
    handler(input.valueAsNumber)
    saleTotals()
  }
  return input
}
function renderSaleRows() {
  const rows = $('saleRows')
  rows.replaceChildren()
  if (!saleItems.length)
    rows.append(makeText('p', 'Recherchez un produit ou scannez un appareil pour commencer.'))
  for (const item of saleItems) {
    const row = makeText('div', '', 'sale-line'),
      top = makeText('div', '', 'sale-line-top')
    const remove = saleButton('Retirer', () => {
      saleItems.splice(saleItems.indexOf(item), 1)
      renderSaleRows()
    })
    remove.setAttribute('aria-label', 'Retirer ' + item.p[0])
    top.append(salePicture(item.p), saleName(item), remove)
    const fields = makeText('div', '', 'sale-fields')
    if (item.group && !item.group.bulk) {
      const select = document.createElement('select')
      select.setAttribute('aria-label', 'Exemplaire de ' + item.p[0])
      select.add(new Option('Attribution automatique', ''))
      for (const u of item.group.units) {
        if (unitState(u) !== 'free' || saleItems.some((x) => x !== item && x.unit === u)) continue
        select.add(new Option(u.serial ? u.serial + ' · ' + u.id : u.id, u.id))
      }
      select.value = item.unit?.id || ''
      select.onchange = () => {
        item.unit = item.group.units.find((u) => u.id === select.value) || null
        renderSaleRows()
      }
      saleField(fields, 'Exemplaire', select)
    } else
      saleField(
        fields,
        'Quantité',
        saleNumber(item.qty, 1, 1, 999, (n) => (item.qty = n)),
        'sale-qty',
      )
    saleField(
      fields,
      'Prix unitaire (CHF)',
      saleNumber(
        Number.isFinite(item.price) ? item.price.toFixed(2) : '',
        0,
        0.01,
        999999,
        (n) => (item.price = n),
      ),
      'sale-price',
    )
    row.append(top, fields)
    if ([3, 5].includes(item.p[2])) {
      const check = document.createElement('input')
      check.type = 'checkbox'
      check.checked = item.cable
      check.onchange = () => {
        item.cable = check.checked
        saleTotals()
      }
      const label = makeText('label', '', 'co-check')
      label.append(check, 'Câble vidéo (+ 5.00 CHF)')
      row.append(label)
    }
    rows.append(row)
  }
  refreshPhotos(rows, true)
  saleTotals()
}
const saleCode = promoControl(
  'sale',
  () => saleDraft().lines,
  saleTotals,
  (x) => [...catalog.keys()].find((p) => p[6] === x.product),
)
$('manualToggle').onclick = () => {
  const open = $('manualBox').hidden
  $('manualBox').hidden = !open
  $('manualToggle').setAttribute('aria-expanded', String(open))
  $('manualToggle').textContent = open ? 'Retirer la remise manuelle' : 'Appliquer une remise manuelle'
  if (open) $('manualAmount').focus()
  else {
    $('manualAmount').value = ''
    saleTotals()
  }
}
$('manualAmount').oninput = saleTotals
function saleDraft() {
  const pickup = saleMode !== 'ship',
    method = $('salePay').value
  const lines = saleItems.map((x) => ({
    product: x.p[6],
    variant: x.group?.v.id || 'pack',
    name: x.p[0],
    configuration: x.group?.v.name || '',
    quantity: x.qty,
    unit: x.price,
    accessory: x.cable,
    weights: x.parts.flatMap((part) => Array(part.qty).fill(catalog.get(part.group.p)?.grams)),
  }))
  const quote = pickup ? { fee: 0 } : quoteDelivery(lines)
  return {
    manualCents: Math.round(Number($('manualAmount').value) * 100),
    rate: paymentRate(method),
    promo: saleCode.current,
    pickup,
    method,
    lines,
    parcels: quote?.parcels?.map((grams) => ({ grams })),
    fee: quote?.fee,
    payment: $('salePaid').value,
    immediate: saleMode === 'now',
  }
}
function saleTotals() {
  const valid = saleItems.every(
    (x) =>
      Number.isFinite(x.price) && x.price >= 0 && Number.isInteger(x.qty) && x.qty > 0 && x.qty <= 999,
  )
  if (!saleItems.length) saleCode.reset()
  else if (valid) saleCode.validate()
  const draft = valid ? saleDraft() : null
  const sums = draft && orderAmounts(draft.method, draft)
  $('manualRow').hidden = !draft?.manualCents
  $('manualSum').textContent = draft?.manualCents ? '−' + format(draft.manualCents / 100) : ''
  $('saleSubtotal').textContent = valid ? format(sums.subtotal) : '—'
  if (draft) $('saleDiscountRow').firstChild.textContent = savingLabel(draft) + ' '
  $('saleDiscountRow').hidden = !sums?.saving
  $('saleDiscount').textContent = sums?.saving ? '−' + format(sums.saving) : ''
  $('saleModeLabel').textContent = saleModes[saleMode]
  $('saleFee').textContent =
    saleMode !== 'ship' ? 'Gratuit' : draft?.fee !== undefined ? format(draft.fee) : '—'
  const error = !valid
    ? 'Vérifiez les prix et les quantités.'
    : !salePlan(saleItems)
      ? 'Stock insuffisant. Vérifiez les quantités et les exemplaires.'
      : draft.manualCents > Math.round(sums.subtotal * 100) - (draft.promo?.cents || 0)
        ? 'La remise dépasse le solde des articles.'
        : draft.fee === undefined
          ? 'Livraison impossible. Vérifiez le poids des articles.'
          : ''
  $('saleError').textContent = error
  $('saleTotal').textContent = error ? '—' : format(sums.total)
  $('saleSave').disabled = !saleItems.length || !!error
  $('saleHint').textContent =
    saleMode === 'now'
      ? 'Les articles seront marqués comme remis et sortiront du stock.'
      : draft?.payment === 'due' && draft.method === 'transfer'
        ? 'Les articles seront réservés pendant ' +
          shopPreferences.transferDays +
          (shopPreferences.transferDays === 1 ? ' jour.' : ' jours.')
        : 'Les articles seront réservés jusqu’à la remise ou à l’expédition.'
  if (!$('saleHits').hidden) saleFind()
}
function salePayment() {
  const due = $('salePay').value === 'transfer' || $('salePay').value === 'cash'
  $('salePaid').disabled = saleMode === 'now' || !due
  $('salePaid').value = $('salePaid').disabled ? 'paid' : 'due'
  $('salePaid').options[1].textContent = $('salePay').value === 'cash' ? 'Au retrait' : 'En attente'
  saleTotals()
}
function refreshSaleMethods(mode) {
  const pay = $('salePay'),
    before = pay.value
  const paid = $('salePaid').value
  fillSaleMethods(mode)
  if ([...pay.options].some((o) => o.value === before)) {
    pay.value = before
    salePayment()
    $('salePaid').value = paid
  } else salePayment()
}
function setSaleMode(mode) {
  saleMode = mode
  for (const b of $('saleModes').children)
    b.setAttribute('aria-pressed', String(b.dataset.mode === mode))
  $('saleContact').open = mode !== 'now'
  $('saleContact').querySelector('small').hidden = mode !== 'now'
  for (const k of saleKeys.slice(0, 3)) $('sale' + k).required = mode !== 'now'
  $('saleAddress').hidden = $('saleAddress').disabled = mode !== 'ship'
  fillSaleMethods(mode)
  $('saleSave').textContent = mode === 'now' ? 'Enregistrer la vente' : 'Créer la commande'
  salePayment()
}
function fillSaleMethods(mode) {
  const pay = $('salePay')
  pay.replaceChildren()
  for (const key of ['cash', 'transfer', 'card', 'bitcoin']) {
    if (!shopPreferences[key] || (key === 'cash' && mode === 'ship')) continue
    pay.add(new Option(key === 'cash' ? 'Espèces' : checkoutMethods[key], key))
  }
}
for (const button of $('saleModes').children)
  button.onclick = () => {
    if (button.dataset.mode !== saleMode) setSaleMode(button.dataset.mode)
  }
$('salePay').onchange = salePayment
$('salePaid').onchange = saleTotals
$('saleForm').addEventListener(
  'invalid',
  (e) => {
    if ($('saleContact').contains(e.target)) $('saleContact').open = true
  },
  true,
)
function openSale() {
  if (saleActive && !salePlan(saleItems))
    saleProblem('Le stock a changé. Vérifiez les articles avant de continuer.')
  if (!saleActive) {
    if (!$('manualBox').hidden) $('manualToggle').click()
    saleCode.reset()
    $('saleForm').reset()
    saleItems = []
    saleActive = true
    $('saleHits').hidden = true
    saleProblem('')
    setSaleMode('now')
  } else refreshSaleMethods(saleMode)
  renderSaleRows()
  transitionTo($('sale'))
  window.scrollTo(0, 0)
  $(innerWidth > 720 ? 'saleSearch' : 'saleTitle').focus({ preventScroll: true })
}
$('saleCancel').onclick = () => {
  const exit = () => {
    saleActive = false
    location.hash = 'commandes'
  }
  if (
    saleItems.length ||
    $('salePhone').value ||
    $('saleMemo').value ||
    saleKeys.some((k) => $('sale' + k).value)
  )
    actionDialog(
      'Abandonner la commande ?',
      'Les informations saisies seront effacées. Le stock restera inchangé.',
      'Abandonner',
      exit,
    )
  else exit()
}
function commitSale() {
  if (
    !saleActive ||
    location.hash !== '#nouvelle' ||
    !saleItems.length ||
    !$('saleForm').checkValidity()
  )
    return 'Vérifiez la commande.'
  const assigned = salePlan(saleItems),
    draft = saleDraft()
  if (!saleCode.validate()) return 'Le code a expiré. Vérifiez le montant de la commande.'
  if (
    draft.manualCents >
    Math.round(orderAmounts(draft.method, draft).subtotal * 100) - (draft.promo?.cents || 0)
  )
    return 'Vérifiez le montant de la remise.'
  if (!assigned || draft.fee === undefined)
    return 'Le stock ou la livraison a changé. Vérifiez les articles.'
  const [first, last, contactEmail, street, postal, town] = saleKeys.map((k) =>
    $('sale' + k).value.trim(),
  )
  const o = {
    ...draft,
    dispatchPhone: $('salePhone').value.trim(),
    staffNote: $('saleMemo').value.trim(),
    issuer: { ...issuerDetails() },
    assigned,
    requests: [],
    manual: true,
    ref: 'RT-' + (1010 + records.filter((x) => x.manual).length),
    firstName: first || last || 'Client sans coordonnées',
    lastName: first ? last : '',
    contactEmail,
    street: draft.pickup ? '' : street,
    postal: draft.pickup ? '' : postal,
    town: draft.pickup ? '' : town,
    stage: draft.immediate ? 3 : 0,
    dates: Array(draft.immediate ? 4 : 1).fill(todayCH()),
    time: new Intl.DateTimeFormat('fr-CH', {
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Zurich',
    }).format(new Date()),
  }
  if (o.payment === 'due' && o.method === 'transfer') o.expires = reservationExpiry(o.method)
  for (const { unit, group } of assigned) {
    unit.ref = o
    noteMovement(group, unit, o.immediate ? 'Sortie' : 'Réservation', saleModes[saleMode])
  }
  usePromo(o.promo)
  records.unshift(o)
  saleActive = false
  selection = 'all'
  pageNumber = 1
  listY = 0
  lastOrder = ''
  sortField = 'date'
  direction = -1
  $('findOrder').value = ''
  location.hash = 'dossier/' + o.ref
}
$('saleForm').onsubmit = (e) => {
  e.preventDefault()
  stopScanner()
  saleTotals()
  if ($('saleSave').disabled) return
  const d = saleDraft(),
    total = format(orderAmounts(d.method, d).total)
  const message =
    (d.payment === 'paid' ? 'Confirmez avoir reçu ' + total : 'Montant à encaisser · ' + total) +
    ' (' +
    $('salePay').selectedOptions[0].textContent +
    '). ' +
    (d.immediate ? 'Les articles ont-ils été remis au client ?' : $('saleHint').textContent)
  actionDialog(
    d.immediate ? 'Confirmer la vente ?' : 'Créer la commande ?',
    message,
    'Confirmer',
    commitSale,
  )
}
function manualOrderLines(o) {
  const list = $('orderLines')
  list.replaceChildren()
  for (const line of o.lines) {
    const row = makeText('div', '', 'co-item')
    const p = [...catalog.keys()].find((p) => p[6] === line.product)
    const info = makeText('div', '')
    info.append(
      makeText('b', line.name),
      makeText(
        'small',
        [
          'Qté ' + line.quantity,
          line.configuration === 'Configuration standard' ? '' : line.configuration,
          line.accessory ? 'Câble vidéo' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    )
    row.append(
      p ? salePicture(p) : makeText('div', ''),
      info,
      makeText('strong', format(lineTotal(line))),
    )
    list.append(row)
  }
  if (o.immediate) {
    if (o.method === 'cash') $('orderMethod').textContent = 'Espèces'
    $('orderDelivery').textContent = 'Remise sur place'
    $('orderSteps').hidden = true
    $('orderState').textContent = 'Vente sur place'
    $('orderAddress').textContent = 'Remis au client'
    $('orderNote').textContent = 'Articles remis et paiement enregistré.'
  }
}
