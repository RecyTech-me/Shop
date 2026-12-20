const $ = (id) => document.getElementById(id)
const el = (tag, value = '', css = '') => {
  const node = document.createElement(tag)
  node.textContent = value
  node.className = css
  return node
}
const button = (name, fn, css = 'pref-link') => {
  const b = el('button', name, css)
  b.type = 'button'
  b.onclick = fn
  return b
}
const money = (n) => (n / 100).toFixed(2) + ' CHF'
let data,
  busy = false
function lock() {
  data = null
  $('orders').hidden = $('adminNav').hidden = true
  $('results').replaceChildren()
  $('access').hidden = false
  $('password').focus()
}
async function api(path, input) {
  if (busy) return
  busy = true
  $('notice').textContent = ''
  try {
    const response = await fetch(
      '/api/admin/' + path,
      input
        ? {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
          }
        : { cache: 'no-store' },
    )
    const body = await response.json()
    if (response.status === 401) lock()
    if (!response.ok) throw Error(body.error)
    if (path === 'login') {
      busy = false
      return api('dashboard')
    }
    if (path === 'logout') {
      lock()
      return
    }
    data = body
    draw()
    if (input)
      $('notice').textContent =
        input.action === 'message'
          ? 'Message enregistré localement. Aucun envoi externe.'
          : 'Modification enregistrée.'
  } catch (error) {
    $('notice').textContent = error.message
  } finally {
    busy = false
  }
}
function draw() {
  if (!data) return
  $('access').hidden = true
  $('orders').hidden = $('adminNav').hidden = false
  const list = $('results')
  list.replaceChildren()
  const stock = location.hash === '#stock'
  $('title').textContent = stock ? 'Stock' : 'Commandes'
  for (const link of $('adminNav').querySelectorAll('a'))
    link.setAttribute('aria-current', link.hash === (stock ? '#stock' : '#commandes') ? 'page' : 'false')
  if (stock) {
    for (const item of data.stock) {
      const row = el('section', '', 'co-panel')
      row.append(el('h2', item.name), el('p', item.label + ' · ' + item.available + ' disponibles'))
      row.append(
        button('Ajouter un exemplaire', () => {
          const form = el('form', '', 'co-fields')
          const field = el('label', 'Service Tag ou numéro de série', 'wide'),
            serial = el('input')
          field.append(serial)
          const missing = el('input')
          missing.type = 'checkbox'
          missing.onchange = () => {
            serial.disabled = missing.checked
            if (missing.checked) serial.value = ''
          }
          const label = el('label', 'Sans numéro de série', 'co-check')
          label.prepend(missing)
          form.append(field, label, el('button', 'Enregistrer', 'basket-save'), button('Annuler', draw))
          form.onsubmit = (e) => {
            e.preventDefault()
            api('stock', { variant: item.id, serial: serial.value, noSerial: missing.checked })
          }
          row.lastChild.replaceWith(form)
          serial.focus()
        }),
      )
      const price = el('form', '', 'co-fields')
      const priceField = el('label', 'Prix en CHF'),
        value = el('input')
      value.type = 'number'
      value.min = '0.01'
      value.max = '99999'
      value.step = '0.01'
      value.required = true
      value.value = (item.cents / 100).toFixed(2)
      priceField.append(value)
      price.append(priceField, el('button', 'Modifier le prix', 'pref-link'))
      price.onsubmit = (e) => {
        e.preventDefault()
        api('stock', {
          action: 'price',
          variant: item.id,
          expected: item.cents,
          cents: Math.round(value.valueAsNumber * 100),
        })
      }
      row.insertBefore(price, row.lastChild)
      list.append(row)
    }
    return
  }
  const selected = data.orders.find((o) => location.hash === '#dossier/' + o.ref)
  if (selected) return detail(selected, list)
  if (!data.orders.length) list.append(el('p', 'Aucune commande enregistrée.'))
  const table = el('div', '', 'orders-table')
  const head = el('div', '', 'order-row order-head')
  for (const name of ['Commande', 'Client', 'Statut', 'Paiement', 'Montant'])
    head.append(el('span', name))
  table.append(head)
  for (const o of data.orders) {
    const link = el('a', '', 'order-row')
    link.href = '#dossier/' + o.ref
    const ref = el('span')
    ref.append(el('b', o.ref, 'ref'), el('small', o.dates[0]))
    const amount = el('span')
    amount.append(el('strong', money(o.totalCents)))
    link.append(
      ref,
      el('span', o.firstName + ' ' + o.lastName),
      el('span', state(o), 'stage'),
      el('span', payment(o), 'money'),
      amount,
    )
    table.append(link)
  }
  if (data.orders.length) list.append(table)
}
const payment = (o) =>
  o.cancelled && o.payment === 'paid'
    ? 'À rembourser'
    : {
        paid: 'Payé',
        due: o.cancelled ? 'Annulé' : 'En attente',
        failed: 'Échoué',
        refunded: 'Remboursé',
      }[o.payment]
const state = (o) =>
  o.expired
    ? 'Expirée'
    : o.cancelled
      ? 'Annulée'
      : [
          'À préparer',
          'En préparation',
          o.pickup ? 'Prête au retrait' : 'Expédiée',
          o.pickup ? 'Retirée' : 'Livrée',
        ][o.stage]
