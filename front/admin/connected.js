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
  (o.cancelled && o.payment === 'paid') || (o.paymentCases || []).some((c) => ['refund-due', 'review'].includes(c.status)) || o.requests.some((r) => r.refund && !r.recorded)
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
  rentalMenuEvents?.abort()
  $('rentalAdmin').replaceChildren()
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
        hold: u.blocked || (!u.ref && u.unavailable),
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
  const [page, key, sub, extra] = location.hash.slice(1).split('/')
  if (page !== 'locations' && rentalStockDirty) {
    rentalStockDirty=false
    return api('dashboard')
  }
  applyRights()
  if (!permitted(page)) {
    location.replace('#accueil')
    return
  }
  const product = data.products.find((p) => p.slug === key)
  const section =
    {
      locations: 'rentalAdmin',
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
    if (a.hash === '#' + tab) {
      a.setAttribute('aria-current', 'page')
      a.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
    } else a.removeAttribute('aria-current')
  }
  const list = $('results')
  list.replaceChildren()
  $('alerts').replaceChildren()
  for (const r of data.reviews || []) {
    const link = el('a', 'Paiement à rapprocher · ' + r.ref + ' · ' + r.id)
    link.href = '#dossier/' + r.ref
    $('alerts').append(link)
  }
  if (page === 'stock' && key === 'historique') {
    $('stockPage').hidden = false
    $('workspace').hidden = true
    drawStock()
    $('historyQuery').value = ''
    $('historyQuery').oninput()
    $('stockDialog').showModal()
    return
  }
  const sectionTitles = {
    dashboard: 'Tableau de bord',
    orders: 'Commandes',
    analytics: 'Statistiques',
    productAdmin: 'Produits',
    stockPage: 'Stock',
    promotions: 'Codes promo',
    settings: 'Paramètres',
    sale: 'Nouvelle vente',
    tracking: 'Dossier commande',
    workspace: 'Administration',
  }
  document.title = (sectionTitles[section] || 'Administration') + ' · RecyTech'
  if (section === 'rentalAdmin') return rentalAdmin()
  if (section === 'dashboard') return drawDashboard()
  if (section === 'orders') return drawOrders()
  if (section === 'analytics') return drawStats()
  if (section === 'productAdmin') return productList()
  if (section === 'stockPage') {
    return drawStock()
  }
  if (section === 'promotions') return showCampaigns()
  if (section === 'settings') return drawSettings(key, sub, extra)
  if (section === 'sale') return openSale()
  if (page === 'produits' && (product || key === 'nouveau' || key === 'nouveau-pack')) {
    $('refresh').hidden = true
    $('title').textContent = product
      ? 'Modifier la fiche'
      : key === 'nouveau-pack'
        ? 'Nouveau pack'
        : 'Nouveau produit'
    return productEditor(list, product, key === 'nouveau-pack' || !!product?.pack)
  }
  if (page === 'stock' && product) {
    $('refresh').hidden = false
    $('title').textContent = product.name
    return renderUnits(list, product)
  }
  const o = records.find((o) =>
    page === 'archive' ? String(o.legacyId ?? o.id) === key : !o.archived && o.ref === key,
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
$('stockDialog').onclose = () => {
  if (location.hash === '#stock/historique') location.hash = 'stock'
}
$('closeWarehouse').onclick = () => $('stockDialog').close()
$('historyQuery').oninput = () => {
  const q = normalizeSearch($('historyQuery').value)
  const list = $('historyRows')
  list.replaceChildren()
  list.className = 'rt-timeline'
  const meta = {
    'add-unit': ['Entrée en stock', 'ready'],
    'return-unit': ['Retour en stock', 'ready'],
    'resume-stock': ['Remise en stock', 'ready'],
    'unblock-unit': ['Déblocage', 'ready'],
    'block-unit': ['Blocage', 'warn'],
    'move-unit': ['Mouvement', 'info'],
    'reconfigure-unit': ['Options modifiées', 'info'],
    'assign-tag': ['Attribution', 'info'],
    price: ['Prix modifié', 'info'],
    reconcile: ['Vérification', 'info'],
    'exit-unit': ['Sortie SAV', 'danger'],
  }
  const opLabels = {
    transfer: ['Changement de configuration', 'info'],
    exit: ['Sortie du stock', 'danger'],
    hold: ['Mise en attente', 'warn'],
    free: ['Remise disponible', 'ready'],
    serial: ['Numéro corrigé', 'info'],
  }
  const fmtTime = (ts) => {
    const d = new Date(ts)
    return (
      d.toLocaleDateString('fr-CH', { day: '2-digit', month: '2-digit', year: 'numeric' }) +
      ' · ' +
      d.toLocaleTimeString('fr-CH', { hour: '2-digit', minute: '2-digit' })
    )
  }
  let shown = 0
  for (const m of data.movements) {
    const group = m.action.endsWith('-unit')
      ? data.stock.find((g) => g.units.some((u) => u.id === Number(m.target)))
      : null
    const unit = group?.units.find((u) => u.id === Number(m.target))
    let [label, tone] = meta[m.action] || [m.action, 'info']
    let subject = unit?.identifier || (group ? group.name : '')
    let detail = ''
    const rawTarget = String(m.target || '')
    if (!unit && rawTarget.includes(' · ')) {
      const parts = rawTarget.split(' · ')
      subject = parts[0]
      if (m.action === 'move-unit' && opLabels[parts[1]]) {
        ;[label, tone] = opLabels[parts[1]]
        detail = parts.slice(2).join(' · ')
      } else {
        detail = parts.slice(1).join(' · ')
      }
    } else if (!unit) {
      subject = rawTarget === 'legacy' ? 'Migration historique' : rawTarget
    } else if (group) {
      detail =
        group.name + (group.label && group.label !== 'Configuration standard' ? ' · ' + group.label : '')
    }
    const searchable = [fmtTime(m.created), m.actor, label, subject, detail, group?.name, rawTarget]
      .filter(Boolean)
      .join(' ')
    if (q && !normalizeSearch(searchable).includes(q)) continue
    shown++
    const item = el('article', '', 'rt-history-item')
    item.dataset.tone = tone
    const card = el('div', '', 'rt-history-card')
    const top = el('div', '', 'rt-history-top')
    const badge = el('span', label, 'rt-history-badge')
    badge.dataset.tone = tone
    top.append(badge)
    if (subject) top.append(el('strong', subject, 'rt-history-subject'))
    top.append(el('time', fmtTime(m.created), 'rt-history-time'))
    card.append(top)
    if (detail) card.append(el('p', detail, 'rt-history-detail'))
    const foot = el('div', '', 'rt-history-meta')
    if (m.actor) foot.append(el('span', 'Par ' + m.actor))
    if (group && !detail.includes(group.name)) foot.append(el('span', group.name))
    if (foot.childElementCount) card.append(foot)
    item.append(card)
    list.append(item)
  }
  if (!shown) list.append(el('p', 'Aucun mouvement trouvé.', 'rt-history-empty'))
}
$('historyBtn').onclick = () => (location.hash = 'stock/historique')

function drawConnectedTags() {
  const box = $('tagsRows')
  box.replaceChildren()
  if (!data?.tags?.length) {
    box.append(el('p', 'Aucune étiquette interne.', 'rt-history-empty'))
    return
  }
  for (const tag of data.tags) {
    const count = data.products.filter((p) => p.tags?.includes(tag)).length
    const row = el('div', '', 'cat-row')
    const renderView = () => {
      row.replaceChildren()
      const info = el('div', '', 'cat-info')
      info.append(
        el('strong', tag),
        el('span', count + (count === 1 ? ' fiche' : ' fiches'), 'cat-count'),
      )
      const acts = el('div', '', 'cat-actions')
      acts.append(
        button('Renommer', renderEdit, 'nav-pill-link'),
        button(
          'Supprimer',
          async () => {
            const msg = count
              ? 'Supprimer l’étiquette « ' +
                tag +
                ' » ? Elle sera retirée de ' +
                count +
                (count === 1 ? ' fiche.' : ' fiches.')
              : 'Supprimer l’étiquette « ' + tag + ' » ?'
            if (await askDecision(msg, 'Supprimer', { danger: true })) api('category', { action: 'delete', tag })
          },
          'link-delete',
        ),
      )
      row.append(info, acts)
    }
    const renderEdit = () => {
      row.replaceChildren()
      const input = Object.assign(el('input'), { value: tag, maxLength: 50, required: true })
      input.setAttribute('aria-label', 'Nouveau nom pour ' + tag)
      const saveRename = () => {
        const next = input.value.trim()
        if (!next || next === tag) return renderView()
        api('category', { action: 'rename', tag, next })
      }
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault()
          saveRename()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          renderView()
        }
      })
      const acts = el('div', '', 'cat-actions')
      acts.append(
        button('Enregistrer', saveRename, 'basket-save'),
        button('Annuler', renderView, 'nav-pill-link'),
      )
      row.append(input, acts)
      input.focus()
      input.select()
    }
    renderView()
    box.append(row)
  }
}
$('manageCategories').onclick = () => {
  drawConnectedTags()
  $('tagsForm').reset()
  $('categoriesDialog').showModal()
}
$('closeTags').onclick = () => $('categoriesDialog').close()
$('tagsForm').onsubmit = (e) => {
  e.preventDefault()
  api('category', { action: 'add', tag: $('tagName').value })
}
const category = el('select')
category.id = 'connectedCategory'
category.setAttribute('aria-label', 'Filtrer les produits par catégorie')
category.add(new Option('Toutes les catégories', ''))
$('manageCategories').before(category)
category.onchange = productList
$('statsMethod').add(new Option('Vente manuelle', 'manual'))
$('settingForm').querySelector('.setting-actions').hidden = true
const hasRentalsNav = !!$('adminNav').querySelector('a[href="#locations"]')
const visiblePrefSections = prefSections.filter(([id]) => id !== 'locations' || hasRentalsNav)
for (const [id, title, path] of visiblePrefSections) {
  const a = el('a')
  a.href = '#parametres/' + id
  a.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>'
  a.append(title)
  $('settingLinks').append(a)
  $('settingPicker').add(new Option(title, id))
}
$('settingPicker').onchange = () => (location.hash = 'parametres/' + $('settingPicker').value)

