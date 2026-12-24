// Named variant labels use "État : Bon · Batterie : Bonne". Keep opaque labels as a fallback.
function configurationAxes(variants) {
  if (variants.length < 2) return null
  const rows = variants.map((v) => {
    const row = new Map()
    if (v.name === 'Configuration standard') return row
    for (const part of v.name.split('·')) {
      const match = part.trim().match(/^([^:]+?)\s*:\s*(.+)$/)
      if (!match || row.has(match[1])) return null
      row.set(match[1], match[2])
    }
    return row
  })
  if (rows.some((r) => !r)) return null
  const keys = []
  for (const row of rows) for (const k of row.keys()) if (!keys.includes(k)) keys.push(k)
  if (keys.length < 2) return null
  const matrix = rows.map((row) => keys.map((k) => row.get(k) || 'Standard'))
  if (new Set(matrix.map((row) => JSON.stringify(row))).size !== rows.length) return null
  return { keys, matrix }
}

// Each choice only constrains the following fields. A previous selection can never
// trap a customer in a combination from which no single change is possible.
function configurationPicker(box, variants, current, available, choose) {
  const axes = connected && configurationAxes(variants)
  box.classList.toggle('configuration-fields', !!axes)
  if (!axes) return false
  box.replaceChildren()
  const { keys, matrix } = axes
  const fields = keys.map((key, i) => {
    const label = document.createElement('label')
    label.textContent = key
    const select = document.createElement('select')
    select.setAttribute('aria-label', key)
    for (const value of new Set(matrix.map((row) => row[i]))) select.add(new Option(value, value))
    label.append(select)
    box.append(label)
    select.onchange = () => refresh(i)
    return select
  })
  const result = document.createElement('small')
  result.setAttribute('role', 'status')
  box.append(result)
  function refresh(changed = -1) {
    let candidates = variants.map((v, i) => (available(v) ? i : -1)).filter((i) => i >= 0)
    const adjusted = []
    fields.forEach((select, i) => {
      const possible = new Set(candidates.map((index) => matrix[index][i]))
      const preferred = i === changed ? select.value : matrix[current][i]
      const value = possible.has(preferred) || !possible.size ? preferred : matrix[candidates[0]][i]
      if (value !== preferred) adjusted.push(keys[i] + ' → ' + value)
      for (const option of select.options) {
        option.disabled = !possible.has(option.value)
        option.textContent = option.value + (option.disabled ? ' — indisponible' : '')
      }
      select.value = value
      select.disabled = !possible.size
      candidates = candidates.filter((index) => matrix[index][i] === value)
    })
    current = candidates[0] ?? current
    box.dataset.variant = variants[current].id
    result.textContent = [
      ...(box.id === 'cartConfiguration' ? [format(variants[current].price) + ' / unité'] : []),
      ...adjusted,
    ].join(' · ')
    if (changed >= 0) choose?.(current)
  }
  refresh()
  return true
}

if (typeof module !== 'undefined') module.exports = { configurationAxes }
