const adminProducts = products.map((p) => p.slice())
const inventory = adminProducts
  .filter((p) => p[6] !== 'noel')
  .flatMap((p) =>
    getVariants(p).map((v) => ({
      key: p[6] + '-' + v.id,
      p,
      v: { ...v },
      bulk: p[2] === 4,
      units: [],
      name: p[0] + (v.id === 'base' ? '' : ' · ' + v.name),
    })),
  )
let unitSeq = 1000,
  currentStock,
  stockFilter = 'all',
  stockY = 0
function addUnit(group, serial = '', ref = null) {
  const id = 'REC-' + ++unitSeq
  const unit = { id, serial, ref, hold: false }
  group.units.push(unit)
  return unit
}
function demoUnit(group, ref) {
  const serial = group.bulk || unitSeq % 4 === 0 ? '' : 'DEMO' + (unitSeq + 1)
  return addUnit(group, serial, ref)
}
function allocate(o) {
  if (o.cancelled || o.assigned) return
  const needed = []
  for (const line of o.lines) {
    const parts = line.product === 'noel' ? bundleParts : [[line.product, line.variant]]
    for (let i = 0; i < line.quantity; i++)
      for (const [product, variant] of parts) {
        const group = inventory.find((g) => g.key === product + '-' + variant)
        if (group?.archived) return false
        const unit = group?.units.find(
          (u) => !u.ref && !u.hold && !u.exit && !needed.some((n) => n.unit === u),
        )
        if (!unit) return false
        needed.push({ group, unit, index: o.lines.indexOf(line), serial: unit.serial })
      }
  }
  for (const { unit } of needed) unit.ref = o
  o.assigned = needed
  return true
}
// The catalogue fixtures describe free inventory. Seed outstanding and historical units separately.
for (const g of inventory) for (let i = 0; i < g.v.stock; i++) demoUnit(g)
for (const o of records) {
  if (o.cancelled) continue
  for (const line of o.lines) {
    const parts = line.product === 'noel' ? bundleParts : [[line.product, line.variant]]
    for (let i = 0; i < line.quantity; i++)
      for (const [p, v] of parts) demoUnit(inventory.find((g) => g.key === p + '-' + v))
  }
  if (!allocate(o)) throw Error(o.ref)
  for (const r of o.requests) r.assignment = o.assigned.find((a) => a.index === r.index)
}
demoUnit(inventory.find((g) => g.key === 'optiplex7060-8')).hold = true
function unitState(u) {
  if (u.inService) return 'hold'
  if (u.exit) return 'gone'
  if (u.ref && !u.ref.cancelled)
    return u.ref.stage === 3 || (!u.ref.pickup && u.ref.stage === 2) ? 'gone' : 'reserved'
  return u.hold ? 'hold' : 'free'
}
const stockLabels = { free: 'Disponibles', reserved: 'Réservés', hold: 'Indisponibles' }
const statusText = { free: 'Disponible', reserved: 'Réservé', hold: 'Indisponible', gone: 'Sorti' }
const countsFor = (g) =>
  g.units.reduce(
    (n, u) => {
      n[unitState(u)]++
      return n
    },
    { free: 0, reserved: 0, hold: 0, gone: 0 },
  )
