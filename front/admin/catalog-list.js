function productList() {
  const term = normalizedLabel($('findProduct').value)
  const categoryId = $('connectedCategory')?.value
  const matches = [...catalog].filter(
    ([p, m]) =>
      (!categoryId ||
        Number(categoryId) === p[2] ||
        (categoryId.startsWith('tag/') && m.tags?.includes(categoryId.slice(4)))) &&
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
  if (k === 'archived' && $('connectedCategory')) btn.hidden = true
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
