// Accounting figures use recorded receipts. Never overwrite the total owed on the invoice.
function netReceived(o) {
  if (o.payment !== 'paid') return 0
  return (o.received ?? Math.round(orderAmounts(o.method, o).total * 100)) - recordedCents(o)
}

function itemsSubtotalCents(o) {
  if (o.subtotalCents != null) return o.subtotalCents
  return Math.round(orderAmounts(o.method, o).subtotal * 100)
}

function promoCodeOf(o) {
  return (typeof o.promo === 'string' ? o.promo : o.promo?.code || '').trim().toUpperCase()
}

function partnerCampaign(o) {
  if (o.partnerSnapshot) return o.partnerSnapshot
  const code = promoCodeOf(o)
  if (!code || typeof campaigns === 'undefined') return null
  return campaigns.find((c) => (c.code || '').trim().toUpperCase() === code) || null
}

function stripeFeeEstimated(o) {
  return o.payment === 'paid' && o.method === 'card' && o.stripeFeeCents == null && netReceived(o) > 0
}

function stripeFeeCents(o) {
  if (o.payment !== 'paid' || o.method !== 'card') return 0
  if (o.stripeFeeCents != null) return o.stripeFeeCents
  const gross = netReceived(o)
  return gross > 0 ? Math.round(gross * 0.029) + 30 : 0
}

function orderStatDate(o, mode) {
  return mode === 'paid' ? o.paidDay || o.dates[0] : o.dates[0]
}

function partnerCommissionCents(o) {
  if (o.payment !== 'paid' || o.cancelled) return 0
  const camp = partnerCampaign(o)
  if (!camp?.commission) return 0
  return Math.round(itemsSubtotalCents(o) * (camp.commission / 10000))
}

function accountingNetCents(o) {
  return netReceived(o) - stripeFeeCents(o) - partnerCommissionCents(o)
}
const methodName = (key) => (key === 'cash' ? 'Espèces' : checkoutMethods[key] || 'Manuel')
const deliveryName = (o) =>
  o.archived ? 'Historique' : o.immediate ? 'Sur place' : o.pickup ? 'Retrait' : 'Livraison'
let filteredSales = []

function statsBlock(title, rows, wide = false) {
  const section = makeText('section', '', wide ? 'co-panel wide' : 'co-panel')
  section.append(makeText('h2', title))
  for (const [name, value, emphasis] of rows) {
    const row = makeText('div', '', emphasis ? 'stats-row stats-row-total' : 'stats-row')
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
    map.set(key, (map.get(key) || 0) + (amount ? accountingNetCents(item) : 1))
  }
  return [...map].map(([k, v]) => [k, amount ? format(v / 100) : v])
}

