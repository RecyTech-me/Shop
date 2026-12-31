function packEditor(parent, item) {
  const rows = el('div')
  function add(c) {
    const row = el('div', '', 'co-fields pack-row'),
      select = el('select'),
      qty = Object.assign(el('input'), {
        type: 'number',
        required: true,
        min: 1,
        max: 99,
        value: c?.qty || 1,
      })
    select.add(new Option('Choisir un composant', ''))
    select.required = true
    for (const g of data.stock) select.add(new Option(g.name + ' · ' + g.label, g.id))
    select.value = c?.part || ''
    for (const [text, input] of [
      ['Composant', select],
      ['Quantité', qty],
    ]) {
      const label = el('label', text)
      label.append(input)
      row.append(label)
    }
    row.append(button('Retirer', () => row.remove()))
    row.readComponent = () => ({ part: Number(select.value), qty: qty.valueAsNumber })
    rows.append(row)
  }
  for (const c of item?.parts || [null]) add(c)
  parent.append(
    el('h2', 'Composition du pack'),
    rows,
    button('Ajouter un composant', () => add()),
  )
  return () => [...rows.children].map((r) => r.readComponent())
}

async function changeProduct(item, action, question, variant) {
  const label = { archive: 'Archiver', restore: 'Restaurer', delete: 'Supprimer' }
  if (await askDecision(question, label[action], {
    message: formDirty ? 'Les modifications non enregistrées seront perdues.' : '',
    danger: action === 'delete',
  }))
    api('lifecycle', { action, id: item.id, revision: item.revision, variant })
}

function galleryEditor(thumbs, item) {
  const positions = (item?.gallery || []).map((r) => r.position)
  function render() {
    thumbs.replaceChildren()
    positions.forEach((id, i) => {
      const src = '/api/admin/photos/' + item.id + '/' + id,
        frame = el('div'),
        link = Object.assign(el('a'), { href: src, target: '_blank', rel: 'noopener' })
      link.append(Object.assign(el('img'), { src, alt: 'Photo ' + (i + 1) }))
      frame.append(
        link,
        Object.assign(el('a', 'Télécharger', 'pref-link'), {
          href: src,
          download: item.slug + '-' + (i + 1),
        }),
      )
      function move(j) {
        positions.splice(j, 0, positions.splice(i, 1)[0])
        render()
      }
      const controls = el('div', '', 'photo-move')
      for (const [delta, arrow, label] of [
        [-1, '↑', 'Monter'],
        [1, '↓', 'Descendre'],
      ]) {
        const b = button(arrow, () => move(i + delta))
        b.disabled = i + delta < 0 || i + delta >= positions.length
        b.setAttribute('aria-label', label + ' la photo ' + (i + 1))
        controls.append(b)
      }
      frame.append(controls)
      frame.append(
        button('Retirer', () => {
          positions.splice(i, 1)
          render()
        }),
      )
      thumbs.append(frame)
    })
  }
  render()
  return positions
}
$('newProduct').after(
  Object.assign(el('a', '+ Créer un pack', 'basket-save pack-link'), { href: '#produits/nouveau-pack' }),
)