const filters = { all: 'Tout', ...stockLabels, empty: 'En rupture' }
function makeText(tag, text, cls) {
  const el = document.createElement(tag)
  el.textContent = text
  if (cls) el.className = cls
  return el
}
function unitMatches(u, term) {
  return [u.serial, u.id, u.ref?.ref].some((value) => value && normalizeSearch(value).includes(term))
}
const groupsFor = (p) => inventory.filter((g) => g.p === p)
const stockProducts = () => [...new Set(inventory.map((g) => g.p))]
function matchingGroup(groups, term) {
  if (!term) return
  return (
    groups.find((g) => g.units.some((u) => unitMatches(u, term))) ||
    groups.find((g) => normalizeSearch(g.name + ' ' + g.p[1]).includes(term))
  )
}
function drawStock() {
  const term = normalizeSearch($('stockQuery').value)
  const data = stockProducts()
    .filter((p) => !$('stockCategory').value || p[2] === Number($('stockCategory').value))
    .map((p) => {
      const groups = groupsFor(p)
      const n = countsFor({ units: groups.flatMap((g) => g.units) })
      return { p, groups, n }
    })
    .filter(({ groups }) => !term || matchingGroup(groups, term))
  const subset = (k) => data.filter(({ n }) => k === 'all' || (k === 'empty' ? n.free === 0 : n[k] > 0))
  for (const button of $('stockFilters').children) {
    const k = button.dataset.stock
    button.setAttribute('aria-pressed', String(k === stockFilter))
    button.lastChild.textContent = subset(k).length
  }
  drawWarehouseStats(subset(stockFilter))
  const list = $('stockList')
  list.replaceChildren()
  for (const { p, groups, n } of subset(stockFilter)) {
    const link = document.createElement('a')
    link.href = '#stock/' + p[6]
    link.className = 'stock-row'
    const product = document.createElement('div')
    product.className = 'stock-product'
    const image = productPicture(p)
    product.innerHTML = '<div class="basket-image" aria-hidden="true">' + image + '</div>'
    const caption = makeText('span', '')
    caption.append(
      makeText('b', p[0]),
      makeText('small', p[1] + (groups.length > 1 ? ' · ' + groups.length + ' configurations' : '')),
    )
    product.append(caption)
    link.append(product)
    for (const [k, label] of Object.entries(stockLabels)) {
      const amount = makeText('span', n[k], 'stock-number ' + k + (n[k] ? '' : ' stock-zero'))
      amount.setAttribute('aria-label', label + ' ' + n[k])
      amount.append(makeText('small', label))
      link.append(amount)
    }
    link.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
    list.append(link)
  }
  $('emptyStock').hidden = !!list.children.length
  refreshPhotos(list, true)
}
for (const [k, label] of Object.entries(filters)) {
  const button = makeText('button', label)
  button.dataset.stock = k
  button.append(makeText('span', ''))
  button.onclick = () => {
    stockFilter = k
    drawStock()
  }
  $('stockFilters').append(button)
}
$('stockQuery').oninput = drawStock
$('resetStock').onclick = () => {
  stockFilter = 'all'
  $('stockCategory').value = ''
  $('stockQuery').value = ''
  drawStock()
}
$('stockList').onclick = () => {
  stockY = window.scrollY
}
function drawAssigned(o) {
  const box = $('assigned')
  box.replaceChildren()
  box.hidden = !o.assigned?.length || !!o.cancelled
  if (box.hidden) return
  box.append(
    makeText(
      'b',
      o.requests.length
        ? 'Exemplaires de la commande'
        : (o.stage >= 2 && !o.pickup) || o.stage === 3
          ? 'Articles sortis'
          : 'Articles attribués',
    ),
  )
  for (const { group, unit, serial, returned } of o.assigned) {
    const a = makeText('a', '')
    a.href = '#stock/' + group.key + '/' + unit.id
    a.append(
      makeText('span', group.originalName || group.name),
      makeText(
        'b',
        (group.bulk ? '1 ×' : serial || unit.id) +
          (returned ? ' · Retourné' : unit.inService ? ' · SAV' : ''),
      ),
    )
    box.append(a)
  }
}
let unitFilter = 'all',
  rowLimit = 20
