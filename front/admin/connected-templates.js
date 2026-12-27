const messageModels = {
  update: [
    'Suivi de commande',
    'Commande {commande} · {statut}',
    'Bonjour {prenom},\n\nVoici le statut de votre commande {commande} · {statut}.\n\nL’équipe RecyTech',
  ],
  pickup: [
    'Retrait',
    'Retrait de votre commande {commande}',
    'Bonjour {prenom},\n\nVotre commande est prête. Voici les modalités de retrait.\n{retrait}\n\nL’équipe RecyTech',
  ],
  ship: [
    'Expédition',
    'Expédition de votre commande {commande}',
    'Bonjour {prenom},\n\nVotre commande a été expédiée.\n{colis}\n\nL’équipe RecyTech',
  ],
  support: [
    'Réponse SAV',
    'Votre demande · {commande}',
    'Bonjour {prenom},\n\nNous avons reçu votre demande et reviendrons vers vous après contrôle.',
  ],
  complete: [
    'Commande terminée',
    'Commande {commande} terminée',
    'Bonjour {prenom},\n\nMerci pour votre commande et votre confiance.',
  ],
  failed: [
    'Paiement échoué',
    'Paiement de la commande {commande}',
    'Bonjour {prenom},\n\nLe paiement de votre commande a échoué. Contactez-nous pour toute question.',
  ],
  created: [
    'Confirmation de commande',
    'Commande enregistrée · {commande}',
    'Bonjour {prenom},\n\nVotre commande {commande} de {total} est enregistrée.',
  ],
  team: ['Nouvelle commande · équipe', 'Nouvelle commande {commande}', '{prenom} {nom} · {total}'],
  paid: ['Paiement reçu', 'Paiement reçu · {commande}', 'Votre paiement de {total} est enregistré.'],
  free: ['Message libre', 'Commande {commande}', 'Bonjour {prenom},\n\n\n\nL’équipe RecyTech'],
}

function fillModels(select) {
  select.replaceChildren()
  for (const [key, [name]] of Object.entries(messageModels))
    if (
      !['created', 'team', 'paid'].includes(key) ||
      (select.id === 'mailKind' && data.role === 'superadmin')
    )
      select.add(new Option(name, key))
}

function modelContent(key) {
  const [, subject, body] = messageModels[key]
  return data.templates.find((t) => t.kind === key) || { subject, body, revision: 0 }
}

function fillMessage(text, values) {
  return text.replace(
    /\{(commande|prenom|nom|total|statut|retrait|colis)\}/g,
    (_, key) => values[key] || '',
  )
}

function composeMessage(o, save, previous) {
  $('composeFiles').hidden = $('orderDocs').hidden
  $('attachInvoice').checked = !!previous?.invoice
  $('attachDelivery').checked = !!previous?.delivery
  $('composeRecipient').textContent = o.contactEmail
  $('composeSend').textContent = data.external ? 'Envoyer' : 'Enregistrer localement'
  const kind = $('composeKind')
  fillModels(kind)
  kind.value = o.stage === 2 && !o.cancelled ? (o.pickup ? 'pickup' : 'ship') : 'update'
  kind.onchange = () => {
    const model = modelContent(kind.value)
    const values = {
      commande: o.ref,
      prenom: o.firstName,
      nom: o.lastName,
      total: money(o.totalCents),
      statut: $('orderState').textContent,
      retrait: o.handoff,
      colis: o.parcels.map((p) => [p.carrier, p.parcelRef].filter(Boolean).join(' ')).join('\n'),
    }
    $('composeSubject').value = fillMessage(model.subject, values)
    $('composeBody').value = fillMessage(model.body, values)
  }
  kind.onchange()
  if (previous) {
    $('composeSubject').value = previous.subject
    $('composeBody').value = previous.body
  }
  $('composeClose').onclick = $('composeCancel').onclick = () => $('contactDialog').close()
  $('composeForm').onsubmit = (e) => {
    e.preventDefault()
    save('message', {
      invoice: !$('composeFiles').hidden && $('attachInvoice').checked,
      delivery: !$('composeFiles').hidden && $('attachDelivery').checked,
      subject: $('composeSubject').value,
      body: $('composeBody').value,
    })
  }
  $('contactDialog').showModal()
}

