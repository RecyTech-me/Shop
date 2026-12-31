const accessScopes = {
  orders: 'Commandes et SAV',
  catalog: 'Produits et stock',
  promotions: 'Promotions',
  stats: 'Statistiques',
  templates: 'Modèles de message',
  settings: 'Paramètres boutique',
}
const routePermissions = {
  commandes: 'orders',
  nouvelle: 'orders',
  archive: 'orders',
  dossier: 'orders',
  produits: 'catalog',
  stock: 'catalog',
  promos: 'promotions',
  statistiques: 'stats',
}

function permitted(page) {
  if (page === 'locations') return data.rights.includes('orders') && data.rights.includes('catalog')
  return !routePermissions[page] || data.rights.includes(routePermissions[page])
}

function applyRights() {
  for (const link of document.querySelectorAll('#adminNav a,#dashboard a'))
    link.hidden = !permitted(link.hash.slice(1).split('/')[0])
  const canRentalSettings = data.rights.includes('settings') || permitted('locations')
  const locLink = $('settingLinks')?.querySelector('a[href="#parametres/locations"]')
  if (locLink) locLink.hidden = !canRentalSettings
  const locOpt = $('settingPicker')?.querySelector('option[value="locations"]')
  if (locOpt) locOpt.hidden = locOpt.disabled = !canRentalSettings
  $('dashboard').querySelector('.dash-columns').hidden = !permitted('commandes')
  $('dashRevenue').parentElement.hidden = !permitted('statistiques')
}

function accountFields(parent, label, type, value = '') {
  const wrap = el('label', label, 'wide'),
    input = Object.assign(el('input'), { type, value, required: true, maxLength: 256 })
  if (type === 'password') input.autocomplete = 'new-password'
  wrap.append(input)
  parent.append(wrap)
  return input
}

function drawTeam(box) {
  box.replaceChildren()
  const self = el('section', '', 'my-account'),
    fields = el('div', '', 'co-fields')
  self.append(el('h3', 'Mon compte · ' + data.account), fields)
  const current = accountFields(fields, 'Mot de passe actuel', 'password')
  current.autocomplete = 'current-password'
  const password = accountFields(fields, 'Nouveau mot de passe · 14 caractères minimum', 'password')
  const repeat = accountFields(fields, 'Confirmer le mot de passe', 'password')
  self.append(
    button(
      'Changer le mot de passe',
      () => {
        if (password.value !== repeat.value) {
          repeat.setCustomValidity('Les mots de passe diffèrent.')
          repeat.reportValidity()
          return
        }
        api('staff', { action: 'password', current: current.value, password: password.value })
      },
      'basket-save',
    ),
  )
  repeat.oninput = () => repeat.setCustomValidity('')
  box.append(self)
  if (!staffMode || data.role !== 'superadmin') return
  function member(user) {
    const panel = el('details', '', 'team-user'),
      body = el('div', '', 'co-fields')
    panel.open = !user
    panel.append(
      el('summary', user ? user.name + (user.paused ? ' · Suspendu' : '') : 'Nouveau membre'),
      body,
    )
    box.append(panel)
    if (user?.role === 'superadmin') {
      body.append(el('p', 'Administrateur principal · Tous les droits', 'wide'))
      return
    }
    const name = accountFields(body, 'Identifiant', 'text', user?.name || '')
    name.readOnly = !!user
    const pass = accountFields(
      body,
      user
        ? 'Réinitialiser le mot de passe (facultatif)'
        : 'Mot de passe initial · 14 caractères minimum',
      'password',
    )
    pass.required = !user
    const checks = {}
    for (const [k, v] of Object.entries({ ...accessScopes, paused: 'Suspendre l’accès' })) {
      const input = Object.assign(el('input'), {
        type: 'checkbox',
        checked: k === 'paused' ? !!user?.paused : !!user?.rights.includes(k),
      })
      const label = el('label', v, 'co-check')
      label.prepend(input)
      body.append(label)
      checks[k] = input
    }
    panel.append(
      button(
        user ? 'Enregistrer les accès' : 'Créer le compte',
        async () => {
          if (user && !(await askDecision('Modifier les accès de ' + user.name + ' ?', 'Modifier', {
            message: 'Ses sessions en cours seront fermées.',
          })))
            return
          api('staff', {
            action: user ? 'update' : 'create',
            name: name.value,
            password: pass.value,
            paused: checks.paused.checked,
            rights: Object.keys(accessScopes).filter((k) => checks[k].checked),
            revision: user?.revision || 0,
          })
        },
        'basket-save',
      ),
    )
  }
  box.append(el('h3', 'Membres et autorisations'))
  for (const user of data.team) member(user)
  box.append(button('+ Ajouter un membre', () => member(null), 'pref-link nav-pill-link account-pill'))
}
const myAccountLink = Object.assign(el('a', '', 'pref-link nav-pill-link account-pill'), {
  href: '#parametres/equipe',
})
myAccountLink.innerHTML =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 20a8 8 0 0 1 16 0"/></svg>'
myAccountLink.append('Mon compte')
$('settingsTitle').parentElement.append(myAccountLink)
