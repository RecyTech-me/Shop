// Expand a named axis without creating physical inventory. Each existing row keeps
// its code, orders and units for the first value explicitly chosen by staff.
function optionGroup(config, variants, addVariant, tools) {
  const panel = el('div', '', 'co-panel'),
    fields = el('div', '', 'co-fields'),
    preview = el('div'),
    error = el('p')
  const name = Object.assign(el('input'), { placeholder: 'Stockage', maxLength: 40 })
  const values = Object.assign(el('input'), { placeholder: '128 Go, 256 Go, 512 Go' })
  for (const [text, input] of [
    ['Nom du groupe', name],
    ['Valeurs séparées par une virgule', values],
  ]) {
    const label = el('label', text, 'wide')
    label.append(input)
    fields.append(label)
  }
  const show = button('Voir les combinaisons', () => {
    error.textContent = ''
    preview.replaceChildren()
    const key = name.value.trim(),
      options = values.value.split(',').map((s) => s.trim())
    const rows = [...variants.children]
    if (
      !key ||
      /[·:]/.test(key) ||
      options.length < 2 ||
      new Set(options).size !== options.length ||
      options.some((x) => !x || x.includes('·'))
    ) {
      error.textContent = 'Indiquez un groupe et au moins deux valeurs distinctes.'
      return
    }
    if (rows.length * options.length > 50) {
      error.textContent = 'Maximum de 50 configurations.'
      return
    }
    const snapshot = rows.map((r) => r.readVariant())
    const proposals = []
    for (const [index, base] of snapshot.entries()) {
      const prefix = base.label.trim() === 'Configuration standard' ? '' : base.label.trim()
      if (
        !base.code.trim() ||
        !base.label.trim() ||
        !(base.cents > 0) ||
        prefix.split('·').some((s) => s.split(':')[0].trim().toLowerCase() === key.toLowerCase())
      ) {
        error.textContent = 'Complétez chaque configuration et choisissez un nouveau nom de groupe.'
        return
      }
      for (const [i, value] of options.entries()) {
        const label = [prefix, key + ' : ' + value].filter(Boolean).join(' · ')
        if (label.length > 100) {
          error.textContent = 'Une configuration dépasse 100 caractères.'
          return
        }
        proposals.push({
          index,
          reuse: i === 0,
          variant: {
            ...base,
            label,
            code: i ? 'option-' + crypto.randomUUID().slice(0, 12) : base.code,
          },
        })
      }
    }
    for (const p of proposals)
      preview.append(
        el(
          'p',
          p.variant.label +
            ' · ' +
            money(p.variant.cents) +
            (p.reuse ? ' · Stock actuel' : ' · Sans stock'),
        ),
      )
    preview.append(
      button(
        'Appliquer à la fiche',
        () => {
          if (
            JSON.stringify(snapshot) !==
            JSON.stringify([...variants.children].map((r) => r.readVariant()))
          ) {
            preview.replaceChildren()
            error.textContent = 'La fiche a changé. Vérifiez à nouveau les combinaisons.'
            return
          }
          for (const p of proposals) {
            if (p.reuse) rows[p.index].setLabel(p.variant.label)
            else addVariant(p.variant, true)
          }
          close()
        },
        'basket-save',
      ),
    )
  })
  function close() {
    panel.hidden = true
    panel.querySelectorAll('input').forEach((x) => (x.value = ''))
    preview.replaceChildren()
    error.textContent = ''
  }
  panel.hidden = true
  panel.oninput = () => preview.replaceChildren()
  panel.append(
    el('h2', 'Nouveau groupe d’options'),
    el(
      'p',
      'La première valeur conserve les exemplaires existants. Les autres reprennent le prix avec un stock à zéro.',
    ),
    fields,
    error,
    button('Annuler', close),
    show,
    preview,
  )
  config.insertBefore(panel, variants)
  tools.append(
    button('Ajouter un groupe', () => {
      panel.hidden = false
      name.focus()
    }),
  )
}
