// Accounting figures use recorded receipts. Never overwrite the total owed on the invoice.
function netReceived(o) {
  if (o.payment !== 'paid') return 0
  return (o.received ?? Math.round(orderAmounts(o.method, o).total * 100)) - recordedCents(o)
}
const methodName = (key) => (key === 'cash' ? 'Espèces' : checkoutMethods[key])
const deliveryName = (o) =>
  o.archived ? 'Historique' : o.immediate ? 'Sur place' : o.pickup ? 'Retrait' : 'Livraison'
let filteredSales = []
function statsBlock(title, rows) {
  const section = makeText('section', '', 'co-panel')
  section.append(makeText('h2', title))
  for (const [name, value] of rows) {
    const row = makeText('div', '', 'stats-row')
    row.append(makeText('span', name), makeText('b', value))
    section.append(row)
  }
  if (!rows.length) section.append(makeText('p', 'Aucune vente sur cette période.'))
  $('statsPanels').append(section)
}
function distribution(items, group, amount = false) {
  const map = new Map()
  for (const item of items) {
    const key = group(item)
    map.set(key, (map.get(key) || 0) + (amount ? netReceived(item) : 1))
  }
  return [...map].map(([k, v]) => [k, amount ? format(v / 100) : v])
}
function drawStats() {
  const period = $('statsPeriod').value,
    method = $('statsMethod').value
  const custom = period === 'custom',
    today = todayCH()
  for (const id of ['statsFrom', 'statsTo']) $(id).parentElement.hidden = !custom
  let from = custom ? $('statsFrom').value : '',
    to = custom ? $('statsTo').value : today
  if (!custom && period !== 'all') {
    const d = new Date(today)
    d.setUTCDate(d.getUTCDate() - Number(period) + 1)
    from = d.toISOString().slice(0, 10)
  }
  const invalid = !!(from && to && from > to)
  filteredSales = records.filter(
    (o) =>
      (!method || o.method === method) && (!from || o.dates[0] >= from) && (!to || o.dates[0] <= to),
  )
  $('statsExport').disabled = !filteredSales.length
  $('statsPanels').replaceChildren()
  $('statsCount').textContent = invalid
    ? 'La date de fin précède la date de début.'
    : dashCount(filteredSales.length, 'commande', 'commandes') + ' · Par date de commande'
  if (!filteredSales.length) return
  const paid = filteredSales.filter((o) => o.payment === 'paid')
  const net = paid.reduce((s, o) => s + netReceived(o), 0)
  statsBlock('Encaissements nets', [
    ['Total', format(net / 100)],
    ['Commandes payées', paid.length],
    ['Panier moyen', paid.length ? format(net / paid.length / 100) : '—'],
  ])
  statsBlock(
    'Encaissements par moyen',
    distribution(paid, (o) => methodName(o.method), true),
  )
  statsBlock(
    'Statuts des commandes',
    distribution(filteredSales, (o) => stateOf(o)[1]),
  )
  statsBlock('Modes de remise', distribution(filteredSales, deliveryName))
  const units = new Map()
  for (const o of paid)
    if (!o.cancelled) for (const x of o.lines) units.set(x.name, (units.get(x.name) || 0) + x.quantity)
  statsBlock('Meilleures ventes en unités', [...units].sort((a, b) => b[1] - a[1]).slice(0, 10))
}
$('statsForm').onchange = drawStats
$('statsForm').onsubmit = (e) => {
  e.preventDefault()
  drawStats()
}
$('statsExport').onclick = () =>
  csvFile('commandes', [
    [
      'Commande',
      'Date',
      'Statut',
      'Remise',
      'Paiement',
      'État du paiement',
      'Total CHF',
      'Encaissé net CHF',
    ],
    ...filteredSales.map((o) => [
      o.ref,
      o.dates[0],
      stateOf(o)[1],
      deliveryName(o),
      methodName(o.method),
      paymentOf(o)[1],
      orderAmounts(o.method, o).total.toFixed(2),
      (netReceived(o) / 100).toFixed(2),
    ]),
  ])
