// Adapt authenticated SQLite records to the shared admin views.
let records = [],
  inventory = [],
  campaigns = [],
  categories = [],
  catalog = new Map()
let publicationFilter = 'all',
  stockFilter = 'all',
  stockY = 0
const publication = { live: 'Publié', draft: 'Brouillon', archived: 'Archivé' }
const variantsOf = (p) => groupsFor(p).filter((g) => !g.archived)
const normalizedLabel = (s) => normalizeSearch(s)
const activeCase = (r) => !['Clôturée', 'Refusée'].includes(r.status)
const pendingRefund = (o) =>
  (o.cancelled && o.payment === 'paid') || o.requests.some((r) => r.refund && !r.recorded)
const recordedCents = (o) => o.requests.reduce((sum, r) => sum + (r.recorded ? r.refund : 0), 0)
const todayCH = promoToday
const format = (n) => money(Math.round(n * 100))
checkoutMethods.manual = 'Vente manuelle'
const refreshPhotos = () => {}
function productPicture(p) {
  const m = catalog.get(p)
  return '<img class="local-photo" alt="" src="' + (m.photo || '/assets/logo-paper.svg') + '">'
}
function availableCount(p) {
  const item = catalog.get(p).item
  return item.pack ? item.packStock : warehouseTotals(variantsOf(p)).available
}
function saveCampaign(old, c) {
  api('promotion', { ...c, revision: old?.revision ?? null })
}
function clearPrivateViews() {
  stopScanner()
  resetDossier()
  if ($('promoDialog').open) $('promoDialog').close()
  for (const id of [
    'dashRecent',
    'dashRevenue',
    'dashPaid',
    'dashValue',
    'dashUnits',
    'dashPublished',
    'dashProducts',
    'dashCodes',
    'dashCampaigns',
    'orderCount',
    'statsCount',
    'saleSubtotal',
    'saleDiscount',
    'saleFee',
    'saleTotal',
    'dashWork',
    'orderRows',
    'catalogRows',
    'stockList',
    'statsPanels',
    'settingContent',
    'promoList',
    'saleRows',
    'saleHits',
    'migrationIssues',
    'tagsRows',
    'alerts',
    'historyRows',
    'saleStatus',
    'title',
    'warehouseStats',
    'promoTarget',
    'promoExcept',
  ])
    $(id)?.replaceChildren()
  for (const form of $('views').querySelectorAll('form')) form.reset()
  filteredSales = []
  filteredGroups = []
  editingCampaign = null
  campaigns = []
  records = []
  inventory = []
  catalog.clear()
  saleItems = []
  for (const id of ['findOrder', 'findProduct', 'stockQuery', 'stockCategory', 'connectedCategory'])
    $(id).value = ''
  selection = stockFilter = publicationFilter = 'all'
  pageNumber = 1
}
const timeCH = new Intl.DateTimeFormat('fr-CH', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Zurich',
})
function hydrate() {
  shopPreferences = data.issuer
  Object.assign(shippingRules, data.rules)
  Object.assign(paymentRules, data.rules)
  const archived = data.history.map((o) => ({
    ...o,
    archived: true,
    firstName: o.customer || 'Client',
    lastName: '',
    contactEmail: o.email || '',
    method:
      o.provider === 'stripe'
        ? 'card'
        : o.provider === 'swissbitcoinpay'
          ? 'bitcoin'
          : o.provider || 'manual',
    stage: o.status === 'completed' ? 3 : 0,
    cancelled: o.status === 'cancelled',
    payment: ['paid', 'completed'].includes(o.status)
      ? 'paid'
      : o.status === 'failed'
        ? 'failed'
        : 'due',
    requests: [],
    totalCents: o.amount,
  }))
  records = [...data.orders, ...archived].map((o) => {
    const date = new Date(
      typeof o.created === 'string' && o.created.includes(' ')
        ? o.created.replace(' ', 'T') + 'Z'
        : o.created,
    )
    return {
      ...o,
      adminRecord: true,
      dates: o.dates?.length
        ? o.dates
        : [new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(date)],
      time: timeCH.format(date),
    }
  })
  categories = data.categories.map((name) => [name])
  if (category.options.length === 1)
    data.categories.forEach((name, i) => {
      if (i) category.add(new Option(name, String(i)))
    })
  const currentCategory = category.value
  category.querySelectorAll('[data-extra]').forEach((x) => x.remove())
  for (const tag of data.tags) {
    const option = new Option(tag, 'tag/' + tag)
    option.dataset.extra = ''
    category.add(option)
  }
  category.value = currentCategory
  campaigns = data.campaigns
  inventory = []
  catalog = new Map()
  for (const item of data.products) {
    const p = [item.name, data.categories[item.category], item.category, 0, 0, false, item.slug]
    const image = data.photos.find((x) => x.product === item.id)
    if (item.pack) {
      const parts = item.parts || []
      item.packStock = parts.length
        ? Math.min(
            ...parts.map((c) =>
              Math.floor((data.stock.find((g) => g.id === c.part)?.available || 0) / c.qty),
            ),
          )
        : 0
    }
    catalog.set(p, {
      parts: item.parts,
      price: item.variants[0].cents / 100,
      tags: item.tags,
      state: item.archived ? 'archived' : item.published ? 'live' : 'draft',
      photo: item.published && image ? '/api/photos/' + item.id + '/' + image.position : null,
      item,
    })
    if (item.pack) continue
    for (const v of item.variants) {
      const group = data.stock.find((g) => g.id === v.id)
      const units = (group?.units || []).map((u) => ({
        id: u.identifier,
        serial: u.kind === 'serial' ? u.identifier : '',
        hold: u.blocked,
        exit: u.exit,
        inService: u.inService,
        ref: u.ref ? data.orders.find((o) => o.ref === u.ref) || { ref: u.ref } : null,
      }))
      inventory.push({
        p,
        archived: !!v.archived,
        v: { name: v.label, id: v.code, price: v.cents / 100 },
        name: item.name + ' ' + v.label,
        units,
        group,
      })
    }
  }
}
function draw() {
  if (!data) return
  stopScanner()
  hydrate()
  $('access').hidden = true
  $('views').hidden = $('adminNav').hidden = false
  if ($('promoDialog').open) $('promoDialog').close()
  const [page, key] = location.hash.slice(1).split('/')
  applyRights()
  if (!permitted(page)) {
    location.replace('#accueil')
    return
  }
  const product = data.products.find((p) => p.slug === key)
  const section =
    {
      commandes: 'orders',
      promos: 'promotions',
      parametres: 'settings',
      statistiques: 'analytics',
      nouvelle: 'sale',
      dossier: 'tracking',
      archive: 'tracking',
      produits: key ? 'workspace' : 'productAdmin',
      stock: key ? 'workspace' : 'stockPage',
    }[page] || 'dashboard'
  document.querySelectorAll('.dialog-error').forEach((e) => e.remove())
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  for (const view of $('views').children) if (view.tagName === 'MAIN') view.hidden = view.id !== section
  $('workspace').hidden = section !== 'workspace'
  const tab =
    section === 'dashboard' || page === 'statistiques'
      ? 'accueil'
      : ['dossier', 'archive', 'nouvelle'].includes(page)
        ? 'commandes'
        : page
  for (const a of $('adminNav').querySelectorAll('a')) {
    if (a.hash === '#' + tab) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  }
  const list = $('results')
  list.replaceChildren()
  $('alerts').replaceChildren()
  for (const r of data.reviews || [])
    $('alerts').append(el('p', 'Paiement à rapprocher · ' + r.ref + ' · ' + r.id))
  if (page === 'stock' && key === 'historique') {
    $('stockPage').hidden = false
    $('workspace').hidden = true
    drawIssues()
    drawStock()
    $('historyQuery').value = ''
    $('historyQuery').oninput()
    $('stockDialog').showModal()
    return
  }
  if (section === 'dashboard') return drawDashboard()
  if (section === 'orders') return drawOrders()
  if (section === 'analytics') return drawStats()
  if (section === 'productAdmin') return productList()
  if (section === 'stockPage') {
    drawIssues()
    return drawStock()
  }
  if (section === 'promotions') return showCampaigns()
  if (section === 'settings') return drawSettings(key)
  if (section === 'sale') return openSale()
  if (page === 'produits' && (product || key === 'nouveau' || key === 'nouveau-pack')) {
    $('title').textContent = product
      ? 'Modifier la fiche'
      : key === 'nouveau-pack'
        ? 'Nouveau pack'
        : 'Nouveau produit'
    return productEditor(list, product, key === 'nouveau-pack' || !!product?.pack)
  }
  if (page === 'stock' && product) {
    $('title').textContent = product.name
    return renderUnits(list, product)
  }
  const o = records.find((o) =>
    page === 'archive' ? o.archived && String(o.id) === key : !o.archived && o.ref === key,
  )
  if (!o) {
    location.replace('#accueil')
    return
  }
  connectedOrder(o)
}
const alerts = el('div')
alerts.id = 'alerts'
$('notice').after(alerts)
const issues = el('details')
issues.id = 'migrationIssues'
$('stockList').parentElement.before(issues)
function drawIssues() {
  issues.hidden = !data.issues.length
  issues.replaceChildren(el('summary', 'Migration · ' + data.issues.length + ' points à vérifier'))
  for (const i of data.issues) {
    issues.append(el('p', i.name + ' · ' + i.detail))
    if (data.role === 'superadmin') {
      const form = el('form', '', 'co-fields'),
        label = el('label', 'Correction déjà effectuée')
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
}
$('stockDialog').onclose = () => {
  if (location.hash === '#stock/historique') location.hash = 'stock'
}
$('closeWarehouse').onclick = () => $('stockDialog').close()
$('historyQuery').oninput = () => {
  const q = normalizeSearch($('historyQuery').value)
  const list = $('historyRows')
  list.replaceChildren()
  const labels = {
    'block-unit': 'Blocage',
    'unblock-unit': 'Déblocage',
    'add-unit': 'Entrée en stock',
    'move-unit': 'Mouvement',
    'exit-unit': 'Sortie SAV',
    'return-unit': 'Retour en stock',
    price: 'Prix',
    reconcile: 'Vérification',
    'resume-stock': 'Remise en stock',
    'assign-tag': 'Attribution',
  }
  for (const m of data.movements) {
    const group = m.action.endsWith('-unit')
      ? data.stock.find((g) => g.units.some((u) => u.id === Number(m.target)))
      : null
    const unit = group?.units.find((u) => u.id === Number(m.target))
    const line = [
      new Date(m.created).toLocaleString('fr-CH'),
      m.actor,
      labels[m.action] || m.action,
      group?.name,
      unit?.identifier || m.target,
    ]
      .filter(Boolean)
      .join(' · ')
    if (normalizeSearch(line).includes(q)) list.append(el('p', line))
  }
  if (!list.childElementCount) list.append(el('p', 'Aucun mouvement trouvé.'))
}
$('historyBtn').onclick = () => (location.hash = 'stock/historique')
$('manageCategories').onclick = () => {
  $('tagsRows').replaceChildren(
    ...data.tags.map((tag) =>
      el('p', tag + ' · ' + data.products.filter((p) => p.tags?.includes(tag)).length + ' fiches'),
    ),
  )
  $('tagsForm').reset()
  $('categoriesDialog').showModal()
}
$('closeTags').onclick = () => $('categoriesDialog').close()
$('tagsForm').onsubmit = (e) => {
  e.preventDefault()
  api('category', { tag: $('tagName').value })
}
const category = el('select')
category.id = 'connectedCategory'
category.setAttribute('aria-label', 'Filtrer les produits par catégorie')
category.add(new Option('Toutes les catégories', ''))
$('manageCategories').before(category)
category.onchange = productList
$('statsMethod').add(new Option('Vente manuelle', 'manual'))
$('settingForm').querySelector('.setting-actions').hidden = true
for (const [id, title, path] of prefSections) {
  const a = el('a')
  a.href = '#parametres/' + id
  a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>'
  a.append(title)
  $('settingLinks').append(a)
  $('settingPicker').add(new Option(title, id))
}
$('settingPicker').onchange = () => (location.hash = 'parametres/' + $('settingPicker').value)
function drawSettings(key) {
  const [id, title] = prefSections.find((x) => x[0] === key) || prefSections[0]
  $('settingPicker').value = id
  for (const a of $('settingLinks').children)
    a.toggleAttribute('aria-current', a.hash === '#parametres/' + id)
  $('settingHeading').textContent = title
  const box = $('settingContent')
  const notes = {
    association: [shopPreferences.name, 'Compte connecté · ' + data.account],
    livraison: ['Les tarifs s’appliquent à chaque colis, emballage compris.'],
    paiements: data.external
      ? [
          'Carte bancaire · Stripe',
          'Virement bancaire',
          'Espèces au retrait',
          ...(data.bitcoin ? ['Bitcoin · Swiss Bitcoin Pay'] : []),
        ]
      : ['Paiements locaux'],
    reservations: ['Les réservations en cours conservent leur échéance.'],
    messagerie: [data.external ? 'SMTP · file d’envoi activée' : 'Messages locaux'],
    equipe: (data.team.length ? data.team : [{ name: data.account, role: data.role }]).map(
      (u) => u.name + ' · ' + u.role,
    ),
  }
  box.replaceChildren(...notes[id].map((text) => el('p', text)))
  const settings = {
    association: [
      ['name', 'Nom'],
      ['support', 'E-mail de contact'],
      ['billing', 'Adresse de facturation'],
      ['sender', 'Adresse d’expédition si différente'],
    ],
    paiements: [
      ['holder', 'Titulaire du compte'],
      ['bank', 'Banque'],
      ['iban', 'IBAN'],
      ['bic', 'BIC'],
    ],
  }[id]
  const canEdit = data.role === 'superadmin'
  $('settingForm').querySelector('.setting-actions').hidden = !settings || !canEdit
  $('settingForm').onsubmit = (e) => e.preventDefault()
  if (settings) {
    const fields = el('div', '', 'co-fields')
    box.append(el('h3', id === 'association' ? 'Documents de commande' : 'Virement sur facture'), fields)
    for (const [key, text] of settings) {
      const label = el('label', text, 'wide'),
        input = Object.assign(el(['billing', 'sender'].includes(key) ? 'textarea' : 'input'), {
          name: key,
          value: shopPreferences[key] || '',
          readOnly: !canEdit,
          maxLength: 300,
        })
      if (key === 'support') input.type = 'email'
      input.required = ['name', 'support'].includes(key)
      label.append(input)
      fields.append(label)
    }
    $('settingCancel').onclick = () => drawSettings(id)
    $('settingForm').onsubmit = (e) => {
      e.preventDefault()
      if (canEdit)
        api('issuer', {
          revision: shopPreferences.revision,
          ...Object.fromEntries(new FormData(e.target)),
        })
    }
  }
  ruleFields(id, box)
  if (id === 'equipe') drawTeam(box)
  if (id === 'messagerie' && data.notifications) {
    const prefs = data.notifications
    const fields = el('div', '', 'co-fields')
    const name = accountFields(fields, 'Nom de l’expéditeur', 'text', prefs.fromName)
    const email = accountFields(
      fields,
      'Notifier cette adresse à chaque commande (facultatif)',
      'email',
      prefs.notifyEmail,
    )
    name.required = email.required = false
    fields.append(
      button('Enregistrer la messagerie', () =>
        api('notifications', {
          fromName: name.value,
          notifyEmail: email.value,
          revision: prefs.revision,
        }),
      ),
    )
    box.append(
      el(
        'p',
        prefs.from
          ? 'Envoi via ' + prefs.from + ' · SMTP configuré sur le serveur.'
          : 'Enregistrement local.',
      ),
      fields,
    )
  }
  if (id === 'messagerie' && data.rights.includes('templates'))
    box.append(button('Modèles d’e-mails', openTemplates))
  if (id === 'association') {
    const a = el('a', 'Ouvrir la boutique →', 'pref-link')
    a.href = '/'
    box.append(a)
  }
}
