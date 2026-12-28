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
for (const menu of document.querySelectorAll('#inventory .stock-menu')) bindActionMenu(menu)

function bindActionMenu(menu, signal) {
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
      if (e.target.closest('button, a')) closeStockMenu(true)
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
  }, { signal })
  window.addEventListener('hashchange', () => closeStockMenu(), { signal })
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
