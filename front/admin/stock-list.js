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
