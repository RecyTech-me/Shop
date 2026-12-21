function tagEditor(list, options, groups) {
  const units = groups
    .flatMap((g) => g.units.map((u) => ({ ...u, group: g })))
    .sort((a, b) => a.id - b.id)
  if (!units.length) return
  const shared = groups.some((g) => g.pool)
  const panel = el('section', '', 'co-panel tag-panel')
  const form = el('form')
  form.id = 'tagAssignments'
  form.autocomplete = 'off'
  panel.append(el('h2', 'Service Tags et configurations'))
  if (shared)
    panel.append(
      el(
        'p',
        'Vérifiez les Service Tags et les configurations proposés. Vous pouvez les corriger ici. Le stock reste inchangé jusqu’à la validation de la répartition.',
      ),
    )
  if (shared && units.some((u) => u.ref && u.group.pool)) {
    panel.append(
      el('p', 'Une commande utilise le stock partagé. Vérifiez la réservation avant la répartition.'),
    )
    list.append(panel)
    return
  }
  const suggestions = el('datalist')
  suggestions.id = 'legacyTags'
  for (const { tag } of options.suggestions) suggestions.append(new Option('', tag))
  const remaining = el('div', '', 'tag-alternatives')
  const candidates = options.suggestions.filter((s) => !s.offsite)
  let nextCandidate = 0
  const targets = groups.filter((g) => g.id !== options.sold)
  const short = (g) =>
    g.label
      .split(' · ')
      .map((s) => s.replace(/^[^:]+:\s*/, ''))
      .join(' · ') +
    ' · ' +
    money(g.cents)
  const inputs = []
  const summary = el('div', '', 'tag-summary')
  const status = el('p', '', 'tag-note')
  status.setAttribute('role', 'status')
  const save = el(
    'button',
    shared ? 'Valider la répartition' : 'Enregistrer les attributions',
    'basket-save',
  )
  save.type = 'button'
  save.onclick = () => form.requestSubmit()
  const counters = targets.map((g) => {
    const line = el('div'),
      count = el('b')
    line.append(el('span', short(g)), count)
    summary.append(line)
    return { g, count }
  })
  function preview() {
    const tags = inputs.map((r) => r.tag.value.trim().toUpperCase())
    remaining.replaceChildren()
    const unused = options.suggestions.filter((s) => !tags.includes(s.tag))
    if (unused.length) {
      remaining.append(el('strong', 'Autres tags des anciennes notes'))
      for (const candidate of unused) {
        const g = targets.find((g) => g.id === candidate.variant)
        if (g)
          remaining.append(
            el(
              'p',
              candidate.tag +
                ' · ' +
                short(g) +
                (candidate.offsite ? ' · Signalé hors site' : '') +
                (candidate.checkSale ? ' · Vente à vérifier' : ''),
            ),
          )
      }
    }
    let complete = 0,
      changed = false
    const counts = new Map()
    for (const { u, tag, select } of inputs) {
      const key = tag.value.trim().toUpperCase()
      const duplicate = key && tags.indexOf(key) !== tags.lastIndexOf(key)
      tag.setCustomValidity(duplicate ? 'Ce Service Tag est déjà utilisé.' : '')
      if (!tag.validity.valid || !select.value) continue
      complete++
      const id = Number(select.value)
      if (u.kind !== 'serial' || id !== u.variant || u.group.pool) changed = true
      if (!u.blocked) counts.set(id, (counts.get(id) || 0) + 1)
    }
    for (const { g, count } of counters) count.textContent = counts.get(g.id) || 0
    status.textContent =
      complete +
      ' / ' +
      inputs.length +
      ' renseignés' +
      (tags.some((t, i) => t && tags.indexOf(t) !== i) ? ' · Service Tag en double' : '')
    save.disabled = !changed || complete !== inputs.length
  }
  form.append(suggestions)
  for (const u of units) {
    const row = el('div', '', 'tag-row')
    if (u.ref) {
      row.append(el('strong', u.identifier), el('span', 'Réservé · ' + u.ref))
    } else {
      const tag = el('input')
      tag.required = true
      tag.spellcheck = false
      tag.placeholder = '7 caractères'
      if (u.kind === 'serial') {
        tag.value = u.identifier
        tag.readOnly = true
      } else {
        tag.setAttribute('list', suggestions.id)
        tag.pattern = '[A-Za-z0-9]{7}'
        tag.title = '7 lettres ou chiffres'
      }
      const label = el('label', 'Service Tag ' + (inputs.length + 1) + (u.blocked ? ' · bloqué' : ''))
      label.append(tag)
      const field = el(
        'label',
        targets.every(
          (g) =>
            g.label.startsWith('État : ') &&
            g.label.includes('Santé de la batterie : ') &&
            g.label.includes('Stockage : '),
        )
          ? 'État · Batterie · Stockage · Prix'
          : 'Configuration · Prix',
      )
      const select = el('select')
      select.required = true
      select.add(new Option('Choisir la configuration', ''))
      for (const g of targets) select.add(new Option(short(g), g.id))
      if (!u.group.pool && u.variant !== options.sold) select.value = String(u.variant)
      if (u.group.pool) {
        const hint = el('small', '', 'tag-note')
        const historicalMatch = () =>
          options.suggestions.find((s) => s.tag === tag.value.trim().toUpperCase())
        const showHint = () => {
          const match = historicalMatch()
          hint.classList.toggle('tag-warning', !!(match?.checkSale || match?.offsite))
          hint.textContent = match?.offsite
            ? 'Signalé hors site dans les notes. Vérifiez sa présence.'
            : match?.checkSale
              ? 'Une vente sans Service Tag correspond à cette configuration. Vérifiez cet appareil.'
              : match && select.value === String(match.variant)
                ? 'D’après les anciennes notes'
                : ''
        }
        tag.oninput = () => {
          const match = historicalMatch()
          if (match) select.value = String(match.variant)
          showHint()
        }
        select.onchange = showHint
        if (u.kind === 'internal' && !u.blocked && u.identifier.startsWith('PROV-')) {
          tag.value = candidates[nextCandidate++]?.tag || ''
        }
        tag.oninput()
        field.append(select, hint)
      } else field.append(select)
      row.append(label, field)
      inputs.push({ u, tag, select })
    }
    form.append(row)
  }
  form.append(remaining, el('h3', 'Disponibles après validation'), summary)
  if (options.sold)
    form.append(
      el('p', 'La configuration vendue en mauvais état (20 CHF) reste hors stock.', 'tag-note'),
    )
  form.append(status, save)
  form.oninput = preview
  form.onchange = preview
  form.onsubmit = (e) => {
    e.preventDefault()
    preview()
    if (save.disabled) return
    const assignments = inputs.map(({ u, tag, select }) => ({
      unit: u.id,
      tag: tag.value,
      variant: Number(select.value),
    }))
    api('stock', {
      action: 'assign-tags',
      product: options.product,
      revision: options.revision,
      assignments,
    })
  }
  panel.append(form)
  list.append(panel)
  preview()
}
