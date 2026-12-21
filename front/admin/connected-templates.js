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
  free: ['Message libre', 'Commande {commande}', 'Bonjour {prenom},\n\n\n\nL’équipe RecyTech'],
}
function fillModels(select) {
  select.replaceChildren()
  for (const [key, [name]] of Object.entries(messageModels)) select.add(new Option(name, key))
}
function modelContent(key) {
  const [, subject, body] = messageModels[key]
  return data.templates.find((t) => t.kind === key) || { subject, body, revision: 0 }
}
function fillMessage(text, values) {
  return text.replace(/\{(commande|prenom|statut|retrait|colis)\}/g, (_, key) => values[key] || '')
}
function composeMessage(o, save) {
  $('composeFiles').hidden = true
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
      statut: $('orderState').textContent,
      retrait: o.handoff,
      colis: o.parcels.map((p) => [p.carrier, p.parcelRef].filter(Boolean).join(' ')).join('\n'),
    }
    $('composeSubject').value = fillMessage(model.subject, values)
    $('composeBody').value = fillMessage(model.body, values)
  }
  kind.onchange()
  $('composeClose').onclick = $('composeCancel').onclick = () => $('contactDialog').close()
  $('composeForm').onsubmit = (e) => {
    e.preventDefault()
    save('message', { subject: $('composeSubject').value, body: $('composeBody').value })
  }
  $('contactDialog').showModal()
}
function openTemplates() {
  const kind = $('mailKind'),
    subject = $('mailSubject'),
    body = $('mailBody'),
    tokens = $('mailToken')
  fillModels(kind)
  $('mailScenario').hidden = $('mailLink').hidden = true
  $('mailContext').textContent = 'Modèles pour les messages envoyés depuis une commande.'
  $('mailEnvelope').textContent = 'Exemple · destinataire fictif'
  $('emails').querySelector('img').src = brand.querySelector('img').src
  const example = {
    commande: 'EXEMPLE',
    prenom: 'Camille',
    statut: 'En préparation',
    retrait: 'Vendredi à 15 h',
    colis: 'La Poste · EXEMPLE',
  }
  const preview = () => {
    $('mailPreviewSubject').textContent = fillMessage(subject.value, example)
    $('mailText').textContent = fillMessage(body.value, example)
  }
  tokens.length = 1
  for (const key of Object.keys(example)) tokens.add(new Option('{' + key + '}', '{' + key + '}'))
  let target = body
  subject.onfocus = body.onfocus = (e) => (target = e.target)
  tokens.onchange = () => {
    target.setRangeText(tokens.value, target.selectionStart, target.selectionEnd, 'end')
    target.focus()
    tokens.value = ''
    preview()
  }
  subject.oninput = body.oninput = preview
  kind.onchange = () => {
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
