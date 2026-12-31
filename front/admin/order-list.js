const sections = {
  all: 'Toutes',
  ready: 'À préparer',
  active: 'En cours',
  wait: 'Paiement en attente',
  failed: 'Paiement échoué',
  issue: 'Remboursements',
  support: 'SAV',
  closed: 'Terminées',
  cancelled: 'Annulées',
}
let selection = 'all',
  pending = null
const brand = document.querySelector('header .brand')

const shortDate = new Intl.DateTimeFormat('fr-CH', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function stateOf(o) {
  if ((o.paymentCases || []).some((c) => ['refund-due','review'].includes(c.status))) return ['issue', 'Paiement à rapprocher']
  if (o.archived && o.stage === 3) return ['closed', 'Terminée']
  if (!o.cancelled && o.payment === 'due' && ['card', 'bitcoin'].includes(o.method))
    return ['wait', 'Paiement attendu']
  if (o.cancelled)
    return o.payment === 'paid'
      ? ['issue', 'Annulée']
      : ['cancelled', o.archivedAt ? 'Archivée' : 'Annulée']
  if (o.payment === 'failed') return ['failed', 'Paiement échoué']
  if (o.payment === 'due' && o.method === 'transfer') return ['wait', 'Virement attendu']
  if (o.requests.some(activeCase)) return ['support', pendingRefund(o) ? 'À rembourser' : 'Demande SAV']
  if (o.stage === 0) return ['ready', 'À préparer']
  if (o.stage === 1) return ['active', 'En préparation']
  if (o.stage === 2) return ['active', o.pickup ? 'Prête au retrait' : 'Expédiée']
  return ['closed', o.pickup ? 'Retirée' : 'Livrée']
}

function paymentOf(o) {
  if (pendingRefund(o)) return ['refund', 'À rembourser']
  if (recordedCents(o) && o.payment !== 'refunded') return ['refunded', 'Remboursé en partie']
  if (o.payment === 'refunded') return ['refunded', 'Remboursé']
  if (o.cancelled) return o.payment === 'paid' ? ['refund', 'À rembourser'] : ['cancelled', 'Annulé']
  if (o.payment === 'due') return ['due', o.method === 'cash' ? 'Au retrait' : 'En attente']
  return [o.payment, o.payment === 'paid' ? 'Payé' : 'Échoué']
}
const normalizeSearch = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
const pageSize = 20
let pageNumber = 1,
  sortField = 'date',
  direction = -1,
  listY = 0,
  lastOrder = ''
const sortButtons = document.querySelectorAll('[data-order-sort]')
const timestamp = (o) => o.dates[0] + 'T' + o.time

function compareOrders(a, b) {
  const recent = timestamp(b).localeCompare(timestamp(a))
  if (sortField === 'date') return -direction * recent
  return direction * (orderAmounts(a.method, a).total - orderAmounts(b.method, b).total) || recent
}

function refreshList() {
  pageNumber = 1
  drawOrders()
}
for (const button of sortButtons)
  button.onclick = () => {
    const field = button.dataset.orderSort
    direction = sortField === field ? -direction : field === 'amount' ? 1 : -1
    sortField = field
    refreshList()
  }

function turnPage(delta) {
  pageNumber += delta
  drawOrders()
  const first = $('orderRows').firstElementChild
  first?.focus({ preventScroll: true })
  $('orderRows').closest('.orders-table').scrollIntoView?.({ block: 'start' })
}
$('prevOrders').onclick = () => turnPage(-1)
$('nextOrders').onclick = () => turnPage(1)
$('orderRows').addEventListener('click', (e) => {
  const row = e.target.closest('a')
  if (row) {
    lastOrder = row.hash
    listY = window.scrollY
  }
})
const inOrderGroup = (o, k) =>
  k === 'all' ||
  (k === 'cancelled' && o.cancelled) ||
  (k === 'issue' && pendingRefund(o)) ||
  stateOf(o)[0] === k

function drawOrders() {
  const query = normalizeSearch($('findOrder').value)
  const matching = records.filter((o) =>
    normalizeSearch([o.ref, o.firstName, o.lastName, o.contactEmail].join(' ')).includes(query),
  )
  const subset = (k) => matching.filter((o) => inOrderGroup(o, k))
  for (const button of $('orderFilters').querySelectorAll('button')) {
    const k = button.dataset.group
    button.setAttribute('aria-pressed', String(selection === k))
    button.querySelector('span').textContent = subset(k).length
  }
  const result = subset(selection).sort(compareOrders)
  const pages = Math.max(1, Math.ceil(result.length / pageSize))
  pageNumber = Math.min(pages, Math.max(1, pageNumber))
  $('orderPages').hidden = pages === 1
  $('prevOrders').disabled = pageNumber === 1
  $('nextOrders').disabled = pageNumber === pages
  $('pageLabel').textContent = 'Page ' + pageNumber + ' sur ' + pages
  for (const button of sortButtons) {
    const active = button.dataset.orderSort === sortField
    const icon = button.querySelector('svg')
    icon.querySelector('use').setAttribute('href', active ? '#arrow' : '#sort')
    icon.style.transform = active ? (direction === 1 ? 'rotate(-90deg)' : 'rotate(90deg)') : ''
    button.setAttribute('aria-pressed', String(active))
    button.setAttribute(
      'aria-label',
      (button.dataset.orderSort === 'date' ? 'Date' : 'Montant') +
        (active ? (direction === 1 ? ', tri croissant' : ', tri décroissant') : ', trier'),
    )
  }
  $('orderRows').replaceChildren()
  for (const o of result.slice((pageNumber - 1) * pageSize, pageNumber * pageSize)) {
    const [key, status] = stateOf(o),
      [pay, label] = paymentOf(o)
    const row = document.createElement('a')
    row.href = o.archived ? '#archive/' + o.id : '#dossier/' + o.ref
    row.className = 'order-row'
    row.innerHTML =
      '<span><b class="ref"></b><small></small></span><span><b></b><small></small></span><span class="stage"></span><span class="money"><b></b><small></small></span><span><b></b></span><svg aria-hidden="true"><use href="#arrow"/></svg>'
    const [ref, client, stage, money, amount] = row.children
    ref.firstChild.textContent = o.ref
    ref.lastChild.textContent = shortDate.format(new Date(o.dates[0])) + ' · ' + o.time
    client.firstChild.textContent = o.firstName + ' ' + o.lastName
    client.lastChild.textContent = o.archived
      ? 'Historique'
      : o.immediate
        ? 'Sur place'
        : o.pickup
          ? 'Retrait sur rendez-vous'
          : 'Livraison · ' + o.town
    client.lastChild.className = 'destination'
    client.lastChild.insertAdjacentHTML(
      'afterbegin',
      '<svg aria-hidden="true" viewBox="0 0 24 24">' +
        (o.pickup
          ? '<path d="M4 11v10h16V11M2 9l3-6h14l3 6q-2 5-5 1-2 4-5 0-3 4-5 0-3 4-5-1ZM10 21v-6h4v6"/>'
          : '<use href="#truck"/>') +
        '</svg>',
    )
    stage.dataset.tone = o.payment === 'failed' || key === 'support' ? 'issue' : key
    stage.textContent = status
    money.dataset.pay = pay
    money.firstChild.textContent = label
    money.lastChild.textContent =
      o.immediate && o.method === 'cash' ? 'Espèces' : checkoutMethods[o.method]
    amount.firstChild.textContent = format(orderAmounts(o.method, o).total)
    $('orderRows').append(row)
  }
  $('noOrders').hidden = !!result.length
  $('orderCount').textContent =
    result.length +
    ' commande' +
    (result.length === 1 ? '' : 's') +
    (pages > 1 ? ', ' + $('pageLabel').textContent : '')
}
for (const [key, label] of Object.entries(sections)) {
  const button = document.createElement('button')
  button.dataset.group = key
  button.textContent = label + ' '
  button.append(document.createElement('span'))
  button.onclick = () => {
    selection = key
    refreshList()
  }
  $('orderFilters').append(button)
}
$('findOrder').addEventListener('input', refreshList)
$('clearOrders').onclick = () => {
  selection = 'all'
  $('findOrder').value = ''
  refreshList()
  $('findOrder').focus()
}
