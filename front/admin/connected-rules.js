function ruleFields(section, box) {
  const options = {
    livraison: [
      ['packaging', 'Emballage par colis (g)'],
      ['lightLimit', 'Premier palier (g)'],
      ['lightFee', 'Tarif du premier palier (CHF)'],
      ['limit', 'Poids maximal par colis (g)'],
      ['heavyFee', 'Tarif au-delà du premier palier (CHF)'],
    ],
    reservations: [
      ['onlineMinutes', 'Carte et bitcoin (45 à 1 440 minutes)'],
      ['transferDays', 'Virement bancaire (1 à 365 jours)'],
      ['cashDays', 'Retrait en espèces (1 à 365 jours)'],
    ],
    paiements: [
      ['card', data.external ? 'Carte (Stripe)' : 'Carte'],
      ['transfer', 'Virement'],
      ['cash', 'Espèces'],
      ['bitcoin', data.external && data.bitcoin ? 'Bitcoin (Sattle.me)' : 'Bitcoin'],
      ['cashRate', 'Remise espèces (%)'],
      ['bitcoinRate', 'Remise bitcoin (%)'],
    ],
  }[section]
  if (!options) return
  const fields = el('div', '', 'co-fields'),
    editable = data.rights.includes('settings')
  const inputs = options.map(([key, title]) => {
    const value = data.rules[key],
      toggle = typeof value === 'boolean',
      label = el('label', title, toggle ? 'co-check' : '')
    const input = Object.assign(el('input'), {
      type: toggle ? 'checkbox' : 'number',
      disabled: !editable,
    })
    if (toggle) {
      input.checked = value
      label.prepend(input)
    } else {
      input.min = 0
      input.step = /Fee|Rate/.test(key) ? '0.01' : '1'
      input.value = value
      label.append(input)
    }
    fields.append(label)
    return [key, input]
  })
  box.prepend(fields)
  if (editable)
    fields.append(
      button(
        'Enregistrer les règles',
        () => {
          const values = { revision: data.rules.revision }
          for (const [k, input] of inputs)
            values[k] = input.type === 'checkbox' ? input.checked : input.valueAsNumber
          api('rules', values)
        },
        'basket-save',
      ),
    )
}
