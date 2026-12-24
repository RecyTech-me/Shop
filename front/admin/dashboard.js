function dashOrderFilter(key) {
  $('findOrder').value = ''
  selection = key
  pageNumber = 1
  listY = 0
  lastOrder = ''
  sortField = 'date'
  direction = -1
}
$('dashAll').onclick = () => dashOrderFilter('all')
$('dashStock').onclick = () => {
  stockFilter = 'all'
  stockY = 0
  $('stockQuery').value = ''
  $('stockCategory').value = ''
  $('stockCategory').dispatchEvent(new Event('change', { bubbles: true }))
}
$('dashCatalog').onclick = () => {
  $('findProduct').value = ''
  publicationFilter = 'live'
}
const dashCount = (n, singular, plural) => n + ' ' + (n === 1 ? singular : plural)

function drawDashboard() {
  const paid = records.filter((o) => o.payment === 'paid')
  const net = paid.reduce((sum, o) => sum + netReceived(o), 0)
  $('dashRevenue').textContent = format(net / 100)
  $('dashPaid').textContent = dashCount(paid.length, 'commande payée', 'commandes payées')
  const { available, cents } = warehouseTotals(inventory)
  $('dashValue').textContent = format(cents / 100)
  $('dashUnits').textContent = dashCount(available, 'article disponible', 'articles disponibles')
  const products = [...catalog.values()]
  $('dashPublished').textContent = products.filter((m) => m.state === 'live').length
  $('dashProducts').textContent = 'Sur ' + dashCount(products.length, 'fiche', 'fiches')
  $('dashCodes').textContent = campaigns.filter((c) => campaignState(c) === 'Actif').length
  $('dashCampaigns').textContent = 'Sur ' + dashCount(campaigns.length, 'code', 'codes')
  const work = $('dashWork')
  work.replaceChildren()
  for (const key of ['ready', 'active', 'wait', 'issue', 'support']) {
    const row = makeText('a', sections[key])
    row.href = '#commandes'
    row.dataset.filter = key
    row.append(makeText('b', records.filter((o) => inOrderGroup(o, key)).length))
    row.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
    row.onclick = () => dashOrderFilter(key)
    work.append(row)
  }
  const recent = $('dashRecent')
  recent.replaceChildren()
  for (const o of [...records].sort((a, b) => timestamp(b).localeCompare(timestamp(a))).slice(0, 5)) {
    const row = makeText('a', '')
    row.href = o.archived ? '#archive/' + o.id : '#dossier/' + o.ref
    const customer = makeText('span', ''),
      [key, label] = stateOf(o)
    customer.append(
      makeText('b', [o.firstName, o.lastName].filter(Boolean).join(' ')),
      makeText('small', o.ref + ' · ' + shortDate.format(new Date(o.dates[0])) + ' · ' + o.time),
    )
    const status = makeText('span', label, 'stage')
    status.dataset.tone = ['failed', 'support'].includes(key) ? 'issue' : key
    row.append(customer, status, makeText('b', format(orderAmounts(o.method, o).total)))
    recent.append(row)
  }
  if (!recent.children.length) recent.append(makeText('p', 'Aucune commande pour le moment.'))
}
