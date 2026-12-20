const grid = $('products')
const cards = [...grid.querySelectorAll('.product')].map((node, index) => {
  const img = node.querySelector('img')
  function fallback() {
    img.onerror = null
    img.src = '/static/images/recytech-logo.svg'
  }
  img.onerror = fallback
  if (img.complete && !img.naturalWidth) fallback()
  const name = node.querySelector('.title').textContent
  const cats = JSON.parse(node.dataset.cats)
  return {
    node,
    index,
    name,
    cats,
    prices: JSON.parse(node.dataset.prices),
    search: normalizeText([name, ...cats, node.dataset.search].join(' ')),
  }
})
let active = ''
const categories = [...new Set(cards.flatMap((c) => c.cats))].sort((a, b) => a.localeCompare(b, 'fr'))
const icons = new Map([
  ['Laptop', 'laptop'],
  ['Ordinateur fixe', 'tower'],
  ['Écran', 'screen'],
  ['Périphérique', 'mouse'],
  ['Vidéoprojecteur', 'projector'],
])
for (const cat of ['', ...categories]) {
  const button = document.createElement('button')
  button.className = 'chip'
  button.dataset.cat = cat
  button.innerHTML = svg(icons.get(cat) || 'grid') + escapeHTML(cat || 'Tous les produits')
  button.onclick = () => {
    active = cat
    render()
  }
  $('categoryNav').append(button)
}
function render() {
  const query = normalizeText($('searchInput').value)
  const min = $('minPrice').valueAsNumber
  const max = $('maxPrice').valueAsNumber
  const invalid = min < 0 || max < 0 || min > max
  $('priceError').textContent = invalid ? 'Vérifiez les limites de prix.' : ''
  for (const field of ['minPrice', 'maxPrice']) $(field).setAttribute('aria-invalid', String(invalid))
  $('filterButton').classList.toggle('has-filter', Number.isFinite(min) || Number.isFinite(max))
  for (const b of $('categoryNav').children) {
    b.classList.toggle('active', b.dataset.cat === active)
    b.setAttribute('aria-pressed', String(b.dataset.cat === active))
  }
  let count = 0
  for (const card of cards) {
    const matches = card.prices.filter((p) => invalid || (!(p / 100 < min) && !(p / 100 > max)))
    card.node.hidden =
      !matches.length || !card.search.includes(query) || !!(active && !card.cats.includes(active))
    if (card.node.hidden) continue
    count++
    card.low = Math.min(...matches)
    card.node.querySelector('.price').textContent = format(card.low / 100)
    card.node.querySelector('.from').hidden = card.low === Math.max(...matches)
  }
  const sort = $('sortOrderField').value
  const visible = cards.filter((c) => !c.node.hidden)
  visible.sort((a, b) =>
    sort === 'name'
      ? a.name.localeCompare(b.name, 'fr')
      : sort === 'priceUp'
        ? a.low - b.low
        : sort === 'priceDown'
          ? b.low - a.low
          : a.index - b.index,
  )
  for (const c of visible) grid.append(c.node)
  $('results').textContent = count + ' produit' + (count === 1 ? '' : 's')
  $('none').hidden = !!count
}
for (const id of ['searchInput', 'minPrice', 'maxPrice']) $(id).oninput = render
$('sortOrderField').onchange = render
$('filterButton').onclick = () =>
  $('filterButton').setAttribute('aria-expanded', String($('filterPanel').classList.toggle('open')))
$('reset').onclick = () => {
  $('minPrice').value = $('maxPrice').value = ''
  render()
}
render()
