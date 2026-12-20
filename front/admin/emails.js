// Fixture snapshots stay independent of changes made to demonstration orders.
const mailSamples = records.map((o) => ({ ...o }))
mailSamples.push({ ...mailSamples[0], method: 'bitcoin' })
const mailModels = [
  [
    'Confirmation de commande',
    'Client · À la réception de la commande',
    'Commande {commande} reçue',
    'Bonjour {prenom},\n\nMerci pour votre commande. Vous pouvez suivre son avancement et modifier vos coordonnées avant la préparation.\n\nÀ bientôt,\nL’équipe RecyTech',
    0,
  ],
  [
    'Nouvelle commande',
    'Équipe RecyTech · À la réception de la commande',
    'Nouvelle commande {commande} · {total}',
    '{prenom} {nom} vient de passer commande.\n\nRetrouvez les articles et le détail du paiement ci-dessous.',
    0,
  ],
  [
    'Message au client',
    'Client · Message manuel depuis une commande',
    'Votre commande {commande}',
    'Bonjour {prenom},\n\nNous vous contactons au sujet de votre commande {commande}.\n\nMeilleures salutations,\nL’équipe RecyTech',
    0,
  ],
  [
    'Paiement échoué',
    'Client · En cas d’échec du paiement',
    'Paiement de la commande {commande}',
    'Bonjour {prenom},\n\nVotre paiement a échoué. Vous pouvez réessayer ou choisir un autre moyen de paiement depuis votre commande.\n\nL’équipe RecyTech',
    4,
  ],
  [
    'Retrait',
    'Client · Quand la commande est prête au retrait',
    'Votre commande {commande} est prête',
    'Bonjour {prenom},\n\nVotre commande est prête. Nous vous contacterons pour convenir du lieu et de l’heure du retrait.\n\nÀ bientôt,\nL’équipe RecyTech',
    5,
  ],
  [
    'Expédition',
    'Client · Lors de l’expédition',
    'Votre commande {commande} a été expédiée',
    'Bonjour {prenom},\n\nVotre commande a été expédiée. Merci d’avoir choisi RecyTech.\n\nL’équipe RecyTech',
    7,
  ],
  [
    'Réponse SAV',
    'Client · Réponse manuelle à une demande de retour ou de garantie',
    'Votre demande concernant la commande {commande}',
    'Bonjour {prenom},\n\nNous avons bien reçu votre demande concernant la commande {commande}. Nous reviendrons vers vous pour la suite.\n\nL’équipe RecyTech',
    8,
  ],
  [
    'Commande terminée',
    'Client · Après la livraison ou le retrait',
    'Commande {commande} terminée',
    'Bonjour {prenom},\n\nVotre commande est terminée. Merci pour votre confiance. Pour toute question, répondez directement à ce message.\n\nL’équipe RecyTech',
    0,
  ],
].map(([title, context, subject, body, sample], i) => {
  $('mailKind').add(new Option(title, String(i)))
  return {
    context,
    sample,
    defaults: { subject, body },
    saved: { subject, body },
    draft: { subject, body },
  }
})
const mailFields = {
  prenom: 'Prénom',
  nom: 'Nom',
  commande: 'N° de commande',
  total: 'Total',
  paiement: 'Mode de paiement',
}
for (const [key, title] of Object.entries(mailFields)) $('mailToken').add(new Option(title, key))
const currentMail = () => mailModels[$('mailKind').selectedIndex]
let mailTarget = $('mailBody')
function mailFormatter(o) {
  const values = {
    prenom: o.firstName,
    nom: o.lastName,
    commande: o.ref,
    total: format(orderAmounts(o.method, o).total),
    paiement: checkoutMethods[o.method],
  }
  return (s) => s.replace(/\{([a-z]+)\}/g, (token, k) => (Object.hasOwn(values, k) ? values[k] : token))
}
function fillMailSummary(box, o) {
  const values = { total: format(orderAmounts(o.method, o).total) }
  const row = (key, value) => {
    const el = document.createElement('div')
    el.append(makeText('span', key), makeText('b', value))
    box.append(el)
  }
  row('Commande', o.ref)
  for (const x of o.lines) {
    const description = [
      x.name,
      x.configuration === 'Configuration standard' ? '' : x.configuration,
      x.accessory ? 'Câble vidéo' : '',
    ]
      .filter(Boolean)
      .join(' · ')
    row(x.quantity + ' × ' + description, format(lineTotal(x)))
  }
  if (o.manualCents) row('Remise manuelle', '−' + format(o.manualCents / 100))
  if (o.promo) row('Code ' + o.promo.code, '−' + format(o.promo.cents / 100))
  row(o.pickup ? 'Retrait' : 'Livraison', o.pickup ? 'Gratuit' : format(o.fee))
  if (orderAmounts(o.method, o).saving)
    row(savingLabel(o), '−' + format(orderAmounts(o.method, o).saving))
  row('Total', values.total)
  box.append(
    makeText(
      'p',
      o.payment === 'paid'
        ? 'Paiement reçu · ' + checkoutMethods[o.method]
        : o.method === 'transfer'
          ? 'Virement en attente · Référence ' + o.ref
          : o.method === 'cash'
            ? 'Paiement en espèces au retrait'
            : 'Paiement en attente',
    ),
  )
}
function drawMail() {
  const m = currentMail(),
    i = $('mailKind').selectedIndex
  const summary = i < 2
  const sample = mailSamples[summary ? Number($('mailPayment').value) : m.sample]
  const o = { ...sample, rate: paymentRate(sample.method) }
  $('mailEnvelope').textContent =
    shopPreferences.fromName +
    ' <' +
    shopPreferences.fromEmail +
    '> → ' +
    (i === 1 ? shopPreferences.notifyEmail : o.contactEmail)
  const fill = mailFormatter(o)
  const { subject, body } = m.draft
  const changed = subject !== m.saved.subject || body !== m.saved.body
  const invalid = /[{}]/.test(fill(subject) + fill(body))
  const error =
    !subject.trim() || !body.trim()
      ? 'Renseignez l’objet et le message.'
      : invalid
        ? 'Variable inconnue ou incomplète. Utilisez « Insérer une variable ».'
        : ''
  $('mailContext').textContent = m.context
  $('mailStatus').textContent = error || (changed ? 'Modifications non enregistrées' : '')
  $('mailStatus').classList.toggle('invalid', !!error)
  $('mailCancel').disabled = !changed
  $('mailSave').disabled = !changed || !!error
  $('mailPreviewSubject').textContent = fill(subject)
  $('mailText').textContent = fill(body)
  $('mailScenario').hidden = !summary
  $('mailLink').hidden = i === 1
  $('mailLink').textContent = i === 3 ? 'Reprendre le paiement' : 'Suivre ma commande'
  const box = $('mailSummary')
  box.hidden = !summary
  box.replaceChildren()
  if (summary) {
    fillMailSummary(box, o)
  }
}
function loadMail() {
  const m = currentMail()
  $('mailSubject').value = m.draft.subject
  $('mailBody').value = m.draft.body
  mailTarget = $('mailBody')
  drawMail()
}
$('closeTemplates').onclick = () => $('emails').close()
function openEmails() {
  $('emails').querySelector('.doc-brand').lastChild.textContent = shopPreferences.name
  $('emails').querySelector('img').src = brand.querySelector('img').src
  loadMail()
  $('emails').showModal()
  $('emails').scrollTop = 0
  $('mailTitle').focus({ preventScroll: true })
}
$('mailKind').onchange = loadMail
$('mailPayment').onchange = drawMail
for (const field of [$('mailSubject'), $('mailBody')]) {
  field.onfocus = () => {
    mailTarget = field
  }
  field.oninput = () => {
    currentMail().draft = { subject: $('mailSubject').value, body: $('mailBody').value }
    drawMail()
  }
}
$('mailToken').onchange = () => {
  const field = $('mailToken'),
    key = field.value
  if (!key) return
  field.value = ''
  field.dispatchEvent(new Event('change', { bubbles: true }))
  mailTarget.focus()
  if (
    mailTarget.value.length - mailTarget.selectionEnd + mailTarget.selectionStart + key.length + 2 >
    mailTarget.maxLength
  ) {
    $('mailStatus').textContent = 'Espace insuffisant pour cette variable.'
    return
  }
  mailTarget.setRangeText('{' + key + '}', mailTarget.selectionStart, mailTarget.selectionEnd, 'end')
  mailTarget.oninput()
}
$('mailCancel').onclick = () => {
  const m = currentMail()
  m.draft = { ...m.saved }
  loadMail()
}
$('mailRestore').onclick = () => {
  const m = currentMail()
  m.draft = { ...m.defaults }
  loadMail()
}
$('mailForm').onsubmit = (e) => {
  e.preventDefault()
  if ($('mailSave').disabled) return
  const m = currentMail()
  m.saved = { ...m.draft }
  drawMail()
  $('mailStatus').textContent = 'Modèle enregistré.'
}
