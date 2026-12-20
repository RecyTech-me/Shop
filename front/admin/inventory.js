const movementLog = []
const swissDate = new Intl.DateTimeFormat('fr-CH', {
  dateStyle: 'short',
  timeStyle: 'medium',
  timeZone: 'Europe/Zurich',
})
function noteMovement(g, u, event, reason, actor = 'Admin démo') {
  movementLog.unshift({
    when: swissDate.format(new Date()),
    actor,
    event,
    reason,
    name: g.name,
    id: u.id,
    serial: u.serial,
    ref: u.ref?.ref || '',
  })
}
for (const g of inventory)
  for (const u of g.units) {
    if (u.hold) u.reason = 'Contrôle technique'
    noteMovement(g, u, 'État initial', u.reason || statusText[unitState(u)], 'Simulation')
  }
const categoryNames = [
  'Toutes les catégories',
  'Ordinateurs portables',
  'Ordinateurs fixes',
  'Écrans',
  'Périphériques',
  'Vidéoprojecteurs',
]
let filteredGroups = []
for (const [i, name] of categoryNames.entries()) $('stockCategory').add(new Option(name, i || ''))
$('stockCategory').onchange = drawStock
for (const menu of document.querySelectorAll('#inventory .stock-menu')) {
  const trigger = menu.firstElementChild,
    panel = menu.lastElementChild
  const items = () => [...panel.children].filter((b) => !b.hidden)
  for (const item of panel.children) item.tabIndex = -1
  const closeStockMenu = (restore = false) => {
    panel.hidden = true
    trigger.setAttribute('aria-expanded', 'false')
    if (restore) trigger.focus({ preventScroll: true })
  }
  const openStockMenu = (last = false) => {
    panel.hidden = false
    trigger.setAttribute('aria-expanded', 'true')
    const options = items()
    ;(last ? options.at(-1) : panel.querySelector('[aria-checked=true]') || options[0]).focus()
  }
  trigger.onclick = () => (panel.hidden ? openStockMenu() : closeStockMenu(true))
  trigger.onkeydown = (e) => {
    if (['ArrowDown', 'ArrowUp'].includes(e.key)) {
      e.preventDefault()
      openStockMenu(e.key === 'ArrowUp')
    }
  }
  panel.addEventListener(
    'click',
    (e) => {
      if (e.target.closest('button')) closeStockMenu(true)
    },
    true,
  )
  panel.onkeydown = (e) => {
    const choices = items(),
      idx = choices.indexOf(document.activeElement)
    if (e.key === 'Escape') {
      e.preventDefault()
      closeStockMenu(true)
      return
    }
    const keys = {
      Home: 0,
      End: choices.length - 1,
      ArrowDown: (idx + 1) % choices.length,
      ArrowUp: (idx - 1 + choices.length) % choices.length,
    }
    if (Object.hasOwn(keys, e.key)) {
      e.preventDefault()
      choices[keys[e.key]].focus()
    }
  }
  menu.addEventListener('focusout', (e) => {
    if (!menu.contains(e.relatedTarget)) closeStockMenu()
  })
  document.addEventListener('pointerdown', (e) => {
    if (!menu.contains(e.target)) closeStockMenu()
  })
  window.addEventListener('hashchange', () => closeStockMenu())
}
function warehouseTotals(groups) {
  let available = 0,
    cents = 0
  for (const g of groups) {
    const free = countsFor(g).free
    available += free
    cents += free * Math.round(g.v.price * 100)
  }
  return { available, cents }
}
function drawWarehouseStats(data) {
  filteredGroups = data.flatMap((d) => d.groups)
  $('exportFiltered').hidden =
    !data.length ||
    (!normalizeSearch($('stockQuery').value) && !$('stockCategory').value && stockFilter === 'all')
  const box = $('warehouseStats')
  box.replaceChildren()
  const physical = data.reduce((s, { n }) => s + n.free + n.hold + n.reserved, 0)
  const { available, cents } = warehouseTotals(filteredGroups)
  for (const [label, value] of [
    ['en stock', physical],
    ['disponibles', available],
    ['Valeur disponible', format(cents / 100)],
  ]) {
    const item = makeText('span', '')
    if (label === 'Valeur disponible') item.append(label + ' ', makeText('b', value))
    else item.append(makeText('b', value), ' ' + label)
    box.append(item)
  }
}
function csvFile(name, rows) {
  const escape = (v) => {
    let value = String(v ?? '')
    if (/^[\s\p{Cc}\p{Cf}]*[=+@-]/u.test(value)) value = "'" + value
    return '"' + value.replaceAll('"', '""') + '"'
  }
  const url = URL.createObjectURL(
    new Blob(['\uFEFF', rows.map((row) => row.map(escape).join(';')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = name + '-' + todayCH() + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
$('exportStock').onclick = () => exportUnits('stock', inventory)
$('exportFiltered').onclick = () => exportUnits('stock-filtre', filteredGroups)
const exportUnits = (name, groups) =>
  csvFile(name, [
    [
      'Produit',
      'Configuration',
      'ID',
      'Service Tag',
      'État',
      'Présent',
      'Prix CHF',
      'Commande',
      'Motif',
    ],
    ...groups.flatMap((g) =>
      g.units.map((u) => [
        g.p[0],
        g.v.name,
        u.id,
        u.serial,
        statusText[unitState(u)],
        unitState(u) === 'gone' ? 'Non' : 'Oui',
        g.v.price.toFixed(2),
        u.ref?.ref,
        u.reason || u.exit,
      ]),
    ),
  ])
const selectedUnits = new Set()
let visibleUnits = [],
  moving = []
function resetSelection() {
  selectedUnits.clear()
  visibleUnits = []
}
function updateSelection() {
  $('selectionBar').hidden = !visibleUnits.length
  $('bulkChange').hidden = !selectedUnits.size
  $('selectVisible').checked = selectedUnits.size === visibleUnits.length
  $('selectVisible').indeterminate = selectedUnits.size > 0 && selectedUnits.size < visibleUnits.length
  $('selectionCount').textContent = selectedUnits.size
    ? selectedUnits.size + ' sélectionné' + (selectedUnits.size > 1 ? 's' : '')
    : 'Tout sélectionner'
}
$('selectVisible').onchange = (e) => {
  for (const { u, input } of visibleUnits) {
    input.checked = e.target.checked
    if (input.checked) selectedUnits.add(u)
    else selectedUnits.delete(u)
  }
  updateSelection()
}
$('bulkChange').onclick = () => openMovement([...selectedUnits])
function decorateUnit(row, name, g, u, state) {
  if (u.reason || u.exit) name.append(makeText('small', u.reason || u.exit))
  if (u.exit) {
    row.append(makeText('small', 'Sortie manuelle'))
    return
  }
  if (u.ref) {
    const a = makeText('a', u.ref.ref + ' →')
    a.href = '#dossier/' + u.ref.ref
    row.append(a)
    if (state === 'reserved' && u.ref.expires && u.ref.payment !== 'paid') {
      const timer = makeText('small', '')
      timer.dataset.deadline = u.ref.expires
      name.append(timer)
      showDeadline(timer)
    }
    return
  }
  if (g.bulk) return
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.setAttribute('aria-label', 'Sélectionner ' + (u.serial || u.id))
  input.onchange = () => {
    if (input.checked) selectedUnits.add(u)
    else selectedUnits.delete(u)
    updateSelection()
  }
  const label = document.createElement('label')
  label.className = 'co-check'
  label.append(input)
  visibleUnits.push({ u, input })
  name.prepend(label)
  name.classList.add('unit-pick')
  row.append(actionButton('Gérer', () => openMovement([u])))
}
function openMovement(units) {
  if (!units.length) return
  moving = units
  $('movementForm').reset()
  $('moveError').textContent = ''
  $('moveTitle').textContent =
    units.length === 1 ? units[0].serial || units[0].id : units.length + ' exemplaires'
  $('moveInfo').textContent = currentStock.name
  const choices = $('moveType')
  choices.replaceChildren()
  const targets = variantsOf(currentStock.p).filter((g) => g !== currentStock)
  if (units.length === 1) choices.add(new Option('Corriger le numéro de série', 'serial'))
  if (units.every((u) => !u.hold)) choices.add(new Option('Rendre indisponible', 'hold'))
  if (units.every((u) => u.hold)) choices.add(new Option('Remettre en stock', 'free'))
  if (targets.length) choices.add(new Option('Changer de configuration', 'transfer'))
  choices.add(new Option('Sortir du stock', 'exit'))
  $('moveSerial').value = units[0].serial
  $('moveTarget').replaceChildren(new Option('Choisir une configuration', ''))
  for (const g of targets) $('moveTarget').add(new Option(g.v.name, g.key))
  updateMoveForm()
  $('movementDialog').showModal()
}
function updateMoveForm() {
  const type = $('moveType').value
  $('moveSerialLabel').hidden = $('moveSerial').disabled = type !== 'serial'
  $('moveTargetLabel').hidden = $('moveTarget').disabled = type !== 'transfer'
  $('moveTarget').required = type === 'transfer'
  $('moveReasonLabel').hidden = $('moveReason').disabled = !['hold', 'exit'].includes(type)
  $('moveReason').required = !$('moveReason').disabled
  $('moveReason').replaceChildren(new Option('Choisir un motif', ''))
  for (const name of type === 'exit'
    ? ['Vente physique', 'Don', 'Casse', 'Utilisation interne', 'Autre']
    : ['Réparation', 'Incomplet', 'Contrôle technique', 'Retrait temporaire', 'Autre'])
    $('moveReason').add(new Option(name, name))
  $('saveMove').textContent = type === 'exit' ? 'Confirmer la sortie' : 'Enregistrer'
  $('moveError').textContent = ''
}
$('moveType').onchange = updateMoveForm
$('abortMove').onclick = () => $('movementDialog').close()
$('movementForm').onsubmit = (e) => {
  e.preventDefault()
  const g = currentStock,
    kind = $('moveType').value
  const fail = (text) => {
    $('moveError').textContent = text
  }
  const notes = $('moveNotes').value.trim(),
    reason = $('moveReason').value
  if (moving.some((u) => !g.units.includes(u) || u.ref || u.exit))
    return fail('La sélection a changé. Fermez cette fenêtre et réessayez.')
  if (['exit', 'hold'].includes(kind) && (!reason || (reason === 'Autre' && !notes)))
    return fail('Précisez le motif.')
  const serial = $('moveSerial').value.trim().toUpperCase()
  if (
    kind === 'serial' &&
    (!serial ||
      /^REC-\d+$/.test(serial) ||
      inventory.some((item) => item.units.some((u) => u !== moving[0] && u.serial === serial)))
  )
    return fail('Numéro vide, réservé ou déjà utilisé.')
  const target = variantsOf(g.p).find((t) => t.key === $('moveTarget').value)
  if (kind === 'transfer' && (!target || target === g))
    return fail('Choisissez une autre configuration.')
  for (const u of moving) {
    const details = [reason, notes].filter(Boolean).join(' · ')
    if (kind === 'serial') {
      const old = u.serial || u.id
      u.serial = serial
      noteMovement(g, u, 'N° de série corrigé', old + ' → ' + serial + ' ' + notes)
    } else if (kind === 'transfer') {
      g.units.splice(g.units.indexOf(u), 1)
      target.units.push(u)
      noteMovement(target, u, 'Transfert', 'Depuis ' + g.name + ' ' + notes)
    } else if (kind === 'exit') {
      u.exit = details
      u.reason = ''
      noteMovement(g, u, 'Sortie', details)
    } else {
      u.hold = kind === 'hold'
      u.reason = u.hold ? details : ''
      noteMovement(g, u, u.hold ? 'Indisponible' : 'Remise en stock', details || 'Contrôle terminé')
    }
  }
  $('movementDialog').close()
  resetUnitView()
  drawUnits(
    'Modification enregistrée · ' + moving.length + ' exemplaire' + (moving.length > 1 ? 's' : ''),
    new Set(moving.map((u) => u.id)),
  )
}
function showDeadline(el) {
  const mins = Math.max(0, Math.ceil((Number(el.dataset.deadline) - Date.now()) / 60000))
  el.textContent =
    'Libération dans ' +
    (mins >= 1440 ? Math.floor(mins / 1440) + ' j ' : '') +
    Math.floor((mins % 1440) / 60) +
    ' h ' +
    (mins % 60) +
    ' min'
}
for (const o of records) {
  if (o.payment === 'failed') o.expires = reservationExpiry(o.method)
  if (o.payment === 'due' && o.method === 'transfer') o.expires = reservationExpiry(o.method)
}
function expireReservations() {
  let changed = false
  for (const o of records) {
    if (!o.expires || o.expires > Date.now() || o.cancelled || o.stage !== 0 || o.payment === 'paid')
      continue
    o.cancelled = true
    o.expired = true
    changed = true
    for (const { unit, group } of o.assigned || []) {
      if (unit.ref === o) {
        noteMovement(group, unit, 'Libération', 'Réservation expirée', 'Automatique')
        unit.ref = null
      }
    }
  }
  document.querySelectorAll('[data-deadline]').forEach(showDeadline)
  if (changed) {
    if (!$('inventory').hidden) drawStock()
    if (!$('stockDetail').hidden && $('unitForm').hidden) drawUnits()
    if (!$('orders').hidden) drawOrders()
    if (!$('dashboard').hidden) drawDashboard()
    if (!$('tracking').hidden && order.expired) {
      pending = null
      renderOrder()
      drawOperations()
    }
  }
}
setInterval(expireReservations, 15000)
function drawHistory() {
  const query = normalizeSearch($('historyQuery').value)
  const box = $('historyRows')
  box.replaceChildren()
  for (const item of movementLog.filter((m) =>
    normalizeSearch(Object.values(m).join(' ')).includes(query),
  )) {
    const line = makeText('article', '')
    line.append(
      makeText('b', item.event + ' · ' + item.name),
      makeText('p', [item.id, item.serial, item.ref, item.reason].filter(Boolean).join(' · ')),
      makeText('small', item.when + ' · ' + item.actor),
    )
    box.append(line)
  }
  if (!box.children.length) box.append(makeText('p', 'Aucun mouvement trouvé.'))
}
$('historyQuery').oninput = drawHistory
$('historyBtn').onclick = () => {
  $('historyQuery').value = ''
  drawHistory()
  $('stockDialog').showModal()
  $('historyQuery').focus()
}
$('closeWarehouse').onclick = () => $('stockDialog').close()
