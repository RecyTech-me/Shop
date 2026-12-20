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
const staffMode = document.documentElement.dataset.staff !== 'false'
$('usernameField').hidden = !staffMode
$('username').required = staffMode
function lock(message = '') {
  stockQuery = ''
  data = null
  $('orders').hidden = $('adminNav').hidden = true
  $('results').replaceChildren()
  $('access').hidden = false
  $('password').value = ''
  $('loginError').textContent = message
  if (staffMode && !$('username').value.trim()) $('username').focus()
  else $('password').focus()
}
async function api(path, input, afterLogin = false) {
  if (busy) return
  busy = true
  $('notice').textContent = ''
  $('loginError').textContent = ''
  const signingIn = path === 'login'
  if (signingIn) {
    $('signIn').disabled = true
    $('signIn').textContent = 'Connexion en cours…'
  }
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
    const body = await response.json().catch(() => null)
    if (response.status === 401) {
      if (signingIn) lock(body?.error || 'Identifiants invalides.')
      else if (afterLogin) lock('Session non conservée. Vérifiez que les cookies sont autorisés.')
      else lock(data ? 'Session expirée. Reconnectez-vous.' : '')
      return
    }
    if (!response.ok || !body) throw Error(body?.error || 'Service indisponible. Réessayez.')
    if (signingIn) {
      busy = false
      return await api('dashboard', undefined, true)
    }
    if (path === 'logout') {
      lock()
      return
    }
    data = body
    draw()
    if (path === 'product') window.scrollTo(0, 0)
    if (input)
      $('notice').textContent =
        input.action === 'message'
          ? data.external
            ? 'Message en file d’envoi.'
            : 'Message enregistré localement. Aucun envoi externe.'
          : 'Modification enregistrée.'
  } catch (error) {
    const message =
      error instanceof TypeError ? 'Connexion au serveur impossible. Réessayez.' : error.message
    if (!data) lock(message)
    else {
      $('notice').textContent = message
      $('notice').scrollIntoView({ block: 'center' })
    }
  } finally {
    if (signingIn) {
      $('signIn').disabled = false
      $('signIn').textContent = 'Se connecter'
    }
    busy = false
  }
}
function productEditor(list, item) {
  const form = el('form', '', 'co-panel')
  form.id = 'productEditor'
  const fields = el('div', '', 'co-fields')
  function field(parent, title, value, options = {}, tag = 'input') {
    const label = el('label', title, 'wide')
    const input = Object.assign(el(tag), { required: true, value, ...options })
    label.append(input)
    parent.append(label)
    return input
  }
  const name = field(fields, 'Nom du produit', item?.name || '', { maxLength: 120 })
  const label = field(fields, 'Libellé court', item?.label || '', { maxLength: 320 })
  const description = field(
    fields,
    'Description',
    item?.description || '',
    { rows: 4, maxLength: 3000 },
    'textarea',
  )
  const slug = field(fields, 'Adresse du produit (ex. dell-7400)', item?.slug || '', {
    maxLength: 80,
    disabled: !!item,
  })
  const category = field(fields, 'Catégorie', '', { disabled: !!item }, 'select')
  data.categories.forEach((title, i) => {
    if (i && (item?.pack || i < data.categories.length - 1)) category.add(new Option(title, i))
  })
  category.value = item?.category ?? 1
  const grams = item?.pack
    ? null
    : field(fields, 'Poids en grammes', item?.variants[0].grams ?? '', {
        type: 'number',
        min: 1,
        max: 29000,
      })
  const variants = el('div')
  function addVariant(v) {
    const row = el('fieldset', '', 'co-fields')
    row.append(el('legend', 'Configuration'))
    const code = field(row, 'Code unique', v?.code ?? (variants.childElementCount ? '' : 'base'), {
      maxLength: 40,
      disabled: !!v,
    })
    const label = field(
      row,
      'Nom de configuration',
      v?.label ?? (variants.childElementCount ? '' : 'Configuration standard'),
      { maxLength: 100 },
    )
    const price = field(row, 'Prix en CHF', v ? (v.cents / 100).toFixed(2) : '', {
      type: 'number',
      min: '0.01',
      max: '99999',
      step: '0.01',
    })
    if (!v && variants.childElementCount)
      row.append(button('Retirer cette configuration', () => row.remove()))
    const weight =
      !item?.pack && variants.childElementCount
        ? field(row, 'Poids spécifique en grammes', v?.grams || '', {
            type: 'number',
            min: 1,
            max: 29000,
            required: false,
          })
        : null
    row.readVariant = () => ({
      grams: weight?.value ? weight.valueAsNumber : (grams?.valueAsNumber ?? 0),
      code: code.value,
      label: label.value,
      cents: Math.round(price.valueAsNumber * 100),
    })
    variants.append(row)
  }
  if (item) item.variants.forEach(addVariant)
  else addVariant()
  form.append(el('h2', item ? item.name : 'Nouveau produit'), fields, variants)
  if (!item?.pack) form.append(button('Ajouter une configuration', () => addVariant()))
  const publish = el('label', 'Publier dans la boutique', 'co-check')
  const published = Object.assign(el('input'), { type: 'checkbox', checked: !!item?.published })
  publish.prepend(published)
  form.append(
    publish,
    el(
      'p',
      'Sans stock, la fiche publiée reste absente de la liste. Ajoutez les exemplaires dans Stock.',
    ),
    el('button', 'Enregistrer', 'basket-save'),
    button('Annuler', draw),
  )
  form.onsubmit = (e) => {
    e.preventDefault()
    api('product', {
      id: item?.id,
      revision: item?.revision,
      name: name.value,
      label: label.value,
      description: description.value,
      slug: slug.value,
      category: Number(category.value),
      grams: grams?.valueAsNumber ?? 0,
      published: published.checked,
      variants: Array.from(variants.children, (row) => row.readVariant()),
    })
  }
  list.replaceChildren(form)
  form.scrollIntoView({ block: 'start' })
  name.focus({ preventScroll: true })
}
function productTable(list) {
  list.append(button('Nouveau produit', () => productEditor(list), 'basket-save'))
  for (const item of data.products) {
    const row = el('section', '', 'co-panel')
    row.append(
      el('h2', item.name),
      el('p', (item.published ? 'Publié' : 'Brouillon') + ' · ' + item.slug),
      el('p', item.variants.map((v) => v.label + ' · ' + money(v.cents)).join(' / ')),
      button('Modifier', () => productEditor(list, item)),
    )
    list.append(row)
  }
}
let stockQuery = ''
const normalize = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
function inventory(item, row) {
  const details = el('details', '', 'inventory')
  const summary = el('summary')
  details.append(summary)
  const entries = item.units.map((unit) => {
    const line = el('div')
    line.append(el('span', unit.identifier + (unit.kind === 'internal' ? ' · Interne' : '')))
    if (unit.ref) line.append(el('span', 'Attribué à ' + unit.ref))
    else {
      line.append(el('span', unit.blocked ? 'Bloqué' : 'Disponible'))
      line.append(
        button(unit.blocked ? 'Débloquer' : 'Bloquer', () => {
          api('stock', { variant: item.id, unit: unit.id, action: unit.blocked ? 'unblock' : 'block' })
        }),
      )
    }
    details.append(line)
    return { line, key: normalize(unit.identifier + ' ' + (unit.ref || '')) }
  })
  row.append(details)
  const model = normalize(item.name + ' ' + item.label)
  return (query) => {
    const match = model.includes(query)
    let count = 0
    for (const { line, key } of entries) {
      line.hidden = !match && !key.includes(query)
      if (!line.hidden) count++
    }
    summary.textContent = 'Exemplaires (' + count + ')'
    details.open = !match && count > 0
    row.hidden = !match && !count
    return !row.hidden
  }
}
function draw() {
  if (!data) return
  $('access').hidden = true
  $('orders').hidden = $('adminNav').hidden = false
  const list = $('results')
  list.replaceChildren()
  const page = ['#stock', '#produits'].includes(location.hash) ? location.hash : '#commandes'
  $('title').textContent = page[1].toUpperCase() + page.slice(2)
  for (const link of $('adminNav').querySelectorAll('a'))
    link.setAttribute('aria-current', link.hash === page ? 'page' : 'false')
  if (page === '#produits') return productTable(list)
  for (const r of data.reviews || [])
    list.append(el('p', 'Paiement à rapprocher · ' + r.ref + ' · ' + r.id))
  if (page === '#commandes' && data.history?.length) {
    const history = el('details')
    history.append(el('summary', 'Anciennes commandes · ' + data.history.length))
    if (data.external) {
      const link = el('a', 'Gérer les anciennes commandes · connexion historique')
      link.href = '/admin/orders'
      history.append(link)
    }
    for (const o of data.history)
      history.append(el('p', [o.ref, o.created, o.status, money(o.amount)].join(' · ')))
    list.append(history)
  }
  if (page === '#stock') {
    if (data.issues?.length) {
      const issues = el('details')
      issues.append(el('summary', 'Migration · ' + data.issues.length + ' points à vérifier'))
      for (const i of data.issues) {
        issues.append(el('p', i.name + ' · ' + i.detail))
        if (data.role === 'superadmin') {
          const form = el('form', '', 'co-fields')
          const label = el('label', 'Correction déjà effectuée')
          const note = Object.assign(el('input'), { required: true, maxLength: 500 })
          label.append(note)
          form.append(label, el('button', 'Marquer comme vérifié', 'pref-link'))
          form.onsubmit = (e) => {
            e.preventDefault()
            api('reconcile', { issue: i.id, note: note.value })
          }
          issues.append(form)
        }
      }
      list.append(issues)
    }
    const search = Object.assign(el('input'), { type: 'search', value: stockQuery })
    const title = el('label', 'Produit, configuration, identifiant ou commande', 'wide')
    title.append(search)
    const filters = el('div', '', 'co-fields')
    filters.append(title)
    const empty = el('p', 'Aucun exemplaire ou produit trouvé.')
    list.append(filters, empty)
    const rows = []
    for (const item of data.stock) {
      const row = el('section', '', 'co-panel')
      row.append(
        el('h2', item.name),
        el(
          'p',
          item.label + ' · ' + item.available + (item.available === 1 ? ' disponible' : ' disponibles'),
        ),
      )
      if (item.pool) row.append(el('p', 'Stock partagé · groupe ' + item.pool))
      rows.push(inventory(item, row))
      const add = button('Ajouter un exemplaire', () => {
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
        actions.replaceWith(form)
        serial.focus()
      })
      const actions = el('div', '', 'stock-actions')
      actions.append(
        add,
        button('Ajouter un lot', () => {
          const form = el('form', '', 'co-fields')
          const label = el('label', 'Numéros de série (un par ligne, 100 maximum)', 'wide')
          const serials = Object.assign(el('textarea'), { required: true, rows: 5 })
          label.append(serials)
          form.append(label, el('button', 'Enregistrer le lot', 'basket-save'), button('Annuler', draw))
          form.onsubmit = (e) => {
            e.preventDefault()
            api('stock', {
              variant: item.id,
              action: 'batch',
              serials: serials.value
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean),
            })
          }
          actions.replaceWith(form)
          serials.focus()
        }),
      )
      if (!item.pool || item.pool === item.id) row.append(actions)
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
    search.oninput = () => {
      stockQuery = search.value
      const query = normalize(stockQuery.trim())
      empty.hidden = rows.map((filter) => filter(query)).some(Boolean)
    }
    search.oninput()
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
  const online = data.external && ['card', 'bitcoin'].includes(o.method)
  if (!online && o.cancelled && o.payment === 'paid')
    confirmAction('Enregistrer le remboursement externe', 'refund')
  if (!o.cancelled) {
    if (!online && o.payment === 'due') {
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
    messages.append(
      el(
        'p',
        m.subject + ' · ' + m.recipient + (data.external ? ' · Enregistré' : ' · Enregistré localement'),
      ),
    )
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
      form.append(
        button('Annuler', draw),
        el('button', data.external ? 'Envoyer' : 'Enregistrer localement', 'basket-save'),
      )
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
  if (busy) return
  const username = $('username').value.trim()
  if (staffMode && !username) return lock('Saisissez votre identifiant.')
  api('login', { username, password: $('password').value })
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
if (document.documentElement.dataset.session === 'false') lock()
else api('dashboard')
