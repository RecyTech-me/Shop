const stepDate = new Intl.DateTimeFormat('fr-CH', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function renderProgress(record) {
  const { stage, payment, pickup, method, cancelled, dates } = record
  const waiting = payment === 'due' && method === 'transfer'
  const failed = stage === 0 && payment === 'failed'
  const steps = [
    'Confirmation',
    'Préparation',
    pickup ? 'Prête au retrait' : 'Expédition',
    pickup ? 'Retrait' : 'Livraison',
  ]
  const labels = [
    'Commande confirmée',
    'En préparation',
    pickup ? 'Prête au retrait' : 'Commande expédiée',
    pickup ? 'Commande retirée' : 'Commande livrée',
  ]
  $('orderRef').textContent = 'n° ' + record.ref
  $('orderState').textContent = cancelled
    ? 'Commande annulée'
    : failed
      ? 'Paiement échoué'
      : waiting
        ? 'En attente du virement'
        : labels[stage]
  const list = $('orderSteps')
  list.hidden = cancelled || failed || waiting
  list.replaceChildren()
  steps.forEach((name, i) => {
    const item = document.createElement('li'),
      label = document.createElement('span')
    label.textContent = name
    if (i <= stage) item.className = 'passed'
    if (i === stage) item.setAttribute('aria-current', 'step')
    const date = i <= stage && dates[i]
    if (date && Number.isFinite(Date.parse(date))) {
      const time = document.createElement('time')
      time.dateTime = date
      time.textContent = stepDate.format(new Date(date))
      label.append(time)
    }
    item.append(label)
    list.append(item)
  })
  return waiting
}