function resetUnitView() {
  unitFilter = 'all'
  rowLimit = 20
}
function openStock(path) {
  resetUnitView()
  $('groupForm').hidden = true
  const [key, unitId] = path.split('/')
  const groups = inventory
    .filter((g) => g.p[6] === key)
    .sort((a, b) => Number(!!a.archived) - Number(!!b.archived))
  currentStock =
    inventory.find((g) => g.key === key) ||
    matchingGroup(groups, normalizeSearch($('stockQuery').value)) ||
    groups[0]
  $('optionForm').hidden = true
  $('stockDetail').hidden = !currentStock
  $('inventory').hidden = !!currentStock
  $('unitForm').hidden = true
  if (currentStock) drawUnits('', unitId)
  else drawStock()
  transitionTo($('stockPage'))
  $(currentStock ? 'stockName' : 'stockTitle').focus({ preventScroll: true })
  window.scrollTo(0, currentStock ? 0 : stockY)
}
function drawUnits(message = '', highlight) {
  const g = currentStock,
    n = countsFor(g),
    list = $('units')
  resetSelection()
  $('stockSummary').hidden = $('units').hidden = false
  $('newUnit').hidden = !!g.archived || catalog.get(g.p)?.state === 'archived'
  $('editCatalog').href = '#produits/' + g.p[6]
  $('stockName').textContent = g.p[0]
  $('stockType').textContent = g.p[1]
  {
    $('stockHero').dataset.key = g.p[6]
    $('stockHero').innerHTML = productPicture(g.p)
    refreshPhotos($('stockHero'), true)
  }
  $('unitHeading').textContent = g.v.name
  $('unitForm').hidden = true
  drawOptions(g)
  const summary = $('stockSummary')
  summary.replaceChildren()
  const tabs = { all: 'Tous', ...stockLabels, gone: 'Sortis' }
  if (g.bulk && !n.hold) delete tabs.hold
  for (const [key, label] of Object.entries(tabs)) {
    const button = makeText('button', label + ' ')
    button.dataset.status = key
    button.append(makeText('span', key === 'all' ? g.units.length : n[key]))
    button.setAttribute('aria-pressed', String(unitFilter === key))
    button.onclick = () => {
      unitFilter = key
      rowLimit = 20
      drawUnits()
      summary.querySelector('[aria-pressed="true"]').focus({ preventScroll: true })
    }
    summary.append(button)
  }
  $('holdHelp').hidden = unitFilter !== 'hold'
  $('stockNotice').textContent = message
  if (message) $('stockNotice').scrollIntoView?.({ block: 'nearest' })
  $('newUnit').textContent = '+ Ajouter au stock'
  list.replaceChildren()
  const query = normalizeSearch($('stockQuery').value)
  const match = (u) =>
    highlight instanceof Set
      ? highlight.has(u.id)
      : highlight
        ? u.id === highlight
        : query && unitMatches(u, query)
  const rank = (u) => (match(u) ? -1 : { reserved: 1, hold: 0, free: 2, gone: 3 }[unitState(u)])
  if (g.bulk && ['all', 'free'].includes(unitFilter)) {
    const row = makeText('div', '', 'unit')
    row.append(makeText('b', 'Stock disponible'), makeText('strong', n.free, 'free'))
    const adjust = makeText('button', 'Ajuster la quantité')
    adjust.hidden = $('newUnit').hidden
    adjust.onclick = () => openUnitForm(true)
    row.append(adjust)
    list.append(row)
  }
  const visible = g.units
    .filter(
      (u) =>
        !(g.bulk && unitState(u) === 'free') && (unitFilter === 'all' || unitFilter === unitState(u)),
    )
    .sort((a, b) => rank(a) - rank(b))
  $('moreRows').hidden = visible.length <= rowLimit
  $('moreRows').onclick = () => {
    rowLimit += 20
    drawUnits(message, highlight)
  }
  if (!visible.length && !list.children.length)
    list.append(
      makeText(
        'p',
        unitFilter === 'all'
          ? 'Aucun exemplaire pour cette configuration.'
          : 'Aucun exemplaire dans cet état.',
        'stock-placeholder',
      ),
    )
  for (const u of visible.slice(0, rowLimit)) {
    const state = unitState(u)

    const row = makeText('div', '', 'unit')
    const name = makeText(
      'b',
      g.bulk ? g.name : u.serial ? 'N° de série · ' + u.serial : 'ID interne · ' + u.id,
    )
    if (!g.bulk && u.serial) name.append(makeText('small', 'ID interne · ' + u.id))
    row.append(name, makeText('span', statusText[state], state))
    decorateUnit(row, name, g, u, state)
    if (match(u)) row.style.background = 'var(--tint)'
    list.append(row)
  }
  updateSelection()
}
let adjustQuantity = false
const serialsFromField = () =>
  $('serialInput')
    .value.split(/[\r\n,;\t]+/)
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean)
function updateBatch() {
  const qty = $('stockQty').valueAsNumber
  const entered = serialsFromField().length
  const valid = $('stockQty').validity.valid
  const missing = valid ? Math.max(0, qty - entered) : 0
  $('lessUnits').disabled = valid && qty <= Number($('stockQty').min)
  $('moreUnits').disabled = valid && qty >= Number($('stockQty').max)
  $('lotCount').textContent = entered + ' / ' + (valid ? qty : '—')
  $('missingLabel').hidden = !missing
  if (!missing) $('missingSerial').checked = false
  $('missingText').textContent =
    missing === 1
      ? 'Numéro indisponible pour un appareil · générer un identifiant interne'
      : 'Numéros indisponibles pour ' + missing + ' appareils · générer leurs identifiants internes'
  $('saveUnits').textContent =
    adjustQuantity || !valid ? 'Enregistrer' : 'Ajouter ' + qty + ' exemplaire' + (qty === 1 ? '' : 's')
  $('unitError').textContent = ''
}
function openUnitForm(adjust = false) {
  $('groupForm').hidden = $('optionForm').hidden = true
  const g = currentStock
  if (g.archived || catalog.get(g.p)?.state === 'archived') return
  adjustQuantity = adjust
  $('unitForm').reset()
  $('selectionBar').hidden = true
  $('adjustReason').hidden = !adjust
  $('quantityReason').required = adjust
  $('unitForm').hidden = false
  $('stockSummary').hidden = $('units').hidden = $('holdHelp').hidden = $('moreRows').hidden = true
  $('newUnit').hidden = true
  $('stockNotice').textContent = ''
  $('unitTitle').textContent = adjust ? 'Ajuster le stock disponible' : 'Ajouter au stock'
  $('lotContext').textContent = g.p[0] + ' · ' + g.v.name
  $('quantityLabel').textContent = adjust ? 'Nouvelle quantité disponible' : 'Quantité à ajouter'
  $('stockQty').min = adjust ? 0 : 1
  $('stockQty').max = adjust ? Math.max(999, countsFor(g).free) : 999
  $('stockQty').value = adjust ? countsFor(g).free : 1
  $('identifiers').hidden = g.bulk
  updateBatch()
  $('stockQty').focus()
  $('stockQty').select()
  $('unitForm').scrollIntoView?.({ block: 'nearest' })
}
$('newUnit').onclick = () => openUnitForm()
$('stockQty').oninput = $('stockQty').onchange = () => {
  $('missingSerial').checked = false
  updateBatch()
}
$('lessUnits').onclick = () => {
  $('stockQty').stepDown()
  $('stockQty').oninput()
}
$('moreUnits').onclick = () => {
  $('stockQty').stepUp()
  $('stockQty').oninput()
}
$('serialInput').oninput = $('serialInput').onchange = () => {
  const count = serialsFromField().length
  if (count > Number($('stockQty').value) && count <= 999) $('stockQty').value = count
  $('missingSerial').checked = false
  updateBatch()
}
$('missingSerial').onchange = updateBatch
$('closeUnit').onclick = () => {
  drawUnits()
  $('newUnit').focus()
}
$('unitForm').onsubmit = (e) => {
  e.preventDefault()
  if (!currentStock || $('unitForm').hidden || !$('stockQty').checkValidity()) return
  const g = currentStock,
    qty = Number($('stockQty').value)
  const fail = (message) => {
    $('unitError').textContent = message
  }
  const added = []
  if (g.bulk) {
    const delta = qty - (adjustQuantity ? countsFor(g).free : 0)
    const reason = $('quantityReason').value.trim()
    if (adjustQuantity && !reason) return fail('Précisez le motif de l’ajustement.')
    for (let i = 0; i < delta; i++) noteMovement(g, addUnit(g), 'Entrée', reason || 'Ajout au stock')
    for (const u of g.units.filter((u) => unitState(u) === 'free').slice(0, Math.max(0, -delta))) {
      u.exit = reason
      noteMovement(g, u, 'Sortie', reason)
    }
  } else {
    const serials = serialsFromField()
    if (serials.length > qty) return fail('Plus de numéros que d’appareils. Vérifiez la quantité.')
    const used = new Set(inventory.flatMap((group) => group.units.map((u) => u.serial)))
    for (const serial of serials) {
      if (serial.length > 60) return fail('Un numéro dépasse 60 caractères.')
      if (/^REC-\d+$/.test(serial) || used.has(serial))
        return fail('Numéro déjà utilisé ou réservé aux identifiants internes · ' + serial)
      used.add(serial)
    }
    if (serials.length < qty && !$('missingSerial').checked)
      return fail('Complétez les numéros ou confirmez que les numéros manquants sont indisponibles.')
    for (let i = 0; i < qty; i++) added.push(addUnit(g, serials[i]))
  }
  $('unitForm').hidden = true
  for (const u of added) noteMovement(g, u, 'Entrée', 'Ajout au stock')
  const single = added[0]
  resetUnitView()
  drawUnits(
    g.bulk
      ? 'Quantité mise à jour.'
      : qty === 1
        ? 'Exemplaire ajouté · ' + (single.serial || single.id)
        : qty + ' exemplaires ajoutés.',
    new Set(added.map((u) => u.id)),
  )
  $('newUnit').focus({ preventScroll: true })
}
let productSequence = 0
const productTypes = [
  'Ordinateur portable',
  'Ordinateur fixe',
  'Écran',
  'Périphérique',
  'Vidéoprojecteur',
]
productTypes.forEach((name, i) => $('productType').add(new Option(name, i + 1)))
const normalizedLabel = (text) => normalizeSearch(text).replace(/\s+/g, ' ')
function drawOptions(group) {
  $('groupForm').hidden = true

  $('optionsTitle').textContent = 'Configurations'
  const panel = $('stockOptions')
  panel.replaceChildren()
  for (const g of groupsFor(group.p)) {
    const n = countsFor(g)
    const button = makeText('button', '')
    button.dataset.variant = g.v.id
    button.setAttribute('aria-pressed', String(group === g))
    button.append(
      makeText('b', g.v.name + (g.archived ? ' · Archivée' : '')),
      makeText('small', format(g.v.price)),
      makeText('span', n.free + ' dispo.'),
    )
    button.onclick = () => {
      resetUnitView()
      currentStock = g
      $('unitForm').hidden = $('optionForm').hidden = true
      drawUnits()
      panel.querySelector('[aria-pressed="true"]').focus({ preventScroll: true })
    }
    panel.append(button)
  }
  const selected = panel.querySelector('[aria-pressed=true]')
  if (selected) {
    panel.scrollLeft = selected.offsetLeft - panel.firstElementChild.offsetLeft
    panel.scrollTop = selected.offsetTop - panel.firstElementChild.offsetTop
  }
}
$('newOption').onclick = () => {
  if (productAxes.has(currentStock.p)) {
    openGroup(true)
    return
  }
  $('groupForm').hidden = true
  $('unitForm').hidden = true
  $('optionForm').reset()
  $('optionError').textContent = ''
  $('baseLabel').hidden = $('baseName').disabled =
    groupsFor(currentStock.p).filter((g) => !g.archived).length > 1
  $('optionPrice').value = currentStock.v.price.toFixed(2)
  $('optionForm').hidden = false
  $($('baseName').disabled ? 'optionName' : 'baseName').focus()
}
$('closeOption').onclick = () => {
  $('optionForm').hidden = true
  $('newOption').focus()
}
$('optionForm').onsubmit = (e) => {
  e.preventDefault()
  const p = currentStock.p,
    groups = groupsFor(p).filter((g) => !g.archived)
  const base = $('baseName').value.trim(),
    name = $('optionName').value.trim()
  const labels = groups.length === 1 ? [base] : groups.map((g) => g.v.name)
  if (!name || !labels[0] || labels.some((l) => normalizedLabel(l) === normalizedLabel(name))) {
    $('optionError').textContent = 'Choisissez un nom distinct pour chaque option.'
    return
  }
  if (groups.length === 1) {
    groups[0].v.name = base
    groups[0].name = p[0] + ' · ' + base
  }
  const v = { id: nextVariantId(p), name, price: Number($('optionPrice').value), stock: 0 }
  currentStock = {
    p,
    v,
    bulk: currentStock.bulk,
    key: p[6] + '-' + v.id,
    units: [],
    name: p[0] + ' · ' + name,
  }
  inventory.push(currentStock)
  resetUnitView()
  $('optionForm').hidden = true
  renderVariants()
}

