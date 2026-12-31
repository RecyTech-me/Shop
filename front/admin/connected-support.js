function drawCases(o, save) {
  for (const c of o.requests) {
    const line = o.lines[c.index],
      box = el('section', '', 'case-card'),
      tools = el('div', '', 'mail-buttons'),
      fields = el('div', '', 'co-fields')
    const send = (step, values = {}) => save('service', { step, claim: c.id, ...values })
    const action = (title, fn) => tools.append(button(title, fn))
    const field = (title, input) => {
      const label = el('label', title, 'wide')
      label.append(input)
      fields.append(label)
      return input
    }
    const note = Object.assign(el('input'), { maxLength: 500 })
    box.append(
      el('b', c.kind + ' · ' + line.name),
      el('p', [c.status, c.serial].filter(Boolean).join(' · ')),
      el('p', c.reason),
      fields,
      tools,
    )
    if (!o.cancelled && activeCase(c)) {
      if (['Demande enregistrée', 'En cours'].includes(c.status)) {
        const unit = o.legacyId
          ? field(
              'Numéro de série historique (facultatif)',
              Object.assign(el('input'), { maxLength: 60 }),
            )
          : field('Exemplaire', el('select'))
        if (!o.legacyId) {
          if (line.units.length !== 1) unit.add(new Option('Choisir un exemplaire', ''))
          for (const id of line.units) unit.add(new Option(id, id))
        }
        field('Motif en cas de refus', note)
        action('Accepter', () => send('accept', { serial: unit.value }))
        action('Refuser', () => send('refuse', { note: note.value }))
      } else if (c.status === 'Retour attendu') action('Confirmer la réception', () => send('receive'))
      else {
        if (!c.disposition) {
          const dest = field('Destination après contrôle', el('select'))
          for (const [key, name] of [
            ['', 'Choisir'],
            ['client', 'Restitué au client'],
            ['stock', 'Remettre en stock'],
            ['exit', 'Sortir du stock'],
          ])
            if (!o.legacyId || key !== 'stock') dest.add(new Option(name, key))
          if (o.legacyId)
            fields.append(
              el(
                'p',
                'Vente historique sans appareil lié. Vérifiez le numéro de série dans Stock avant toute remise en vente.',
                'wide',
              ),
            )
          field('Note ou motif de sortie', note)
          action('Confirmer la destination', async () => {
            if (dest.value && await askDecision(dest.selectedOptions[0].text + ' · ' + c.serial + ' ?', 'Confirmer'))
              send('dispose', { destination: dest.value, note: note.value })
          })
        }
        if (c.refund && !c.recorded) {
          action('Enregistrer le remboursement', async () => {
            if (await askDecision(money(c.refund) + ' ont déjà été remboursés hors boutique ?', 'Enregistrer'))
              send('record')
          })
          action('Annuler la prévision', () => send('undo'))
        } else if (!c.refund && o.payment === 'paid') {
          const remaining = o.totalCents - o.requests.reduce((sum, r) => sum + (r.refund || 0), 0)
          if (remaining > 0) {
            const amount = field(
              'Remboursement externe · maximum ' + money(remaining),
              Object.assign(el('input'), {
                type: 'number',
                step: '0.01',
                min: '0.01',
                max: remaining / 100,
              }),
            )
            action('Prévoir un remboursement', () =>
              send('plan', { cents: Math.round(amount.valueAsNumber * 100) }),
            )
          }
        }
        if (c.disposition && (!c.refund || c.recorded)) action('Clôturer', () => send('close'))
      }
    }
    if (c.history?.length) {
      const history = el('details', '', 'rt-history-details')
      history.append(el('summary', 'Historique de la demande (' + c.history.length + ')'))
      const timeline = el('div', '', 'rt-timeline')
      for (const h of c.history) {
        const d = new Date(h.created)
        const when =
          d.toLocaleDateString('fr-CH', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
          ' · ' +
          d.toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })
        const item = el('article', '', 'rt-history-item')
        item.dataset.tone = h.cents ? 'warn' : 'info'
        const card = el('div', '', 'rt-history-card')
        const top = el('div', '', 'rt-history-top')
        const badge = el('span', h.label, 'rt-history-badge')
        badge.dataset.tone = h.cents ? 'warn' : 'info'
        top.append(badge)
        if (h.cents) top.append(el('strong', money(h.cents), 'rt-history-subject'))
        top.append(el('time', when, 'rt-history-time'))
        card.append(top)
        if (h.note) card.append(el('p', h.note, 'rt-history-detail'))
        if (h.actor) {
          const foot = el('div', '', 'rt-history-meta')
          foot.append(el('span', 'Par ' + h.actor))
          card.append(foot)
        }
        item.append(card)
        timeline.append(item)
      }
      history.append(timeline)
      box.append(history)
    }
    $('caseList').append(box)
  }
  if (pendingRefund(o) || recordedCents(o))
    $('paymentBadge').textContent =
      paymentOf(o)[1] + (recordedCents(o) ? ' · ' + money(recordedCents(o)) : '')
}
