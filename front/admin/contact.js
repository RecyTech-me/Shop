// Only simulated customer correspondence. Keep each entry independent of later edits.
const correspondence = new WeakMap()
function messagesFor(o) {
  if (!correspondence.has(o)) correspondence.set(o, [])
  return correspondence.get(o)
}
function customerText(o, index) {
  if (index === '') return { subject: '', body: '' }
  const fill = mailFormatter(o),
    m = mailModels[index].saved
  const lines = []
  if (Number(index) === 5) lines.push(shipmentSummary(o))
  if (Number(index) === 0) {
    const box = document.createElement('div')
    fillMailSummary(box, o)
    for (const row of box.children)
      lines.push(
        [...row.children].length
          ? [...row.children].map((el) => el.textContent).join(' · ')
          : row.textContent,
      )
  }
  return { subject: fill(m.subject), body: fill(m.body), details: lines.join('\n') }
}
const mailTime = () =>
  new Intl.DateTimeFormat('fr-CH', {
    dateStyle: 'short',
    timeStyle: 'short',
    timeZone: 'Europe/Zurich',
  }).format(new Date())
function seedMail(o, index, date = mailTime()) {
  if (!o.contactEmail) return
  messagesFor(o).unshift({
    ...customerText(o, index),
    recipient: o.contactEmail,
    date,
    model: String(index),
    automatic: true,
    files: [],
  })
}
for (const o of records) {
  const when = (step) => o.dates[step].split('-').reverse().join('.') + (step ? '' : ' · ' + o.time)
  seedMail(o, o.payment === 'failed' ? 3 : 0, when(0))
  if (o.stage >= 2) seedMail(o, o.pickup ? 4 : 5, when(2))
}
function drawCorrespondence() {
  const list = $('mailHistory')
  list.replaceChildren()
  $('contactClient').hidden = !order.contactEmail
  $('composeFiles').hidden = $('orderDocs').hidden
  if ($('composeFiles').hidden) $('attachInvoice').checked = $('attachDelivery').checked = false
  const messages = messagesFor(order)
  if (!messages.length)
    list.textContent = order.contactEmail
      ? 'Aucun e-mail pour cette commande.'
      : 'Aucune adresse e-mail renseignée.'
  for (const entry of messages) {
    const row = document.createElement('button')
    const info = document.createElement('span')
    info.append(
      makeText('b', entry.subject),
      makeText(
        'small',
        (entry.automatic ? 'Automatique' : 'Manuel') +
          ' · ' +
          entry.date +
          (entry.files.length ? ' · ' + entry.files.length + ' PJ' : ''),
      ),
    )
    const status = makeText(
      'span',
      entry.failed ? 'Échec' : entry.retry ? 'Renvoi simulé' : 'Envoi simulé',
      'contact-status',
    )
    if (entry.failed) status.classList.add('failed')
    row.append(info, status)
    row.onclick = () => showContact(entry)
    list.append(row)
  }
}
let composingFor = null
const composeDrafts = new Map()
function readMessage() {
  return {
    subject: $('composeSubject').value,
    body: $('composeBody').value,
    details: $('composeDetails').textContent,
  }
}
$('composeSubject').onkeydown = (e) => {
  if (e.key === 'Enter') e.preventDefault()
}
$('composeSubject').oninput = (e) => {
  e.target.value = e.target.value.replace(/[\r\n]+/g, ' ')
}
function writeMessage(message) {
  $('composeSubject').value = message.subject
  $('composeBody').value = message.body
  $('composeDetails').textContent = message.details || ''
  $('composeSend').disabled = !message.subject.trim() || !message.body.trim()
}
function showContact(entry, model = '2') {
  const reading = !!entry
  composingFor = reading ? null : order
  $('composeHeading').textContent = reading ? 'E-mail de la commande' : 'Contacter le client'
  $('composeRecipient').textContent = order.ref + ' · ' + (entry?.recipient || order.contactEmail)
  $('composeModel').hidden = reading
  $('composeSubject').readOnly = $('composeBody').readOnly = reading
  $('composeFiles').hidden = reading || $('orderDocs').hidden
  $('composeSend').hidden = reading
  $('resend').hidden = !reading || !order.contactEmail
  $('resend').textContent = entry?.failed ? 'Réessayer' : 'Renvoyer'
  $('resend').onclick = () => {
    $('resend').hidden = true
    $('composeSend').hidden = false
    $('composeSend').textContent = 'Simuler le renvoi'
    $('composeHeading').textContent = 'Confirmer le renvoi'
    $('composeRecipient').textContent = order.ref + ' · ' + order.contactEmail
    composingFor = order
    $('composeSend').focus()
  }
  $('composeSend').textContent = 'Simuler l’envoi'
  $('composeCancel').textContent = reading ? 'Fermer' : 'Annuler'
  $('attachInvoice').checked = $('attachDelivery').checked = false
  const files = $('sentFiles')
  files.replaceChildren()
  if (reading) {
    writeMessage(entry)
    $('composeForm').retryEntry = entry
    for (const file of entry.files) {
      const button = makeText('button', file.name)
      button.type = 'button'
      button.onclick = () => {
        const view = document.createElement('dialog')
        view.className = 'contact-attachment'
        const close = makeText('button', 'Fermer')
        close.type = 'button'
        close.onclick = () => view.close()
        view.append(close, file.paper.cloneNode(true))
        document.body.append(view)
        view.onclose = () => view.remove()
        view.showModal()
      }
      files.append(button)
    }
  } else {
    const select = $('composeKind')
    select.replaceChildren(new Option('Message vide', ''))
    const indices = [2, 6]
    if (!order.cancelled && !order.expired) {
      if (order.payment === 'failed') indices.push(3)
      else indices.push(0)
      if (order.stage === 2) indices.push(order.pickup ? 4 : 5)
      if (order.stage === 3) indices.push(7)
    }
    for (const i of indices) select.add(new Option($('mailKind').options[i].text, String(i)))
    select.value = model
    composeDrafts.clear()
    let active = select.value
    select.onchange = () => {
      composeDrafts.set(active, readMessage())
      active = select.value
      writeMessage(composeDrafts.get(active) || customerText(order, active))
    }
    writeMessage(customerText(order, active))
  }
  $('contactDialog').showModal()
  $('contactDialog').scrollTop = 0
}
$('contactClient').onclick = () => showContact()
$('composeCancel').onclick = $('composeClose').onclick = () => $('contactDialog').close()
$('contactDialog').onclose = () => {
  $('composeForm').retryEntry = null
  composingFor = null
  composeDrafts.clear()
}
$('composeForm').oninput = () => {
  const message = readMessage()
  $('composeSend').disabled = !message.subject.trim() || !message.body.trim()
}
$('composeForm').onsubmit = (e) => {
  e.preventDefault()
  if (!composingFor || composingFor !== order || !$('contactDialog').open || $('composeSend').disabled)
    return
  const retry = e.target.retryEntry
  const files = retry ? [...retry.files] : []
  if (!retry && !$('orderDocs').hidden) {
    for (const invoice of [true, false]) {
      if (!$(invoice ? 'attachInvoice' : 'attachDelivery').checked) continue
      renderPaper(invoice)
      const paper = $('paper').cloneNode(true)
      paper.removeAttribute('id')
      for (const el of paper.querySelectorAll('[id]')) {
        el.classList.add(el.id)
        el.removeAttribute('id')
      }
      files.push({ name: (invoice ? 'Facture' : 'Bon de livraison') + ' · ' + order.ref, paper })
    }
  }
  const failed = !navigator.onLine
  messagesFor(order).unshift({
    ...readMessage(),
    recipient: order.contactEmail,
    date: mailTime(),
    files,
    model: retry?.model ?? $('composeKind').value,
    automatic: false,
    failed,
    retry: !!retry,
  })
  if (failed) notifySaved('Hors connexion. Ouvrez le message pour réessayer.')
  composingFor = null
  $('contactDialog').close()
  drawOperations()
  $('mailHistory').firstElementChild.focus()
}