function detail(o, list) {
  $('title').textContent = 'Commande ' + o.ref
  const back = el('a', '← Toutes les commandes', 'back-link')
  back.href = '#commandes'
  list.append(back)
  const panel = el('section', '', 'co-panel'),
    ops = el('div', '', 'mail-buttons')
  const act = (action, extra = {}) => api('order', { ref: o.ref, version: o.version, action, ...extra })
  const confirmAction = (title, action) =>
    ops.append(
      button(title, () => {
        ops.replaceChildren(
          el('b', title + ' ?'),
          button('Annuler', draw),
          button('Confirmer', () => act(action), 'basket-save'),
        )
      }),
    )
  panel.append(
    el('h2', state(o) + ' · ' + money(o.totalCents)),
    el(
      'p',
      payment(o) +
        ' · ' +
        { cash: 'Espèces', transfer: 'Virement', card: 'Carte', bitcoin: 'Bitcoin' }[o.method],
    ),
    el('p', [o.firstName, o.lastName, o.contactEmail, o.phone].filter(Boolean).join(' · ')),
    el('p', o.pickup ? 'Retrait sur rendez-vous' : [o.street, o.postal, o.town].join(' ')),
  )
  if (o.customerNote) panel.append(el('p', o.customerNote))
  for (const l of o.lines)
    panel.append(
      el(
        'p',
        l.quantity +
          ' × ' +
          [l.name, l.configuration, l.accessory ? 'Câble vidéo' : '', ...l.units]
            .filter(Boolean)
            .join(' · '),
      ),
    )
  if (o.cancelled && o.payment === 'paid')
    confirmAction('Enregistrer le remboursement externe', 'refund')
  if (!o.cancelled) {
    if (o.payment === 'due') {
      confirmAction(
        ['card', 'bitcoin'].includes(o.method)
          ? 'Simuler la confirmation du paiement'
          : 'Confirmer l’encaissement',
        'paid',
      )
      if (['card', 'bitcoin'].includes(o.method)) confirmAction('Simuler un échec', 'failed')
    }
    if (o.stage < 3 && (o.payment === 'paid' || (o.method === 'cash' && o.stage < 2)))
      confirmAction(
        [
          'Commencer la préparation',
          o.pickup ? 'Prête au retrait' : 'Confirmer l’expédition',
          o.pickup ? 'Confirmer le retrait' : 'Confirmer la livraison',
        ][o.stage],
        'advance',
      )
  }
  panel.append(ops)
  list.append(panel)
  if (o.parcels.length && !o.cancelled) {
    const form = el('form', '', 'co-panel')
    form.append(el('h2', 'Suivi des colis'))
    const rows = o.parcels.map((p, i) => {
      const fields = el('div', '', 'co-fields')
      const inputs = ['carrier', 'parcelRef'].map((k, j) => {
        const label = el('label', j ? 'N° de suivi' : 'Colis ' + (i + 1) + ' · Transporteur'),
          input = el('input')
        input.required = true
        input.value = p[k] || ''
        label.append(input)
        fields.append(label)
        return input
      })
      form.append(fields)
      return inputs
    })
    form.append(el('button', 'Enregistrer le suivi', 'pref-link'))
    form.onsubmit = (e) => {
      e.preventDefault()
      act('tracking', { parcels: rows.map(([a, b]) => ({ carrier: a.value, parcelRef: b.value })) })
    }
    list.append(form)
  }
  for (const c of o.requests) {
    const row = el('section', '', 'co-panel')
    row.append(el('h2', c.kind + ' · ' + o.lines[c.index].name), el('p', c.reason), el('p', c.status))
    if (c.status !== 'Clôturée')
      row.append(
        button(c.status === 'En cours' ? 'Clôturer' : 'Prendre en charge', () =>
          act('claim', { claim: c.id, status: c.status === 'En cours' ? 'Clôturée' : 'En cours' }),
        ),
      )
    list.append(row)
  }
  const messages = el('section', '', 'co-panel')
  messages.append(el('h2', 'Messages'))
  for (const m of o.mail)
    messages.append(el('p', m.subject + ' · ' + m.recipient + ' · Enregistré localement'))
  messages.append(
    button('Écrire au client', () => {
      const form = el('form', '', 'co-fields'),
        subject = el('input'),
        body = el('textarea')
      subject.value = 'Commande ' + o.ref + ' · ' + state(o)
      body.value =
        'Bonjour ' +
        o.firstName +
        ',\n\n' +
        (o.stage === 2 && !o.cancelled
          ? o.pickup
            ? 'Votre commande est prête au retrait.'
            : 'Votre commande a été expédiée.\n' +
              o.parcels.map((p) => [p.carrier, p.parcelRef].filter(Boolean).join(' ')).join('\n')
          : '') +
        '\n\nL’équipe RecyTech'
      body.rows = 8
      for (const [name, input] of [
        ['Objet', subject],
        ['Message', body],
      ]) {
        input.required = true
        const label = el('label', name, 'wide')
        label.append(input)
        form.append(label)
      }
      form.append(button('Annuler', draw), el('button', 'Enregistrer localement', 'basket-save'))
      form.onsubmit = (e) => {
        e.preventDefault()
        act('message', { subject: subject.value, body: body.value })
      }
      messages.lastChild.replaceWith(form)
      subject.focus()
    }),
  )
  list.append(messages)
}
$('accountForm').onsubmit = (e) => {
  e.preventDefault()
  api('login', { password: $('password').value })
  $('password').value = ''
}
$('logout').onclick = () => api('logout', {})
$('refresh').onclick = () => api('dashboard')
window.addEventListener('hashchange', draw)
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    lock()
    api('dashboard')
  }
})
api('dashboard')
