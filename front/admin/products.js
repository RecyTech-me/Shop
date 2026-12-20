const catalog = new Map(
  adminProducts.map((p) => [
    p,
    {
      state: 'live',
      description: getModel(p).description,
      specs: getModel(p).specs.map((pair) => pair.slice()),
      grams: demoWeights[p[6]],
      images: ['original'],
      price: p[3],
      parts: p[8]
        ? bundleParts.map(([key, id]) => ({
            group: inventory.find((g) => g.key === key + '-' + id),
            qty: 1,
          }))
        : null,
    },
  ]),
)
for (const g of inventory) g.originalName = g.name
$('productType').add(new Option('Pack', 6))
const publication = { live: 'Publié', draft: 'Brouillon', archived: 'Archivé' }
let edited = null,
  imageDraft = [],
  publicationFilter = 'all',
  dirty = false,
  commitAction
const variantsOf = (p) => groupsFor(p).filter((g) => !g.archived)
const packUsers = (g) =>
  [...catalog].filter(([p, m]) => m.parts?.some((part) => part.group === g)).map(([p]) => p[0])
function nextVariantId(p) {
  let i = groupsFor(p).length + 1
  while (groupsFor(p).some((g) => g.v.id === 'opt' + i)) i++
  return 'opt' + i
}
function productPicture(p, img = catalog.get(p)?.images[0]) {
  if (img === 'original') return photo(p)
  if (img) return '<img class="local-photo" alt="" src="' + escapeHTML(img.thumbnail) + '">'
  return '<svg class="stock-icon" aria-hidden="true"><use href="#' + categories[p[2]][1] + '"/></svg>'
}
function availableCount(p) {
  const m = catalog.get(p)
  return m.parts
    ? Math.min(...m.parts.map((x) => Math.floor(countsFor(x.group).free / x.qty)))
    : variantsOf(p).reduce((n, g) => n + countsFor(g).free, 0)
}
function productList() {
  const term = normalizedLabel($('findProduct').value)
  const matches = [...catalog].filter(([p, m]) =>
    normalizedLabel([p[0], p[1], ...(m.tags || [])].join(' ')).includes(term),
  )
  const filter = (k) => matches.filter(([, m]) => k === 'all' || m.state === k)
  for (const b of $('catalogFilters').children) {
    b.lastChild.textContent = filter(b.dataset.key).length
    b.setAttribute('aria-pressed', String(b.dataset.key === publicationFilter))
  }
  const rows = $('catalogRows')
  rows.replaceChildren()
  for (const [p, m] of filter(publicationFilter)) {
    const link = makeText('a', '', 'product-link')
    link.href = '#produits/' + p[6]
    const info = makeText('div', '', 'stock-product')
    info.innerHTML = '<div class="basket-image" aria-hidden="true">' + productPicture(p) + '</div>'
    const desc = makeText('span', ''),
      groups = variantsOf(p)
    desc.append(
      makeText('b', p[0]),
      makeText('small', p[1] + (groups.length > 1 ? ' · ' + groups.length + ' configurations' : '')),
    )
    if (m.tags?.length) desc.append(makeText('small', m.tags.join(' · ')))
    info.append(desc)
    const badge = makeText('span', publication[m.state], 'pub ' + m.state)
    const prices = m.parts ? [m.price] : groups.map((g) => g.v.price)
    const price = (new Set(prices).size > 1 ? 'Dès ' : '') + format(Math.min(...prices))
    const count = makeText(m.parts ? 'span' : 'a', availableCount(p), 'available')
    if (!m.parts) {
      count.href = '#stock/' + p[6]
      count.setAttribute('aria-label', 'Stock de ' + p[0] + ' · ' + count.textContent + ' disponibles')
    }
    const row = makeText('div', '', 'catalog-row')
    link.append(info)
    row.append(link, badge, count, makeText('b', price))
    row.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
    rows.append(row)
  }
  $('catalogEmpty').hidden = !!rows.children.length
  refreshPhotos(rows, true)
}
for (const [k, name] of Object.entries({
  all: 'Tous',
  live: 'Publiés',
  draft: 'Brouillons',
  archived: 'Archivés',
})) {
  const btn = makeText('button', name + ' ')
  btn.append(makeText('span', ''))
  btn.dataset.key = k
  btn.onclick = () => {
    publicationFilter = k
    productList()
  }
  $('catalogFilters').append(btn)
}
$('findProduct').oninput = productList
function actionButton(label, fn) {
  const b = makeText('button', label)
  b.type = 'button'
  b.onclick = fn
  return b
}
function field(label, value, type = 'text') {
  const input = document.createElement('input')
  input.type = type
  input.required = true
  input.value = value
  input.setAttribute('aria-label', label)
  input.placeholder = label
  if (type === 'number') {
    input.min = 0
    input.step = '0.01'
    input.max = 99999
  } else input.maxLength = 120
  return input
}
function addSpecRow(pair = ['', '']) {
  const row = makeText('div', '', 'edit-row')
  row.append(
    field('Caractéristique', pair[0]),
    field('Valeur', pair[1]),
    actionButton('Retirer', () => {
      row.remove()
      dirty = true
    }),
  )
  $('specRows').append(row)
}
$('addSpec').onclick = () => {
  addSpecRow()
  dirty = true
  $('specRows').lastChild.firstChild.focus()
}
function addPackRow(part) {
  const row = makeText('div', '', 'edit-row component')
  const select = document.createElement('select')
  select.setAttribute('aria-label', 'Composant')
  select.required = true
  select.add(new Option('Choisir un composant', ''))
  for (const g of inventory)
    if (!g.archived && catalog.get(g.p).state !== 'archived') select.add(new Option(g.name, g.key))
  select.value = part?.group.key || ''
  const qty = field('Quantité', part?.qty || 1, 'number')
  qty.min = 1
  qty.step = 1
  qty.max = 999
  row.append(
    select,
    qty,
    actionButton('Retirer', () => {
      row.remove()
      dirty = true
      updatePack()
    }),
  )
  $('partRows').append(row)
}
function packDraft() {
  return [...$('partRows').children].map((row) => ({
    group: inventory.find((g) => g.key === row.querySelector('select').value),
    qty: row.children[1].valueAsNumber,
  }))
}
function updatePack() {
  const parts = packDraft()
  const valid =
    parts.length &&
    parts.every((x) => x.group && x.qty > 0) &&
    new Set(parts.map((x) => x.group)).size === parts.length
  $('packNote').textContent = valid
    ? 'Poids des articles · ' +
      (
        parts.reduce((total, x) => total + catalog.get(x.group.p).grams * x.qty, 0) / 1000
      ).toLocaleString('fr-CH') +
      ' kg'
    : 'Choisissez chaque configuration une seule fois et indiquez sa quantité.'
}
$('addPart').onclick = () => {
  dirty = true
  addPackRow()
  updatePack()
}
$('partRows').oninput = updatePack
function showKind() {
  const pack = $('productType').value === '6'
  $('packEditor').hidden = !pack
  $('weightField').hidden = $('itemWeight').disabled = pack
  $('priceField').hidden = $('basePrice').disabled = !pack && edited && variantsOf(edited).length > 1
  if (pack && !$('partRows').children.length) addPackRow()
  for (const input of $('partRows').querySelectorAll('input,select')) input.disabled = !pack
  if (pack) updatePack()
}
$('productType').onchange = showKind
function openProductAdmin(key) {
  releasePhotoDraft()
  edited = [...catalog.keys()].find((p) => p[6] === key) || null
  const editing = key === 'nouveau' || !!edited
  $('catalogAdmin').hidden = editing
  $('productEditor').hidden = !editing
  $('groupForm').hidden = $('optionForm').hidden = true
  transitionTo($('productAdmin'))
  window.scrollTo(0, 0)
  if (!editing) {
    productList()
    $('catalogTitle').focus({ preventScroll: true })
    return
  }
  const m = catalog.get(edited)
  $('productForm').reset()
  renderTags(m?.tags || [])
  $('shortDescription').value = m?.summary || ''
  $('productMemo').value = m?.memo || ''
  $('featuredItem').checked = m?.featured ?? !!edited?.[8]
  $('editorTitle').textContent = edited?.[0] || 'Créer un produit'
  $('productName').value = edited?.[0] || ''
  for (const opt of $('productType').options) opt.disabled = false
  $('productType').value = edited?.[2] || 1
  for (const opt of $('productType').options)
    opt.disabled =
      !!edited && ((opt.value === '6') !== !!m.parts || (opt.value === '4') !== (edited[2] === 4))
  $('itemDescription').value = m?.description || ''
  $('itemWeight').value = m?.grams ? m.grams / 1000 : ''
  $('basePrice').value = edited ? (variantsOf(edited)[0]?.v.price ?? m.price).toFixed(2) : ''
  $('specRows').replaceChildren()
  $('partRows').replaceChildren()
  m?.specs.forEach(addSpecRow)
  m?.parts?.forEach(addPackRow)
  imageDraft = m?.images.slice() || []
  showPhotos()
  showKind()
  $('productError').textContent = $('photoError').textContent = $('lifeHint').textContent = ''
  $('saveProduct').textContent = edited ? 'Enregistrer' : 'Créer le brouillon'
  $('publishPanel').hidden = !edited
  $('productVariants').hidden = $('seeStock').hidden = !edited || !!m.parts
  if (edited) {
    $('seeStock').href = '#stock/' + edited[6]
    renderPublication()
    if (!m.parts) renderVariants()
  }
  dirty = false
  $('editorTitle').focus({ preventScroll: true })
}
$('productForm').oninput = () => {
  dirty = true
}
$('productForm').onsubmit = (e) => {
  e.preventDefault()
  if (photoBusy) return
  const fail = (message) => {
    $('productError').textContent = message
  }
  const name = $('productName').value.trim(),
    type = Number($('productType').value),
    pack = type === 6
  if (!name) return fail('Indiquez un nom de produit.')
  if ([...catalog.keys()].some((p) => p !== edited && normalizedLabel(p[0]) === normalizedLabel(name)))
    return fail('Ce produit existe déjà. Ouvrez sa fiche pour lui ajouter une option.')
  const specs = [...$('specRows').children].map((row) => [
    row.firstChild.value.trim(),
    row.children[1].value.trim(),
  ])
  if (specs.some((pair) => pair.some((v) => !v)))
    return fail('Complétez les caractéristiques ou retirez les lignes vides.')
  const parts = pack ? packDraft() : null
  if (
    pack &&
    (!parts.length ||
      parts.some((x) => !x.group) ||
      new Set(parts.map((x) => x.group)).size !== parts.length)
  )
    return fail('Vérifiez les composants du pack et leurs quantités.')
  const grams = pack ? null : Math.round(Number($('itemWeight').value) * 1000)
  const state = catalog.get(edited)?.state || 'draft'
  if (state === 'live' && pack && parts.some((x) => !catalog.get(x.group.p).grams))
    return fail('Renseignez le poids de chaque composant du pack.')
  if (!pack && !grams && edited && groupsFor(edited).some((g) => packUsers(g).length))
    return fail('Le poids est utilisé par un pack.')
  if (state === 'live' && !pack && !grams) return fail('Indiquez le poids du produit publié.')
  const price = $('basePrice').disabled
    ? Math.min(...variantsOf(edited).map((g) => g.v.price))
    : Number($('basePrice').value)
  const p = edited || [name, '', type, price, 0, false, 'custom' + ++productSequence, false, pack]
  p[0] = name
  p[1] = pack ? 'Pack' : productTypes[type - 1]
  p[2] = type
  p[3] = price
  if (!edited && !pack) {
    const v = { id: 'base', name: 'Configuration standard', price, stock: 0 }
    inventory.unshift({ p, v, key: p[6] + '-base', units: [], bulk: type === 4, name })
  }
  if (!pack) {
    const groups = variantsOf(p)
    if (groups.length === 1) groups[0].v.price = price
    for (const g of groupsFor(p))
      g.name = name + (g.v.name === 'Configuration standard' ? '' : ' · ' + g.v.name)
  }
  const removed = (catalog.get(p)?.images || []).filter((img) => !imageDraft.includes(img))
  catalog.set(p, {
    state,
    price,
    parts,
    grams,
    tags: [...$('extraCategories').querySelectorAll(':checked')].map((x) => x.value),
    summary: $('shortDescription').value.trim(),
    memo: $('productMemo').value.trim(),
    featured: $('featuredItem').checked,
    description: $('itemDescription').value.trim(),
    images: imageDraft.slice(),
    specs,
  })
  removed.forEach(releasePhoto)
  dirty = false
  if (!edited) {
    publicationFilter = 'all'
    $('findProduct').value = ''
    location.hash = 'produits/' + p[6]
  } else {
    openProductAdmin(p[6])
    notifySaved('Fiche enregistrée.')
  }
}
function renderPublication() {
  const m = catalog.get(edited),
    archived = m.state === 'archived'
  $('publicationState').className = 'pub ' + m.state
  $('publicationState').textContent = publication[m.state]
  $('publishProduct').hidden = archived
  $('publishProduct').textContent = m.state === 'live' ? 'Dépublier' : 'Publier'
  $('archiveProduct').textContent = archived ? 'Restaurer en brouillon' : 'Archiver'
  $('deleteProduct').hidden = m.state === 'live'
}
function cleanEditor() {
  if (photoBusy) return false
  if (!dirty) return true
  $('lifeHint').textContent = 'Enregistrez d’abord les modifications de la fiche.'
  $('lifeHint').scrollIntoView?.({ block: 'center' })
  return false
}
function actionDialog(title, note, confirm, fn) {
  $('dialogTitle').textContent = title
  $('dialogNote').textContent = note
  $('dialogFields').replaceChildren()
  $('dialogError').textContent = ''
  $('applyAction').textContent = confirm
  commitAction = fn
  $('variantDialog').showModal()
}
$('abortAction').onclick = () => $('variantDialog').close()
$('variantAction').onsubmit = (e) => {
  e.preventDefault()
  const error = commitAction()
  if (error) {
    $('dialogError').textContent = error
    return
  }
  $('variantDialog').close()
}
function linked(g) {
  return (
    g.units.some((u) => u.ref || u.exit) ||
    records.some((o) => o.lines.some((x) => x.product === g.p[6] && x.variant === g.v.id))
  )
}
$('publishProduct').onclick = () => {
  if (!cleanEditor()) return
  const m = catalog.get(edited)
  if (m.state === 'draft' && (m.parts ? m.parts.some((x) => !catalog.get(x.group.p).grams) : !m.grams)) {
    $('lifeHint').textContent = 'Renseignez le poids de chaque produit avant publication.'
    return
  }
  m.state = m.state === 'live' ? 'draft' : 'live'
  $('lifeHint').textContent = ''
  renderPublication()
}
function usedByPack() {
  const packs = [...new Set(groupsFor(edited).flatMap(packUsers))]
  if (!packs.length) return false
  $('lifeHint').textContent = 'Retirez d’abord ce produit des packs suivants · ' + packs.join(', ')
  return true
}
$('archiveProduct').onclick = () => {
  if (!cleanEditor()) return
  const m = catalog.get(edited)
  if (m.state === 'archived') {
    m.state = 'draft'
    renderPublication()
    return
  }
  if (usedByPack()) return
  actionDialog(
    'Archiver ce produit ?',
    edited[0] + ' sera retiré de la vente. Le stock et les commandes seront conservés.',
    'Archiver',
    () => {
      m.state = 'archived'
      openProductAdmin(edited[6])
    },
  )
}
$('deleteProduct').onclick = () => {
  if (!cleanEditor() || usedByPack()) return
  const groups = groupsFor(edited)
  if (
    groups.some((g) => g.units.length) ||
    records.some((o) => o.lines.some((x) => x.product === edited[6]))
  ) {
    $('lifeHint').textContent =
      'Ce produit contient des exemplaires ou figure dans des commandes. Conservez-le en archive.'
    return
  }
  actionDialog(
    'Supprimer ce produit ?',
    edited[0] + ' sera supprimé définitivement.',
    'Supprimer',
    () => {
      for (const g of groups) inventory.splice(inventory.indexOf(g), 1)
      productAxes.delete(edited)
      catalog.get(edited).images.forEach(releasePhoto)
      catalog.delete(edited)
      location.hash = 'produits'
    },
  )
}
function editVariant(g) {
  if (!cleanEditor()) return
  const name = field('Nom', g.v.name),
    price = field('Prix', g.v.price.toFixed(2), 'number')
  name.maxLength = Math.max(120, g.v.name.length)
  actionDialog(
    'Modifier la configuration',
    'Les commandes existantes conservent leur prix.',
    'Enregistrer',
    () => {
      const label = name.value.trim()
      if (
        !label ||
        groupsFor(edited).some((v) => v !== g && normalizedLabel(v.v.name) === normalizedLabel(label))
      )
        return 'Ce nom est vide ou déjà utilisé.'
      g.v.name = label
      g.v.price = Number(price.value)
      g.name = edited[0] + ' · ' + label
      renderVariants()
    },
  )
  for (const [label, input] of [
    ['Nom', name],
    ['Prix final (CHF)', price],
  ]) {
    const box = makeText('label', label, 'wide')
    box.append(input)
    $('dialogFields').append(box)
  }
}
function removeVariant(g) {
  if (!cleanEditor()) return
  const packs = packUsers(g)
  if (packs.length) {
    $('variantNotice').textContent =
      'Configuration utilisée dans le pack ' +
      packs.join(', ') +
      '. Modifiez sa composition avant de continuer.'
    return
  }
  const targets = variantsOf(edited).filter((x) => x !== g)
  if (!targets.length) {
    $('variantNotice').textContent = 'Conservez une configuration ou archivez le produit.'
    return
  }
  const archive = linked(g),
    move = g.units.filter((u) => !u.ref && !u.exit)
  const select = document.createElement('select')
  select.required = true
  select.setAttribute('aria-label', 'Configuration de destination')
  select.add(new Option('Choisissez la configuration de destination', ''))
  targets.forEach((t) => select.add(new Option(t.v.name, t.key)))
  const note =
    (archive ? 'L’historique et les exemplaires attribués sont conservés. ' : '') +
    (move.length
      ? 'Transférez les exemplaires libres et à vérifier (' +
        move.length +
        ') après avoir vérifié leur configuration physique.'
      : 'Cette action concerne uniquement ' + g.v.name + '.')
  actionDialog(
    (archive ? 'Archiver' : 'Supprimer') + ' cette configuration ?',
    note,
    archive ? 'Archiver' : 'Supprimer',
    () => {
      if (move.length) {
        const target = targets.find((t) => t.key === select.value)
        if (!target) return 'Sélectionnez une configuration.'
        for (const u of move) noteMovement(target, u, 'Transfert', 'Depuis ' + g.name)
        target.units.push(...move)
        g.units = g.units.filter((u) => u.ref || u.exit)
      }
      if (archive) g.archived = true
      else inventory.splice(inventory.indexOf(g), 1)
      renderVariants()
    },
  )
  if (move.length) $('dialogFields').append(select)
}
function renderVariants() {
  const list = $('variantRows')
  list.replaceChildren()
  const groups = variantsOf(edited)
  currentStock = groups[0]
  $('basePrice').value = currentStock.v.price.toFixed(2)
  showKind()
  $('variantNotice').textContent = ''
  $('optionForm').hidden = $('groupForm').hidden = true
  for (const g of groupsFor(edited)) {
    const row = makeText('div', '', 'variant-row')
    const title = makeText('div', '')
    const url = makeText('a', g.archived ? 'Archivée · Historique' : countsFor(g).free + ' en stock')
    url.href = '#stock/' + g.key
    title.append(makeText('b', g.v.name), url)
    row.append(title, makeText('strong', format(g.v.price)))
    const buttons = makeText('div', '', 'row-buttons')
    if (g.archived)
      buttons.append(
        actionButton('Restaurer', () => {
          if (!cleanEditor()) return
          if (groups.some((x) => normalizedLabel(x.v.name) === normalizedLabel(g.v.name))) {
            $('variantNotice').textContent = 'Ce nom est déjà utilisé.'
            return
          }
          g.archived = false
          renderVariants()
        }),
      )
    else {
      buttons.append(actionButton('Modifier', () => editVariant(g)))
      if (groups.length > 1)
        buttons.append(actionButton(linked(g) ? 'Archiver' : 'Supprimer', () => removeVariant(g)))
    }
    row.append(buttons)
    list.append(row)
  }
}
for (const id of ['newGroup', 'newOption']) {
  const open = $(id).onclick
  $(id).onclick = () => {
    if (cleanEditor()) open()
  }
}