function drawStats() {
  const period = $('statsPeriod').value,
    method = $('statsMethod').value,
    dateMode = $('statsDateMode')?.value || 'order'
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
  filteredSales = records.filter((o) => {
    if (method && o.method !== method) return false
    if (dateMode === 'paid' && o.payment !== 'paid') return false
    const d = orderStatDate(o, dateMode)
    return (!from || d >= from) && (!to || d <= to)
  })
  $('statsExport').disabled = !filteredSales.length
  $('statsPanels').replaceChildren()
  $('statsCount').textContent = invalid
    ? 'La date de fin précède la date de début.'
    : dashCount(filteredSales.length, 'commande', 'commandes') +
      (dateMode === 'paid' ? ' · Par date d’encaissement' : ' · Par date de commande')
  if (!filteredSales.length) return
  const paid = filteredSales.filter((o) => o.payment === 'paid')
  const grossItems = paid.reduce((s, o) => s + itemsSubtotalCents(o), 0)
  const received = paid.reduce((s, o) => s + netReceived(o), 0)
  const fees = paid.reduce((s, o) => s + stripeFeeCents(o), 0)
  const cardPaid = paid.filter((o) => o.method === 'card' && netReceived(o) > 0)
  const exactCount = cardPaid.filter((o) => o.stripeFeeCents != null).length
  const estCount = cardPaid.length - exactCount
  const feeLabel =
    !cardPaid.length || !estCount
      ? 'Frais Stripe (réels)'
      : exactCount
        ? 'Frais Stripe (réels + estimés)'
        : 'Frais Stripe estimés (2,9 % + 0.30)'
  const commissions = paid.reduce((s, o) => s + partnerCommissionCents(o), 0)
  const net = received - fees - commissions
  statsBlock('Synthèse comptable', [
    ['Chiffre d’affaires brut (articles)', format(grossItems / 100)],
    ['Encaissé clients', format(received / 100)],
    [feeLabel, fees ? '−' + format(fees / 100) : format(0)],
    ['Commissions partenaires', commissions ? '−' + format(commissions / 100) : format(0)],
    ['Montant net comptable', format(net / 100), true],
    ['Commandes payées', paid.length],
    ['Panier moyen (encaissé)', paid.length ? format(received / paid.length / 100) : '—'],
  ])
  const paymentCases = filteredSales.flatMap((o) => o.paymentCases || [])
  if (paymentCases.length) statsBlock('Rapprochements et remboursements externes', [
    ['Remboursements enregistrés (hors chiffre d’affaires net)', format(paymentCases.filter((c) => c.status === 'refunded').reduce((n,c) => n + c.cents,0) / 100)],
    ['Remboursements connus à traiter', format(paymentCases.filter((c) => c.status === 'refund-due').reduce((n,c) => n + c.cents,0) / 100)],
    ['Paiements à rapprocher', paymentCases.filter((c) => c.status === 'review').length],
  ])
  statsBlock(
    'Montant net par moyen',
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
  const byPartner = new Map()
  for (const o of paid) {
    const comm = partnerCommissionCents(o)
    if (!comm) continue
    const label = partnerCampaign(o)?.partner || promoCodeOf(o)
    byPartner.set(label, (byPartner.get(label) || 0) + comm)
  }
  if (byPartner.size) {
    statsBlock(
      'Commissions par partenaire',
      [...byPartner].sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, format(v / 100)]),
    )
  }
  if (paid.length) {
    const ledgerPanel = makeText('section', '', 'co-panel wide stats-ledger-panel')
    ledgerPanel.append(makeText('h2', 'Détail comptable par commande'))
    const table = makeText('div', '', 'orders-table stats-ledger')
    const head = makeText('div', '', 'ledger-row ledger-head')
    for (const col of ['Date', 'Commande', 'Paiement', 'Encaissé', 'Frais Stripe', 'Commission', 'Net'])
      head.append(makeText('span', col))
    table.append(head)
    const sorted = [...paid].sort((a, b) =>
      orderStatDate(b, dateMode).localeCompare(orderStatDate(a, dateMode)),
    )
    for (const o of sorted) {
      const row = makeText('div', '', 'ledger-row')
      const dateStr = orderStatDate(o, dateMode).split('-').reverse().join('.')
      const refLink = makeText('a', o.ref, 'ledger-ref')
      refLink.href = '#dossier/' + o.ref
      const fee = stripeFeeCents(o)
      const comm = partnerCommissionCents(o)
      const rcpt = netReceived(o)
      const netVal = rcpt - fee - comm
      const numCell = (val, mobileLabel) => {
        const span = makeText('span', '', 'ledger-num')
        span.append(makeText('b', val), makeText('small', mobileLabel))
        return span
      }
      row.append(
        makeText('span', dateStr, 'ledger-date'),
        refLink,
        makeText('span', methodName(o.method), 'ledger-method'),
        numCell(format(rcpt / 100), 'Encaissé'),
        numCell(
          fee ? '−' + format(fee / 100) + (stripeFeeEstimated(o) ? ' (est.)' : '') : '—',
          'Stripe',
        ),
        numCell(comm ? '−' + format(comm / 100) : '—', 'Comm.'),
        numCell(format(netVal / 100), 'Net'),
      )
      table.append(row)
    }
    ledgerPanel.append(table)
    $('statsPanels').append(ledgerPanel)
  }
}
$('statsForm').onchange = () => drawStats()
$('statsForm').onsubmit = (e) => {
  e.preventDefault()
  drawStats()
}
$('statsExport').onclick = () =>
  csvFile('commandes', [
    [
      'Commande',
      'Date de commande',
      'Date d’encaissement',
      'Statut',
      'Remise',
      'Paiement',
      'État du paiement',
      'Total articles CHF',
      'Total facturé CHF',
      'Encaissé CHF',
      'Frais Stripe CHF',
      'Frais Stripe source',
      'Partenaire',
      'Commission CHF',
      'Net comptable CHF',
      'Remboursements externes enregistrés CHF',
      'Rapprochements ouverts',
    ],
    ...filteredSales.map((o) => [
      o.ref,
      o.dates[0],
      o.payment === 'paid' ? o.paidDay || o.dates[0] : '',
      stateOf(o)[1],
      deliveryName(o),
      methodName(o.method),
      paymentOf(o)[1],
      (itemsSubtotalCents(o) / 100).toFixed(2),
      orderAmounts(o.method, o).total.toFixed(2),
      (netReceived(o) / 100).toFixed(2),
      (stripeFeeCents(o) / 100).toFixed(2),
      stripeFeeCents(o) ? (stripeFeeEstimated(o) ? 'estimé' : 'réel') : '',
      partnerCampaign(o)?.partner || '',
      (partnerCommissionCents(o) / 100).toFixed(2),
      (accountingNetCents(o) / 100).toFixed(2),
      ((o.paymentCases || []).filter((c) => c.status === 'refunded').reduce((n,c) => n+c.cents,0)/100).toFixed(2),
      (o.paymentCases || []).filter((c) => ['review','refund-due'].includes(c.status)).length,
    ]),
  ])
