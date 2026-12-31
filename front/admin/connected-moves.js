function moveUnits(item, units) {
  $('views').append($('movementDialog'))
  const form = $('movementForm'),
    type = $('moveType'),
    target = $('moveTarget')
  form.reset()
  $('moveTitle').textContent = units.length === 1 ? units[0].identifier : units.length + ' exemplaires'
  $('moveInfo').textContent = item.name + ' · ' + item.label
  type.replaceChildren()
  const targets = data.stock.filter(
    (v) =>
      v.product === item.product &&
      v.id !== item.id &&
      !v.pool &&
      !data.products.find((p) => p.id === v.product)?.variants.find((option) => option.id === v.id)
        ?.archived &&
      v.id !== data.tagOptions.find((t) => t.product === v.product)?.sold,
  )
  if (units.length === 1) type.add(new Option('Corriger le numéro de série', 'serial'))
  if (units.every((u) => !u.blocked)) type.add(new Option('Rendre indisponible', 'hold'))
  if (units.every((u) => u.blocked)) type.add(new Option('Remettre en stock', 'free'))
  if (targets.length) type.add(new Option('Changer de configuration', 'transfer'))
  type.add(new Option('Sortir du stock', 'exit'))
  $('moveSerial').value = units[0].kind === 'serial' ? units[0].identifier : ''
  target.replaceChildren(new Option('Choisir une configuration', ''))
  for (const t of targets) target.add(new Option(t.label, t.id))
  type.onchange = () => {
    for (const [id, visible] of [
      ['moveSerial', type.value === 'serial'],
      ['moveReason', ['exit', 'hold'].includes(type.value)],
      ['moveTarget', type.value === 'transfer'],
    ]) {
      $(id).disabled = $(id + 'Label').hidden = !visible
      $(id).required = visible
    }
    $('moveReason').replaceChildren(new Option('Choisir un motif', ''))
    for (const name of type.value === 'exit'
      ? ['Vente physique', 'Don', 'Casse', 'Utilisation interne', 'Autre']
      : ['Réparation', 'Incomplet', 'Contrôle technique', 'Retrait temporaire', 'Autre'])
      $('moveReason').add(new Option(name, name))
    $('saveMove').textContent = type.value === 'exit' ? 'Confirmer la sortie' : 'Enregistrer'
  }
  type.onchange()
  $('abortMove').onclick = () => $('movementDialog').close()
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (type.value === 'exit') {
      const confirmed = await askDecision(
        'Sortir définitivement ces exemplaires de la vente ?',
        'Sortir de la vente',
        { danger: true },
      )
      if (!confirmed) return
    }
    api('stock', {
      action: 'move',
      operation: type.value,
      variant: item.id,
      units: units.map(({ id, identifier, blocked }) => ({ id, identifier, blocked })),
      serial: $('moveSerial').value,
      target: Number(target.value),
      reason: $('moveReason').value,
      notes: $('moveNotes').value,
    })
  }
  $('movementDialog').showModal()
}
