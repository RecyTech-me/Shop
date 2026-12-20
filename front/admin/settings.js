const prefSections = [
  ['association', 'Association', 'M4 21V5l8-3 8 3v16M2 21h20M9 21v-5h6v5M8 8h2m4 0h2M8 12h2m4 0h2'],
  [
    'livraison',
    'Livraison',
    'M2 6h12v11H8m-4 0H2V6m12 3h4l4 5v3h-2m-4 0h-2M8 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0m12 0a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  ],
  ['paiements', 'Paiements', 'M3 5h18v14H3zM3 10h18M7 15h3'],
  ['reservations', 'Réservations', 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2'],
  ['messagerie', 'Messagerie', 'M2 5h20v14H2zM2 6l10 7L22 6'],
  [
    'equipe',
    'Équipe et accès',
    'M16 21v-2a6 6 0 0 0-12 0v2M14 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4q5 3 0 6M18 14q4 1 4 6',
  ],
]
const rights = [
  'Commandes et SAV',
  'Produits et stock',
  'Promotions',
  'Statistiques',
  'Modèles de message',
  'Paramètres et accès',
]
let team = [{ email: 'admin@example.org', access: rights.map(() => true), owner: true }]
let settingSection = '',
  settingDrafts = new Map()
const prefForm = $('settingForm')
for (const [id, title, path] of prefSections) {
  const link = makeText('a', '')
  link.href = '#parametres/' + id
  link.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>'
  link.append(title)
  $('settingLinks').append(link)
  $('settingPicker').add(new Option(title, id))
}
$('settingPicker').onchange = () => {
  if ($('settingPicker').value !== settingSection)
    location.hash = 'parametres/' + $('settingPicker').value
}
function prefValues() {
  const data = {}
  for (const el of prefForm.elements) {
    if (!el.name) continue
    data[el.name] = el.type === 'checkbox' ? el.checked : el.value
  }
  return data
}
function prefStatus(text, error = false) {
  $('settingStatus').textContent = text
  $('settingStatus').classList.toggle('invalid', error)
}
function syncPrefs() {
  const f = prefForm.elements
  if (settingSection === 'association') {
    f.sender.disabled = f.sameAddress.checked
    f.sender.closest('label').hidden = f.sender.disabled
  }
  if (settingSection === 'paiements') {
    for (const method of ['cash', 'bitcoin']) f[method + 'Rate'].disabled = !f[method].checked
  }
}
function prefChanged() {
  syncPrefs()
  prefStatus('')
  if (settingSection !== 'equipe') settingDrafts.set(settingSection, prefValues())
  else settingDrafts.set('equipe', readTeam())
}
prefForm.oninput = prefChanged
prefForm.onchange = prefChanged
function renderPrefs() {
  const target = $('settingContent')
  target.replaceChildren()
  prefStatus('')
  const data = settingDrafts.get(settingSection) || shopPreferences
  let grid
  function group(title, note) {
    const section = document.createElement('section')
    if (title) section.append(makeText('h3', title))
    if (note) section.append(makeText('p', note))
    grid = makeText('div', '', 'co-fields')
    section.append(grid)
    target.append(section)
  }
  function field(key, title, kind = 'text', opts = {}) {
    const label = makeText('label', title, opts.wide ? 'wide' : '')
    const el = document.createElement(kind === 'choices' ? 'select' : 'input')
    if (kind === 'choices') for (const v of opts.choices) el.add(new Option(v, v))
    else el.type = kind
    el.name = key
    el.id = 'pref-' + key
    if (kind === 'checkbox') {
      label.className = 'co-check'
      el.checked = data[key]
      label.prepend(el)
    } else {
      el.value = data[key]
      el.required = !opts.optional
      for (const attr of ['min', 'max', 'step', 'placeholder'])
        if (opts[attr] !== undefined) el[attr] = opts[attr]
      if (kind === 'text') el.maxLength = opts.length || 100
      label.append(el)
    }
    grid.append(label)
  }
  const money = { min: 0, max: 9999, step: 0.01 },
    kg = { min: 0.001, max: 1000, step: 0.001 }
  if (settingSection === 'association') {
    group()
    field('name', 'Nom de l’association')
    field('support', 'E-mail de contact', 'email')
    group('Adresses', 'Utilisées sur les documents de commande et les étiquettes d’adresse.')
    field('billing', 'Adresse de facturation', 'text', {
      wide: true,
      optional: true,
      placeholder: 'Rue et numéro, NPA et localité',
    })
    field('sameAddress', 'Même adresse pour les expéditions', 'checkbox')
    grid.lastChild.classList.add('wide')
    field('sender', 'Adresse d’expédition', 'text', {
      wide: true,
      placeholder: 'Rue et numéro, NPA et localité',
    })
  } else if (settingSection === 'livraison') {
    group(null, 'Chaque colis est facturé séparément, emballage compris.')
    field('lightLimit', 'Seuil du premier tarif inclus (kg)', 'number', kg)
    field('lightFee', 'Premier tarif (CHF)', 'number', money)
    field('limit', 'Poids maximal par colis (kg)', 'number', kg)
    field('heavyFee', 'Tarif au-dessus du seuil (CHF)', 'number', money)
    group('Emballage')
    field('packaging', 'Carton et protections par colis (kg)', 'number', { ...kg, min: 0 })
  } else if (settingSection === 'paiements') {
    group()
    for (const k of ['card', 'transfer', 'cash', 'bitcoin'])
      field(k, k === 'cash' ? 'Espèces au retrait' : checkoutMethods[k], 'checkbox')
    group('Remises', 'Calculées après le code promo, hors frais de livraison.')
    for (const k of ['cash', 'bitcoin'])
      field(k + 'Rate', k === 'cash' ? 'Espèces (%)' : 'Bitcoin (%)', 'number', {
        min: 0,
        max: 100,
        step: 0.01,
      })
    group('Virement bancaire')
    for (const [k, t] of [
      ['holder', 'Titulaire'],
      ['bank', 'Banque'],
      ['iban', 'IBAN'],
      ['bic', 'BIC'],
    ])
      field(k, t, 'text', { optional: true })
  } else if (settingSection === 'reservations') {
    group(
      null,
      'Ces délais concernent les nouvelles commandes en attente de paiement. Les réservations en cours conservent leur échéance.',
    )
    field('onlineMinutes', 'Carte et bitcoin (minutes)', 'number', { min: 1, max: 10080 })
    field('transferDays', 'Virement bancaire (jours)', 'number', { min: 1, max: 365 })
    group('Espèces', 'Les articles restent réservés jusqu’au retrait ou à l’annulation.')
  } else if (settingSection === 'messagerie') {
    group()
    field('fromName', 'Nom de l’expéditeur')
    field('fromEmail', 'E-mail d’expédition', 'email')
    field('notifyEmail', 'Notifications de commande', 'email', { wide: true })
    const editModels = makeText('button', 'Modifier les modèles de message', 'pref-link')
    editModels.id = 'editModels'
    editModels.type = 'button'
    editModels.onclick = openEmails
    target.append(editModels)
    group('Serveur SMTP', 'La connexion et les identifiants secrets seront gérés côté serveur.')
    field('smtpHost', 'Hôte', 'text', { optional: true })
    field('smtpPort', 'Port', 'number', { min: 1, max: 65535 })
    field('tls', 'Sécurité', 'choices', { choices: ['STARTTLS', 'TLS'] })
    field('smtpUser', 'Identifiant', 'text', { optional: true })
  } else {
    group(null, 'Les accès sont simulés. Aucun compte réel ni invitation ne sera créé.')
    grid.id = 'prefTeam'
    for (const user of settingDrafts.get('equipe') || team) addTeamRow(user)
    const add = makeText('button', '+ Ajouter un membre', 'pref-link')
    add.type = 'button'
    add.onclick = () => {
      addTeamRow({ email: '', access: [] })
      prefChanged()
      grid.lastChild.querySelector('input').focus()
    }
    target.append(add)
  }
  syncPrefs()
}
function addTeamRow(user) {
  const row = makeText('div', '', 'team-user wide')
  const label = makeText('label', user.owner ? 'Administrateur principal' : 'Adresse e-mail')
  const input = document.createElement('input')
  input.type = 'email'
  input.value = user.email
  input.required = true
  input.readOnly = !!user.owner
  label.append(input)
  row.append(label)
  if (user.owner) row.append(makeText('p', 'Tous les droits'))
  else {
    const pause = makeText('button', '', 'pref-link')
    pause.type = 'button'
    const toggle = (paused) => {
      row.dataset.paused = String(paused)
      pause.textContent = paused ? 'Réactiver l’accès' : 'Suspendre l’accès'
      row.querySelectorAll('input[type=checkbox]').forEach((box) => (box.disabled = paused))
    }
    pause.onclick = () => {
      toggle(row.dataset.paused !== 'true')
      prefChanged()
    }
    row.append(pause)
    const remove = makeText('button', 'Retirer', 'pref-link')
    remove.type = 'button'
    remove.onclick = () => {
      row.remove()
      prefChanged()
    }
    row.append(remove)
    for (const [i, title] of rights.entries()) {
      const check = document.createElement('input')
      check.type = 'checkbox'
      check.checked = !!user.access[i]
      const item = makeText('label', title, 'co-check')
      item.prepend(check)
      row.append(item)
    }
    toggle(!!user.paused)
  }
  $('prefTeam').append(row)
}
function readTeam() {
  return [...$('prefTeam').children].map((row, i) =>
    i === 0
      ? team[0]
      : {
          paused: row.dataset.paused === 'true',
          email: row.querySelector('input').value.trim(),
          access: [...row.querySelectorAll('[type=checkbox]')].map((el) => el.checked),
        },
  )
}
function openPrefs(id) {
  const [key, title] = prefSections.find((x) => x[0] === id) || prefSections[0]
  settingSection = key
  $('settingHeading').textContent = title
  for (const a of $('settingLinks').children) {
    if (a.hash === '#parametres/' + key) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  }
  $('settingPicker').value = key
  $('settingPicker').dispatchEvent(new Event('change'))
  renderPrefs()
  transitionTo($('settings'))
  $('settingsTitle').focus({ preventScroll: true })
  window.scrollTo(0, 0)
}
$('settingCancel').onclick = () => {
  settingDrafts.delete(settingSection)
  renderPrefs()
}
prefForm.onsubmit = (e) => {
  e.preventDefault()
  const fail = (message) => prefStatus(message, true)
  if (settingSection === 'equipe') {
    const users = readTeam()
    if (new Set(users.map((u) => u.email.toLowerCase())).size !== users.length)
      return fail('Cette adresse est déjà utilisée.')
    if (users.some((u) => !u.paused && !u.access.some(Boolean)))
      return fail('Choisissez au moins un droit par membre.')
    team = users
  } else {
    const data = prefValues()
    for (const key in data) {
      if (prefForm.elements.namedItem(key).disabled) {
        delete data[key]
        continue
      }
      if (typeof shopPreferences[key] === 'number') data[key] = Number(data[key])
      else if (typeof data[key] === 'string') data[key] = data[key].trim()
      if (
        prefForm.elements.namedItem(key).required &&
        !String(data[key]).length &&
        !prefForm.elements.namedItem(key).disabled
      )
        return fail('Complétez les champs obligatoires.')
    }
    if (settingSection === 'livraison') {
      if (data.limit <= data.lightLimit)
        return fail('Le poids maximal doit dépasser le seuil du premier tarif.')
      if (data.packaging >= data.limit) return fail('L’emballage doit peser moins que le colis maximal.')
      for (const k of ['limit', 'lightLimit', 'packaging']) shippingRules[k] = Math.round(data[k] * 1000)
      for (const k of ['lightFee', 'heavyFee']) shippingRules[k] = data[k]
    }
    if (settingSection === 'paiements' && !data.card && !data.transfer && !data.bitcoin)
      return fail('Conservez un moyen de paiement compatible avec la livraison.')
    Object.assign(shopPreferences, data)
  }
  settingDrafts.delete(settingSection)
  renderPrefs()
  prefStatus('Modifications enregistrées.')
}