// Configurations keep their stable IDs so existing units and orders stay linked.
const productAxes = new Map()
let extending = false,
  proposals = [],
  axisDraft = []
function clearProposals() {
  proposals = []
  $('proposal').hidden = true
  $('proposalRows').replaceChildren()
  $('groupError').textContent = ''
  $('generate').textContent = 'Voir les combinaisons'
}
function addValue(value = '') {
  const row = makeText('div', '', 'value-field')
  const label = makeText('label', 'Valeur')
  const input = document.createElement('input')
  input.required = true
  input.maxLength = 55
  input.value = value
  input.placeholder = $('axisValues').children.length ? 'Ex. 512 Go' : 'Ex. 256 Go'
  label.append(input)
  row.append(label)
  if ($('axisValues').children.length >= (extending ? 1 : 2)) {
    const remove = makeText('button', 'Retirer', 'drop-value')
    remove.type = 'button'
    remove.onclick = () => {
      row.remove()
      clearProposals()
    }
    row.append(remove)
  }
  $('axisValues').append(row)
  return input
}
function openGroup(extend) {
  extending = extend
  $('unitForm').hidden = $('optionForm').hidden = true
  $('groupForm').hidden = false
  $('groupTitle').textContent = extend ? 'Ajouter une option' : 'Nouveau groupe d’options'
  $('axisNameLabel').hidden = $('axisName').disabled = extend
  $('axisChoiceLabel').hidden = !extend
  $('axisName').value = ''
  $('axisChoice').replaceChildren()
  ;(productAxes.get(currentStock.p) || []).forEach((axis, i) => $('axisChoice').add(new Option(axis, i)))
  $('axisValues').replaceChildren()
  const first = addValue()
  if (!extend) addValue()
  clearProposals()
  ;(extend ? first : $('axisName')).focus()
}
$('newGroup').onclick = () => openGroup(false)
$('addValue').onclick = () => {
  clearProposals()
  addValue().focus()
}
$('closeGroup').onclick = () => {
  $('groupForm').hidden = true
  $(extending ? 'newOption' : 'newGroup').focus()
}
for (const id of ['axisName', 'axisChoice', 'axisValues']) {
  $(id).oninput = clearProposals
  $(id).onchange = clearProposals
}
const configName = (axes, values) => values.map((v, i) => axes[i] + ' · ' + v).join(' / ')
function previewGroup() {
  const p = currentStock.p,
    groups = groupsFor(p).filter((g) => !g.archived)
  const prior = productAxes.get(p) || []
  const axis = $('axisName').value.trim()
  const values = Array.from($('axisValues').querySelectorAll('input'), (el) => el.value.trim())
  const fail = (text) => {
    $('groupError').textContent = text
  }
  if (!extending && (!axis || prior.some((a) => normalizedLabel(a) === normalizedLabel(axis))))
    return fail('Choisissez un nom de groupe distinct.')
  const index = extending ? Number($('axisChoice').value) : prior.length
  const known = extending ? groups.map((g) => normalizedLabel(g.values[index])) : []
  const keys = values.map(normalizedLabel)
  if (keys.some((k) => !k || known.includes(k)) || new Set(keys).size !== keys.length)
    return fail('Chaque valeur doit être renseignée et unique dans ce groupe.')
  const legacy = !prior.length && groups.length > 1
  axisDraft = extending ? prior.slice() : [...prior, axis]
  if (legacy) {
    const firstAxis = groups.every((g) => g.v.name.endsWith(' de RAM')) ? 'RAM' : 'Configuration'
    if (normalizedLabel(firstAxis) === normalizedLabel(axis))
      return fail('Ce groupe existe déjà. Utilisez « Ajouter une option ».')
    axisDraft.unshift(firstAxis)
  }
  const seen = new Set()
  clearProposals()
  for (const g of groups) {
    for (const [i, value] of values.entries()) {
      const vals = legacy
        ? [axisDraft[0] === 'RAM' ? g.v.name.replace(/ de RAM$/, '') : g.v.name]
        : (g.values || []).slice()
      if (extending) vals[index] = value
      else vals.push(value)
      const key = JSON.stringify(vals)
      if (seen.has(key)) continue
      seen.add(key)
      const row = makeText('div', '', 'config-row')
      const keep = !extending && i === 0
      const check = document.createElement('input')
      check.type = 'checkbox'
      check.checked = true
      check.disabled = keep
      const name = configName(axisDraft, vals)
      const caption = makeText('label', name, 'co-check')
      caption.prepend(check)
      const price = document.createElement('input')
      price.type = 'number'
      price.min = 0
      price.max = 99999
      price.step = '0.01'
      price.required = true
      price.value = g.v.price.toFixed(2)
      price.readOnly = keep
      price.setAttribute('aria-label', 'Prix de ' + name)
      const cost = makeText('label', '', 'config-price')
      cost.append(price, 'CHF')
      check.onchange = () => {
        price.disabled = !check.checked
      }
      row.append(caption, makeText('small', keep ? 'Stock existant conservé' : 'Sans stock'), cost)
      proposals.push({ g, vals, keep, check, price, name })
      $('proposalRows').append(row)
    }
  }
  $('proposalHint').textContent = extending
    ? 'Cochez les configurations à créer et ajustez leurs prix.'
    : 'La première valeur (« ' +
      values[0] +
      ' ») sera attribuée aux configurations existantes. Décochez les nouvelles combinaisons inutiles.'
  $('proposal').hidden = false
  $('generate').textContent = 'Enregistrer les configurations'
  $('proposal').scrollIntoView?.({ block: 'nearest' })
}
$('groupForm').onsubmit = (e) => {
  e.preventDefault()
  if ($('groupForm').hidden) return
  if (!proposals.length) {
    previewGroup()
    return
  }
  const additions = proposals.filter((r) => !r.keep && r.check.checked)
  if (!additions.length) {
    $('groupError').textContent = 'Sélectionnez au moins une nouvelle configuration.'
    return
  }
  const p = currentStock.p
  for (const r of proposals.filter((r) => r.keep)) {
    r.g.values = r.vals
    r.g.v.name = r.name
    r.g.name = p[0] + ' · ' + r.name
  }

  for (const r of additions) {
    const v = { id: nextVariantId(p), name: r.name, price: Number(r.price.value), stock: 0 }
    inventory.push({
      p,
      v,
      values: r.vals,
      bulk: currentStock.bulk,
      key: p[6] + '-' + v.id,
      units: [],
      name: p[0] + ' · ' + r.name,
    })
  }
  productAxes.set(p, axisDraft)
  clearProposals()
  $('groupForm').hidden = true
  renderVariants()
}
