function addParcelRow(parcel = {}, fixed = false) {
  const row = makeText('div', '', 'co-fields')
  for (const [key, label] of [
    ['carrier', 'Transporteur'],
    ['parcelRef', 'N° de suivi'],
  ]) {
    const field = makeText('label', label),
      input = document.createElement('input')
    input.maxLength = key === 'carrier' ? 90 : 120
    input.value = parcel[key] || ''
    field.append(input)
    row.append(field)
  }
  if (!fixed) {
    const remove = actionButton('Retirer ce colis', () => {
      row.remove()
      numberParcels()
    })
    remove.className = 'pref-link'
    row.append(remove)
  }
  $('parcelRows').append(row)
}
function numberParcels() {
  const rows = [...$('parcelRows').children]
  rows.forEach((row, i) => {
    let title = row.querySelector('b')
    if (!title) {
      title = makeText('b', '', 'wide')
      row.prepend(title)
    }
    title.textContent = 'Colis ' + (i + 1)
    title.hidden = rows.length === 1
  })
}
$('addParcel').onclick = () => {
  addParcelRow()
  numberParcels()
  $('parcelRows').lastElementChild.querySelector('input').focus()
}
const extraFields = ['dispatchPhone', 'carrier', 'parcelRef', 'handoff', 'preparation', 'staffNote']
function showDispatch() {
  const box = $('dispatchInfo')
  box.replaceChildren()
  const rows = [
    ['Téléphone', order.dispatchPhone],
    ['Note du client', order.customerNote],
    [order.pickup ? 'Retrait' : 'Expédition', order.pickup ? order.handoff : shipmentSummary(order)],
    ['Préparation', order.preparation],
    ['Note interne', order.staffNote],
    ['Montant reçu', order.received == null ? '' : format(order.received / 100)],
  ]
  for (const [label, value] of rows)
    if (value) {
      const p = makeText('p', '')
      p.append(makeText('b', label + ' · '), value)
      box.append(p)
    }
}
$('editDispatch').onclick = () => {
  for (const key of extraFields) $(key).value = order[key] || ''
  $('actualReceived').disabled = order.payment !== 'paid'
  $('actualReceived').placeholder =
    order.payment === 'paid' ? orderAmounts(order.method, order).total.toFixed(2) : '—'
  $('actualReceived').value = order.received == null ? '' : order.received / 100
  $('placedDate').value = order.dates[0]
  $('placedDate').max = order.dates[1] && order.dates[1] < todayCH() ? order.dates[1] : todayCH()
  $('handoffLabel').hidden = !order.pickup || order.immediate
  $('parcelFields').hidden = order.pickup
  $('parcelError').textContent = ''
  const rows = $('parcelRows')
  rows.replaceChildren(rows.firstElementChild)
  if (!order.pickup) {
    const parcels = order.parcels || [order]
    $('carrier').value = parcels[0]?.carrier || ''
    $('parcelRef').value = parcels[0]?.parcelRef || ''
    for (const parcel of parcels.slice(1)) addParcelRow(parcel, !!parcel.grams)
    numberParcels()
  }
  $('dispatchDialog').showModal()
  $('dispatchDialog').scrollTop = 0
}
$('dispatchCancel').onclick = () => $('dispatchDialog').close()
$('dispatchForm').onsubmit = (e) => {
  e.preventDefault()
  if (!order.pickup) {
    const parcels = [...$('parcelRows').children].map((row, i) => {
      const [carrier, parcelRef] = [...row.querySelectorAll('input')].map((el) => el.value.trim())
      return { carrier, parcelRef, grams: order.parcels?.[i]?.grams }
    })
    const ids = parcels.map((p) => p.parcelRef.toUpperCase()).filter(Boolean)
    if (new Set(ids).size !== ids.length) {
      $('parcelError').textContent = 'Chaque colis doit avoir un numéro de suivi différent.'
      return
    }
    order.parcels = parcels
  }
  for (const key of extraFields) order[key] = $(key).value.trim()
  if (order.payment === 'paid')
    order.received =
      $('actualReceived').value === '' ? null : Math.round($('actualReceived').valueAsNumber * 100)
  order.dates[0] = $('placedDate').value
  $('dispatchDialog').close()
  renderOrder()
  drawOperations()
  notifySaved('Commande mise à jour.')
}
// Supplemental categories never change inventory identity or cable eligibility.
const extraTags = new Set()
function renderTags(selected) {
  const box = $('extraCategories')
  box.replaceChildren()
  box.hidden = !extraTags.size
  if (!extraTags.size) return
  box.append(makeText('b', 'Catégories complémentaires'))
  for (const tag of extraTags) {
    const label = makeText('label', tag, 'co-check'),
      input = document.createElement('input')
    input.type = 'checkbox'
    input.value = tag
    input.checked = selected.includes(tag)
    label.prepend(input)
    box.append(label)
  }
}
function drawTags() {
  const list = $('tagsRows')
  list.replaceChildren()
  for (const tag of extraTags) {
    const uses = [...catalog.values()].filter((m) => m.tags?.includes(tag)).length
    const row = makeText('div', '', 'stats-row')
    row.append(makeText('span', tag + ' · ' + dashCount(uses, 'produit', 'produits')))
    if (!uses)
      row.append(
        actionButton('Supprimer', () => {
          extraTags.delete(tag)
          drawTags()
        }),
      )
    list.append(row)
  }
}
$('manageCategories').onclick = () => {
  $('tagsError').textContent = ''
  drawTags()
  $('categoriesDialog').showModal()
  $('tagName').focus()
}
$('closeTags').onclick = () => $('categoriesDialog').close()
$('tagsForm').onsubmit = (e) => {
  e.preventDefault()
  const name = $('tagName').value.trim()
  if (
    !name ||
    [...extraTags, ...categories.map((c) => c[0]), ...productTypes].some(
      (t) => normalizeText(t) === normalizeText(name),
    )
  ) {
    $('tagsError').textContent = 'Indiquez un nom de catégorie unique.'
    return
  }
  extraTags.add(name)
  $('tagName').value = ''
  $('tagsError').textContent = ''
  drawTags()
  $('tagName').focus()
}
window.addEventListener('hashchange', () => {
  route()
  setPageTitle()
})
route()
setPageTitle()