function openTemplates() {
  const kind = $('mailKind'),
    subject = $('mailSubject'),
    body = $('mailBody'),
    tokens = $('mailToken')
  const autoKinds = ['created', 'paid', 'team']
  kind.replaceChildren()
  for (const [key, [name]] of Object.entries(messageModels)) {
    const isAuto = autoKinds.includes(key)
    if (!isAuto || data.role === 'superadmin')
      kind.add(new Option(isAuto ? 'Auto · ' + name : name, key))
  }
  $('mailScenario').hidden = true
  $('mailEnvelope').textContent = 'Aperçu avec une commande fictive'
  $('emails').querySelector('img').src = brand.querySelector('img').src
  const example = {
    commande: 'RT-EXEMPLE',
    prenom: 'Camille',
    nom: 'Exemple',
    total: '40.00 CHF',
    statut: 'En préparation',
    retrait: 'Vendredi à 15 h',
    colis: 'La Poste · 99.00.123456',
  }
  const tokenLabels = {
    prenom: 'Prénom',
    nom: 'Nom',
    commande: 'N° commande',
    total: 'Total',
    statut: 'Statut',
    retrait: 'Retrait',
    colis: 'Suivi colis',
  }
  const insertWrap = tokens.closest('.mail-insert')
  if (insertWrap) insertWrap.hidden = true
  let chips = $('mailTokenChips')
  if (!chips) {
    chips = el('div', '', 'mail-token-chips')
    chips.id = 'mailTokenChips'
    body.before(chips)
  }
  let target = body
  subject.onfocus = body.onfocus = (e) => (target = e.target)
  const preview = () => {
    const isAuto = autoKinds.includes(kind.value)
    const isTeam = kind.value === 'team'
    $('mailPreviewSubject').textContent = fillMessage(subject.value, example)
    $('mailText').textContent = fillMessage(body.value, example)
    const summary = $('mailSummary')
    summary.replaceChildren()
    if (isAuto && !isTeam) {
      const itemRow = el('div')
      itemRow.append(el('span', '1 × Dell OptiPlex 7060'), el('b', '40.00 CHF'))
      const totalRow = el('div')
      totalRow.append(el('span', 'Total'), el('b', '40.00 CHF'))
      summary.append(itemRow, totalRow)
    }
    $('mailLink').hidden = !isAuto || isTeam
  }
  subject.oninput = body.oninput = preview
  kind.onchange = () => {
    const isAuto = autoKinds.includes(kind.value)
    const ctx = $('mailContext')
    ctx.className = isAuto ? 'mail-mode-pill auto' : 'mail-mode-pill'
    ctx.textContent = isAuto ? 'Envoi automatique' : 'Envoi manuel depuis une commande'
    const allowed = isAuto ? ['prenom', 'nom', 'commande', 'total'] : Object.keys(example)
    chips.replaceChildren(
      ...allowed.map((key) => {
        const b = button(
          tokenLabels[key] + ' {' + key + '}',
          () => {
            const token = '{' + key + '}'
            target.setRangeText(token, target.selectionStart, target.selectionEnd, 'end')
            target.focus()
            preview()
          },
          'token-chip',
        )
        return b
      }),
    )
    const model = modelContent(kind.value)
    subject.value = model.subject
    body.value = model.body
    preview()
  }
  kind.onchange()
  $('mailRestore').onclick = () => {
    const [, s, b] = messageModels[kind.value]
    subject.value = s
    body.value = b
    preview()
  }
  $('mailCancel').onclick = $('closeTemplates').onclick = () => $('emails').close()
  $('mailForm').onsubmit = (e) => {
    e.preventDefault()
    api('template', {
      kind: kind.value,
      revision: modelContent(kind.value).revision,
      subject: subject.value,
      body: body.value,
    })
  }
  $('emails').showModal()
}