function drawSettings(key, sub, extra) {
  const [id, title] = visiblePrefSections.find((x) => x[0] === key) || visiblePrefSections[0]
  $('settingPicker').value = id
  for (const a of $('settingLinks').children)
    a.toggleAttribute('aria-current', a.hash === '#parametres/' + id)
  $('settingHeading').textContent = title
  const box = $('settingContent')
  box.classList.toggle('rent', id === 'locations')
  box.classList.toggle('rent-settings', id === 'locations')
  if (id === 'locations') return rentalSettingsView(box, sub || 'regles', extra)
  const notes = {
    association: [],
    livraison: ['Les tarifs s’appliquent à chaque colis, emballage compris.'],
    paiements: data.external ? [] : ['Paiements locaux'],
    reservations: ['Les réservations en cours conservent leur échéance.'],
    messagerie: data.notifications
      ? []
      : [data.external ? 'SMTP · file d’envoi activée' : 'Messages locaux'],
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
    const statusLine = el(
      'p',
      prefs.from ? 'Envoi actif via ' + prefs.from : 'Enregistrement local (aucun envoi externe).',
      'mail-status-pill',
    )
    statusLine.id = 'currentSender'
    const fields = el('div', '', 'co-fields')
    const name = accountFields(fields, 'Nom de l’expéditeur', 'text', prefs.fromName)
    const email = accountFields(
      fields,
      'Notifier cette adresse à chaque commande (facultatif)',
      'email',
      prefs.notifyEmail,
    )
    name.required = email.required = false
    const saveRow = el('div', '', 'smtp-actions')
    saveRow.append(
      button(
        'Enregistrer la messagerie',
        () =>
          api('notifications', {
            fromName: name.value,
            notifyEmail: email.value,
            revision: prefs.revision,
          }),
        'basket-save',
      ),
    )
    box.append(statusLine, fields, saveRow)
    if (prefs.smtp) smtpSettings(box, prefs)
  }
  if (id === 'messagerie' && data.rights.includes('templates')) {
    const links = el('div', '', 'setting-quick-links mail-templates-bar')
    const tpl = button('', openTemplates, 'pref-link nav-pill-link')
    tpl.append('Modèles d’e-mails')
    tpl.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
    links.append(tpl)
    box.append(links)
  }
  if (id === 'association') {
    const links = el('div', '', 'setting-quick-links')
    const docs = el('a', '', 'pref-link nav-pill-link')
    docs.href = '/association-documents/committee'
    docs.append('Documents de l’association')
    docs.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
    links.append(docs)
    box.append(links)
  }
}
