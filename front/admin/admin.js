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
let authEpoch = 0, loggingOut = false
const logoutKey = 'recytech.admin.logout'
const storedLogout = () => {
  try { return localStorage.getItem(logoutKey)?.startsWith('pending:') || false } catch { return false }
}
let logoutRequired = storedLogout()
const publishLogout = (state) => {
  try { localStorage.setItem(logoutKey, state + ':' + crypto.randomUUID()) } catch {}
}
const staffMode = document.documentElement.dataset.staff !== 'false'
$('usernameField').hidden = !staffMode
$('username').required = staffMode

function lock(message = '') {
  stockQuery = ''
  data = null
  $('workspace').hidden = $('views').hidden = $('adminNav').hidden = true
  clearPrivateViews()
  $('results').replaceChildren()
  $('access').hidden = false
  $('password').value = ''
  $('loginError').textContent = message
  $('retryLogout').hidden = !logoutRequired
  $('signIn').disabled = logoutRequired
  $('signIn').textContent = 'Se connecter'
  $('username').readOnly = $('password').readOnly = false
  if (staffMode && !$('username').value.trim()) $('username').focus()
  else $('password').focus()
}
let noticeTimer

function clearNotice() {
  clearTimeout(noticeTimer)
  $('notice').classList.remove('saved-notice', 'error-notice')
  $('notice').replaceChildren()
}

function showNotice(message, { onUndo, error = false } = {}) {
  clearNotice()
  const box = $('notice')
  box.classList.add(error ? 'error-notice' : 'saved-notice')
  box.append(el('span', message))
  if (onUndo) {
    box.append(
      button(
        'Annuler',
        () => {
          clearNotice()
          onUndo()
        },
        'toast-undo',
      ),
    )
  }
  noticeTimer = setTimeout(clearNotice, error || onUndo ? 6500 : 3500)
}

function buildUndo(path, input, prev, files) {
  if (!input || !prev) return null
  if (path === 'rules' && prev.rules) {
    const old = { ...prev.rules }
    return (next) => api('rules', { ...old, revision: next.rules.revision }, false, [], true)
  }
  if (path === 'issuer' && prev.issuer) {
    const { name, support, billing, sender, holder, bank, iban, bic } = prev.issuer
    return (next) =>
      api(
        'issuer',
        { name, support, billing, sender, holder, bank, iban, bic, revision: next.issuer.revision },
        false,
        [],
        true,
      )
  }
  if (path === 'notifications' && prev.notifications) {
    const { fromName, notifyEmail } = prev.notifications
    return (next) =>
      api(
        'notifications',
        { fromName, notifyEmail, revision: next.notifications.revision },
        false,
        [],
        true,
      )
  }
  if (path === 'stock') {
    if (input.action === 'block' || input.action === 'unblock')
      return () =>
        api(
          'stock',
          {
            variant: input.variant,
            unit: input.unit,
            action: input.action === 'block' ? 'unblock' : 'block',
          },
          false,
          [],
          true,
        )
    if (input.action === 'bulk')
      return () =>
        api(
          'stock',
          {
            variant: input.variant,
            action: 'bulk',
            operation: input.operation === 'block' ? 'unblock' : 'block',
            units: input.units,
          },
          false,
          [],
          true,
        )
    if (input.action === 'price')
      return () =>
        api(
          'stock',
          { action: 'price', variant: input.variant, expected: input.cents, cents: input.expected },
          false,
          [],
          true,
        )
  }
  if (path === 'lifecycle') {
    const inverse = {
      archive: 'restore',
      restore: 'archive',
      'archive-option': 'restore-option',
      'restore-option': 'archive-option',
    }[input.action]
    if (inverse)
      return (next) => {
        const prod = next.products.find((p) => p.id === input.id)
        if (prod)
          api(
            'lifecycle',
            { action: inverse, id: prod.id, revision: prod.revision, variant: input.variant },
            false,
            [],
            true,
          )
      }
  }
  if (path === 'product' && input.id != null && !files.length) {
    const old = prev.products.find((p) => p.id === input.id)
    if (old && old.variants.length === input.variants?.length)
      return (next) => {
        const cur = next.products.find((p) => p.id === old.id)
        if (!cur) return
        api(
          'product',
          {
            id: old.id,
            revision: cur.revision,
            name: old.name,
            label: old.label,
            description: old.description,
            slug: old.slug,
            category: old.category,
            grams: old.pack ? 0 : old.variants[0].grams,
            published: !!old.published,
            featured: !!old.featured,
            tags: old.tags || [],
            specs: old.specs || [],
            addons: old.addons || [],
            parts: old.pack ? old.parts : undefined,
            gallery: (old.gallery || []).map((r) => r.position),
            variants: old.variants.map((v) => ({
              code: v.code,
              label: v.label,
              cents: v.cents,
              grams: old.pack ? 0 : v.grams,
            })),
          },
          false,
          [],
          true,
        )
      }
  }
  if (path === 'order' && input.action === 'dispatch') {
    const old = prev.orders.find((o) => o.ref === input.ref)
    if (old)
      return (next) => {
        const cur = next.orders.find((o) => o.ref === old.ref)
        if (!cur) return
        api(
          'order',
          {
            action: 'dispatch',
            ref: old.ref,
            version: cur.version,
            placedDate: old.dates[0],
            received: old.received ?? null,
            phone: old.phone || '',
            handoff: old.handoff || '',
            preparation: old.preparation || '',
            staffNote: old.staffNote || '',
            parcels: old.pickup
              ? null
              : (old.parcels || []).map((p) => ({
                  carrier: p.carrier || '',
                  parcelRef: p.parcelRef || '',
                })),
          },
          false,
          [],
          true,
        )
      }
  }
  return null
}

let formDirty = false
let lastAdminHash = location.hash || '#accueil'

function isEditableInput(target) {
  if (!target || !target.closest) return false
  if (target.matches('[data-upload]')) return false
  if (target.type === 'search' || ['saleSearch', 'historyQuery', 'stockSearch'].includes(target.id))
    return false
  return !!target.closest(
    '#workspace form, #sale form, #settings .co-fields, #settings form, #rentalAdmin form',
  )
}

document.addEventListener('input', (e) => {
  if (isEditableInput(e.target)) formDirty = true
})
document.addEventListener('change', (e) => {
  if (isEditableInput(e.target)) formDirty = true
})
window.addEventListener('beforeunload', (e) => {
  if (!formDirty) return
  e.preventDefault()
  e.returnValue = ''
})

function lockForLogout(message) {
  authEpoch++
  busy = false
  formDirty = false
  clearNotice()
  lock(message)
}

async function signOut() {
  if (loggingOut) return
  loggingOut = logoutRequired = true
  publishLogout('pending')
  lockForLogout('Déconnexion en cours…')
  $('retryLogout').disabled = true
  try {
    const response = await fetch('/api/admin/logout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: '{}', cache: 'no-store',
    })
    const body = await response.json()
    if (!response.ok || body.ok !== true) throw Error('Déconnexion non confirmée.')
    logoutRequired = false
    publishLogout('confirmed')
    lockForLogout('')
  } catch {
    // There may still be a live cookie. Keep private views locked and give an explicit retry.
    lockForLogout('Déconnexion non confirmée. Votre session peut être encore active. Réessayez.')
  } finally {
    loggingOut = false
    $('retryLogout').disabled = false
  }
}
$('retryLogout').onclick = signOut
window.addEventListener('storage', (event) => {
  if (event.key !== logoutKey) return
  logoutRequired = event.newValue?.startsWith('pending:') || false
  lockForLogout(logoutRequired ? 'Déconnexion demandée. Confirmez-la pour continuer.' : '')
})

async function api(path, input, afterLogin = false, files = [], undoing = false) {
  if (path === 'logout') return signOut()
  if (logoutRequired || loggingOut) {
    lock('Déconnexion non confirmée. Votre session peut être encore active. Réessayez.')
    return
  }
  if (busy) return
  const epoch = authEpoch
  busy = true
  clearNotice()
  $('loginError').textContent = ''
  const signingIn = path === 'login'
  const undoFactory = undoing ? null : buildUndo(path, input, data, files)
  if (signingIn) {
    $('username').readOnly = $('password').readOnly = true
    $('signIn').disabled = true
    $('signIn').textContent = 'Connexion en cours…'
  }
  try {
    let form
    if (files.length) {
      form = new FormData()
      form.append('product', JSON.stringify(input))
      for (const file of files) form.append('photo', file)
      $('notice').textContent = 'Conversion des photos en WebP…'
    }
    const response = await fetch(
      '/api/admin/' + path,
      input
        ? {
            method: 'POST',
            headers: form ? {} : { 'Content-Type': 'application/json' },
            body: form || JSON.stringify(input),
          }
        : { cache: 'no-store' },
    )
    const body = await response.json().catch(() => null)
    if (epoch !== authEpoch) return
    if (response.status === 401) {
      if (signingIn) lock(body?.error || 'Identifiants invalides.')
      else if (afterLogin) lock('Session non conservée. Vérifiez que les cookies sont autorisés.')
      else lock(data ? 'Session expirée. Reconnectez-vous.' : '')
      return
    }
    if (response.status === 413) throw Error('Envoi trop volumineux. Essayez avec moins de photos.')
    if (!response.ok || !body) throw Error(body?.error || 'Service indisponible. Réessayez.')
    if (path !== 'dashboard') formDirty = false
    if (signingIn) {
      busy = false
      return await api('dashboard', undefined, true)
    }
    if (path === 'staff') {
      if (input.action === 'password') return lock('Mot de passe modifié. Reconnectez-vous.')
      busy = false
      await api('dashboard')
      if (data) showNotice(input.action === 'create' ? 'Compte créé.' : 'Accès enregistrés.')
      return
    }
    data = body
    if (path === 'promotion') $('promoDialog').close()
    if (path === 'link') $('linkDialog')?.close()
    if (path === 'sale') location.hash = 'dossier/' + body.saleRef
    if (path === 'product' || path === 'lifecycle') location.hash = 'produits'
    draw()
    if (path === 'product' || input?.action === 'assign-tags') window.scrollTo(0, 0)
    if (input) {
      const msg = undoing
        ? 'Modification annulée.'
        : input.action === 'assign-tags'
          ? 'Attributions enregistrées. Stock mis à jour.'
          : input.action === 'message'
            ? data.external
              ? 'Message en file d’envoi.'
              : 'Message enregistré localement. Aucun envoi externe.'
            : 'Modification enregistrée.'
      showNotice(msg, { onUndo: undoFactory ? () => undoFactory(data) : null })
    }
  } catch (error) {
    if (epoch !== authEpoch) return
    const message =
      error instanceof TypeError ? 'Connexion au serveur impossible. Réessayez.' : error.message
    if (!data) lock(message)
    else {
      if (path === 'promotion' && $('promoDialog').open) {
        $('promoError').textContent = message
        return
      }
      const dialog = document.querySelector('dialog[open]')
      if (dialog) {
        let error = dialog.querySelector('.dialog-error')
        if (!error) {
          error = el('p', '', 'dialog-error')
          error.setAttribute('role', 'alert')
          dialog.prepend(error)
        }
        error.textContent = message
        return
      }
      showNotice(message, { error: true })
    }
  } finally {
    if (epoch === authEpoch) {
      if (signingIn) {
        $('password').value = ''
        $('username').readOnly = $('password').readOnly = false
        $('signIn').disabled = false
        $('signIn').textContent = 'Se connecter'
      }
      busy = false
    }
  }
}

function productEditor(list, item, pack) {
  const form = el('form', '', 'editor-layout')
  const left = el('div', '', 'editor-left'),
    right = el('aside', '', 'editor-side'),
    general = el('section', '', 'co-panel'),
    config = el('section', '', 'co-panel'),
    gallery = el('section', '', 'co-panel'),
    publishPanel = el('section', '', 'co-panel')
  form.append(left, right)
  left.append(general, config)
  right.append(gallery, publishPanel)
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
  const category = field(fields, 'Catégorie boutique', '', { disabled: !!item || pack }, 'select')
  data.categories.forEach((title, i) => {
    if (i && (pack || i < data.categories.length - 1)) category.add(new Option(title, i))
  })
  category.value = item?.category ?? (pack ? data.categories.length - 1 : 1)
  const packBox = pack ? el('div', '', 'pack-section') : null
  const parts = pack ? packEditor(packBox, item) : null
  const grams = pack
    ? null
    : field(fields, 'Poids en grammes (facultatif)', item?.variants[0].grams || '', {
        type: 'number',
        min: 1,
        max: 29000,
        required: false,
      })
  if (grams) {
    const warning = el(
      'p',
      'Poids manquant. Le tarif maximal de livraison s’appliquera à chaque exemplaire sans poids.',
      'wide weight-warning',
    )
    warning.id = 'missingProductWeight'
    warning.setAttribute('role', 'status')
    fields.append(warning)
    grams.setAttribute('aria-describedby', warning.id)
    const updateWeight = () => (warning.hidden = !!grams.value)
    grams.addEventListener('input', updateWeight)
    updateWeight()
  }
  const baseWeight = () => (grams?.value ? grams.valueAsNumber : 0)
  if (data.tags.length)
    fields.append(el('p', 'Étiquettes internes (administration uniquement)', 'wide'))
  const tags = data.tags.map((tag) => {
    const label = el('label', tag, 'co-check')
    const box = Object.assign(el('input'), {
      type: 'checkbox',
      value: tag,
      checked: !!item?.tags?.includes(tag),
    })
    label.prepend(box)
    fields.append(label)
    return box
  })
  const priceFields = el('div', '', 'co-fields product-base-price')
  const basePrice = field(
    priceFields,
    'Prix en CHF',
    item?.baseCents
      ? (item.baseCents / 100).toFixed(2)
      : item?.variants?.[0]
        ? (item.variants[0].cents / 100).toFixed(2)
        : '',
    {
      type: 'number',
      min: '0.01',
      max: '99999',
      step: '0.01',
    },
  )
  const optionGroups = el('div', '', 'option-groups')
  function addOptionGroup(group = { name: '', values: [] }) {
    const card = el('div', '', 'option-group-card')
    const head = el('div', '', 'option-group-head')
    const nameLabel = el('label', 'Nom de l’option')
    const nameInput = Object.assign(el('input'), {
      value: group.name || '',
      maxLength: 40,
      required: true,
      placeholder: 'Ex. Stockage, RAM, Clavier…',
    })
    nameLabel.append(nameInput)
    const removeBtn = button('Supprimer', () => card.remove(), 'link-delete')
    head.append(nameLabel, removeBtn)

    const valuesWrap = el('div', '', 'option-values-wrap')
    const pills = el('div', '', 'option-pills')
    const values = []
    function renderPills() {
      pills.replaceChildren()
      for (const [i, val] of values.entries()) {
        const pill = el('span', '', 'option-pill')
        pill.append(document.createTextNode(val))
        const del = button('×', () => {
          values.splice(i, 1)
          renderPills()
        })
        del.setAttribute('aria-label', 'Retirer ' + val)
        pill.append(del)
        pills.append(pill)
      }
    }
    const adder = el('div', '', 'option-value-adder')
    const valInput = Object.assign(el('input'), {
      maxLength: 50,
      placeholder: 'Ajouter une valeur (ex. 256 Go) puis Entrée',
    })
    const commitVal = () => {
      const parts = valInput.value
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
      let added = false
      for (const p of parts) {
        if (/[·:]/.test(p)) continue
        if (!values.some((x) => x.toLowerCase() === p.toLowerCase())) {
          values.push(p)
          added = true
        }
      }
      if (added || !valInput.value.trim()) {
        valInput.value = ''
        renderPills()
      }
    }
    valInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault()
        commitVal()
      }
    })
    const addBtn = button('+ Ajouter', commitVal, 'nav-pill-link')
    adder.append(valInput, addBtn)
    valuesWrap.append(el('span', 'Valeurs', 'option-values-label'), pills, adder)
    for (const v of group.values || []) values.push(v)
    renderPills()
    card.readOption = () => {
      commitVal()
      return { name: nameInput.value.trim(), values: [...values] }
    }
    card.append(head, valuesWrap)
    optionGroups.append(card)
  }
  if (!pack) {
    for (const g of item?.options || []) addOptionGroup(g)
  }
  const specs = el('div')
  function addSpec(key = '', value = '') {
    const row = el('div', '', 'co-fields spec-edit')
    const label = field(row, 'Caractéristique', key, { maxLength: 120 }),
      content = field(row, 'Valeur', value, { maxLength: 1000 })
    label.parentElement.className = content.parentElement.className = ''
    row.readSpec = () => [label.value, content.value]
    row.append(button('Retirer', () => row.remove()))
    specs.append(row)
  }
  for (const [k, v] of item?.specs || []) addSpec(k, v)
  const addons = el('div')
  function addAddon(labelText = '', cents = '') {
    const row = el('div', '', 'co-fields spec-edit')
    const opt = field(row, 'Option', labelText, { maxLength: 80, placeholder: 'Ex. Câble vidéo' }),
      cost = field(row, 'Prix en CHF', cents === '' || cents == null ? '' : (cents / 100).toFixed(2), {
        type: 'number',
        min: '0',
        max: '99999',
        step: '0.01',
      })
    opt.parentElement.className = cost.parentElement.className = ''
    row.readAddon = () => ({ label: opt.value, cents: Math.round(cost.valueAsNumber * 100) })
    row.append(button('Retirer', () => row.remove()))
    addons.append(row)
  }
  const initialAddons =
    item?.addons ??
    (!pack && [3, 5].includes(item?.category) ? [{ label: 'Câble vidéo', cents: 500 }] : [])
  for (const a of initialAddons) addAddon(a.label, a.cents)
  const addonTools = el('div', '', 'variant-actions')
  addonTools.append(button('Ajouter une option', () => addAddon()))
  if (pack) {
    addonTools.append(
      button('Importer les options des composants', () => {
        const currentLabels = new Set(
          [...addons.children].map((r) => r.querySelector('input').value.trim().toLowerCase()),
        )
        for (const c of parts?.() || []) {
          const prod = data.products.find((p) => p.variants.some((v) => v.id === c.part))
          if (!prod) continue
          const list =
            prod.addons ?? ([3, 5].includes(prod.category) ? [{ label: 'Câble vidéo', cents: 500 }] : [])
          for (const a of list) {
            if (!currentLabels.has(a.label.toLowerCase())) {
              currentLabels.add(a.label.toLowerCase())
              addAddon(a.label, a.cents)
            }
          }
        }
      }),
    )
  }
  general.append(
    el('h2', item?.name || 'Informations'),
    fields,
    ...(packBox ? [packBox] : []),
    el('h2', 'Caractéristiques'),
    specs,
    button('Ajouter une caractéristique', () => addSpec()),
    el('h2', 'Options / Accessoires'),
    addons,
    addonTools,
  )
  config.append(el('h2', pack ? 'Tarif' : 'Prix et options'), priceFields)
  gallery.append(el('h2', 'Photos'))
  const thumbs = el('div', '', 'admin-gallery')
  const positions = galleryEditor(thumbs, item)
  gallery.append(thumbs)
  const photoFields = el('div', '', 'co-fields')
  gallery.append(photoFields)
  if (!pack) {
    config.append(
      el(
        'p',
        'Définissez les options gratuites du produit (ex. Stockage, RAM, Clavier). Vous choisirez les valeurs pour chaque appareil lors de l’ajout en Stock — et vous pourrez ajuster le prix d’une configuration si besoin.',
        'options-helper',
      ),
      optionGroups,
    )
    const tools = el('div', '', 'variant-actions variant-add')
    tools.append(button('+ Ajouter une option', () => addOptionGroup(), 'nav-pill-link'))
    config.append(tools)
  }
  const images = field(photoFields, 'Ajouter des photos', '', {
    type: 'file',
    multiple: true,
    accept: 'image/jpeg,image/png,image/webp',
    required: false,
  })
  images.id = 'productPhotos'
  const picker = images.parentElement
  picker.classList.add('photo-upload')
  const selection = el('span', 'Choisir des photos')
  picker.append(selection)
  images.setAttribute('aria-label', 'Ajouter des photos')
  photoFields.append(
    el(
      'small',
      'JPEG, PNG ou WebP · 10 photos et 16 Mo au total par envoi. Conversion automatique en WebP. Les nouvelles photos sont ajoutées à la suite de la galerie.',
      'wide',
    ),
  )
  images.onchange = () => {
    const files = [...images.files]
    selection.textContent =
      files.length === 0
        ? 'Choisir des photos'
        : files.length === 1
          ? files[0].name
          : files.length + ' photos sélectionnées'
    images.setCustomValidity(
      files.length > 10 || files.reduce((sum, f) => sum + f.size, 0) > 16 * 1024 * 1024
        ? '10 photos et 16 Mo maximum par envoi.'
        : '',
    )
    images.reportValidity()
  }
  const publish = el('label', 'Publier dans la boutique', 'co-check')
  const published = Object.assign(el('input'), { type: 'checkbox', checked: !!item?.published })
  publish.prepend(published)
  const feature = el('label', 'Mettre en avant dans le catalogue', 'co-check')
  const featured = Object.assign(el('input'), { type: 'checkbox', checked: !!item?.featured })
  feature.prepend(featured)
  const publicationHeading = el('div', '', 'publication-heading')
  publicationHeading.append(el('h2', 'Publication'))
  if (item && !item.pack) {
    const stockLink = Object.assign(el('a', '', 'pref-link nav-pill-link'), {
      href: '#stock/' + item.slug,
    })
    stockLink.append('Gérer le stock')
    stockLink.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
    publicationHeading.append(stockLink)
  }
  publishPanel.append(
    publicationHeading,
    publish,
    feature,
    el(
      'p',
      pack
        ? 'Le stock du pack dépend automatiquement des exemplaires disponibles de ses composants.'
        : 'Sans stock, la fiche publiée reste absente de la liste. Ajoutez les exemplaires dans Stock.',
    ),
    el('button', 'Enregistrer', 'basket-save'),
    button('Annuler', () => (location.hash = 'produits')),
  )
  if (item) {
    published.disabled = !!item.archived
    publishPanel.append(
      button(item.archived ? 'Restaurer' : 'Archiver', () =>
        changeProduct(
          item,
          item.archived ? 'restore' : 'archive',
          item.archived ? 'Restaurer comme brouillon ?' : 'Archiver cette fiche ?',
        ),
      ),
    )
    if (!item.published)
      publishPanel.append(
        button('Supprimer', () =>
          changeProduct(item, 'delete', 'Supprimer définitivement ce brouillon ?'),
        ),
      )
  }
  const actions = el('div', '', 'publish-actions')
  actions.append(...publishPanel.querySelectorAll('button'))
  publishPanel.append(actions)
  form.onsubmit = (e) => {
    e.preventDefault()
    const baseCents = Math.round(basePrice.valueAsNumber * 100)
    const payload = {
      id: item?.id,
      gallery: positions,
      parts: parts?.(),
      revision: item?.revision,
      specs: [...specs.children].map((r) => r.readSpec()),
      addons: [...addons.children].map((r) => r.readAddon()),
      name: name.value,
      label: label.value,
      description: description.value,
      slug: slug.value,
      tags: tags.filter((x) => x.checked).map((x) => x.value),
      category: Number(category.value),
      grams: baseWeight(),
      published: published.checked,
      featured: featured.checked,
    }
    if (pack) {
      payload.variants = [
        {
          code: item?.variants?.[0]?.code || 'base',
          label: item?.variants?.[0]?.label || 'Configuration standard',
          cents: baseCents,
          grams: 0,
        },
      ]
    } else {
      payload.baseCents = baseCents
      payload.options = [...optionGroups.children].map((c) => c.readOption())
    }
    api('product', payload, false, images.files)
  }
  const links = el('div', '', 'product-links')
  const backLink = Object.assign(el('a', '', 'back-link'), { href: '#produits' })
  backLink.innerHTML = '<svg aria-hidden="true"><use href="#arrow"/></svg>'
  backLink.append('Tous les produits')
  links.append(backLink)
  if (item?.published) {
    const viewLink = Object.assign(el('a', '', 'pref-link nav-pill-link'), {
      href: '/#produit/' + encodeURIComponent(item.slug),
    })
    viewLink.append('Voir la fiche en boutique')
    viewLink.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
    links.append(viewLink)
  }
  list.replaceChildren(links, form)
  links.scrollIntoView({ block: 'start' })
  name.focus({ preventScroll: true })
}
let chosenGroup,
  stockQuery = ''
const normalize = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function parseOptionLabel(label) {
  const map = new Map()
  for (const part of (label || '').split('·')) {
    const idx = part.indexOf(':')
    if (idx > 0) map.set(part.slice(0, idx).trim().toLowerCase(), part.slice(idx + 1).trim())
  }
  return map
}

function openReconfigureDialog(product, item, unit) {
  const options = product.options || []
  if (!options.length) return
  let dialog = $('reconfigureDialog')
  if (!dialog) {
    dialog = el('dialog')
    dialog.id = 'reconfigureDialog'
    dialog.setAttribute('aria-labelledby', 'reconfigureTitle')
    document.body.append(dialog)
  }
  const current = parseOptionLabel(item.label)
  const form = el('form', '', 'co-panel')
  form.method = 'dialog'
  const fields = el('div', '', 'co-fields')
  const selects = options.map((opt) => {
    const lbl = el('label', opt.name)
    const sel = el('select')
    sel.add(new Option('— Aucune —', ''))
    for (const v of opt.values) sel.add(new Option(v, v))
    const matched = opt.values.find(
      (v) => v.toLowerCase() === (current.get(opt.name.toLowerCase()) || '').toLowerCase(),
    )
    sel.value = matched || ''
    lbl.append(sel)
    fields.append(lbl)
    return [opt.name, sel]
  })
  const btns = el('div', '', 'unit-form-actions')
  btns.append(
    button('Annuler', () => dialog.close(), 'nav-pill-link'),
    el('button', 'Enregistrer', 'basket-save'),
  )
  const heading = el('h2', 'Modifier les options')
  heading.id = 'reconfigureTitle'
  form.append(
    heading,
    el('p', unit.identifier + ' · ' + product.name, 'options-helper'),
    fields,
    btns,
  )
  form.onsubmit = (e) => {
    e.preventDefault()
    const choices = Object.fromEntries(selects.map(([name, sel]) => [name, sel.value]))
    dialog.close()
    api('stock', { action: 'reconfigure', product: product.id, unit: unit.id, choices })
  }
  dialog.replaceChildren(form)
  dialog.showModal()
}

function inventoryUnits(item, row, product) {
  const details = el('div', '', 'inventory')
  const summary = el('h3')
  const toolbar = el('div', '', 'stock-actions')
  const states = el('select')
  states.setAttribute('aria-label', 'Filtrer les exemplaires')
  for (const [key, name] of Object.entries({ all: 'Tous', ...statusText }))
    states.add(new Option(name, key))
  const bulk = button('Gérer la sélection', async () => {
    const chosen = entries.filter((e) => e.box.checked && !e.line.hidden)
    if (!chosen.length) return
    if (!item.pool)
      return moveUnits(
        item,
        chosen.map((e) => e.unit),
      )
    const operation = chosen[0].unit.blocked ? 'unblock' : 'block'
    if (
      await askDecision(
        (operation === 'block' ? 'Bloquer' : 'Débloquer') +
          ' les ' +
          chosen.length +
          ' exemplaires sélectionnés ?',
        operation === 'block' ? 'Bloquer' : 'Débloquer',
      )
    )
      api('stock', { action: 'bulk', variant: item.id, operation, units: chosen.map((e) => e.unit.id) })
  })
  const update = () => {
    const chosen = entries.filter((e) => e.box.checked && !e.line.hidden)
    bulk.hidden = !chosen.length
    bulk.disabled =
      chosen.length > 100 ||
      (!!item.pool && chosen.some((e) => e.unit.blocked !== chosen[0].unit.blocked))
    bulk.textContent = bulk.disabled
      ? 'Sélectionnez 1 à 100 exemplaires du même état'
      : 'Gérer la sélection (' + chosen.length + ')'
  }
  toolbar.append(summary, bulk, states)
  details.append(toolbar)
  const entries = item.units.map((unit) => {
    const line = el('div', '', 'unit-entry')
    const identifier = el('span', unit.identifier, 'unit-code')
    if (unit.kind === 'internal') identifier.append(el('small', 'Interne'))
    line.append(identifier)
    const box = Object.assign(el('input'), { type: 'checkbox', onchange: update })
    box.setAttribute('aria-label', 'Sélectionner ' + unit.identifier)
    const status = unitState({
      hold: unit.blocked,
      exit: unit.exit,
      inService: unit.inService,
      ref: unit.ref ? data.orders.find((o) => o.ref === unit.ref) || { ref: unit.ref } : null,
    })
    if (unit.exit) line.append(el('span', 'Sorti · ' + unit.exit, 'unit-state held'))
    else if (unit.ref)
      line.append(
        Object.assign(el('a', statusText[status] + ' · ' + unit.ref, 'pref-link'), {
          href: '#dossier/' + unit.ref,
        }),
      )
    else {
      line.prepend(box)
      line.append(
        el(
          'span',
          unit.blocked ? 'Bloqué' : 'Disponible',
          unit.blocked ? 'unit-state held' : 'unit-state',
        ),
      )
      if (!item.pool && product?.options?.length)
        line.append(button('Options', () => openReconfigureDialog(product, item, unit)))
      if (!item.pool) line.append(button('Gérer', () => moveUnits(item, [unit])))
      line.append(
        button(unit.blocked ? 'Débloquer' : 'Bloquer', () => {
          api('stock', { variant: item.id, unit: unit.id, action: unit.blocked ? 'unblock' : 'block' })
        }),
      )
    }
    details.append(line)
    return { line, unit, box, status, key: normalize(unit.identifier + ' ' + (unit.ref || '')) }
  })
  row.append(details)
  const model = normalize(item.name + ' ' + item.label)
  let term = ''
  states.onchange = () => apply(term)
  function apply(query) {
    term = query
    const match = model.includes(query)
    let count = 0
    let hits = 0
    for (const { line, key, status, box } of entries) {
      const found = match || key.includes(query)
      if (found) hits++
      line.hidden = !found || (states.value !== 'all' && states.value !== status)
      if (line.hidden) box.checked = false
      if (!line.hidden) count++
    }
    summary.textContent = 'Exemplaires (' + count + ')'
    update()
    return match || hits > 0
  }
  return apply
}

function renderUnits(list, product) {
  const links = el('div', '', 'product-links')
  const back = Object.assign(el('a', '', 'back-link'), { href: '#stock' })
  back.innerHTML = '<svg aria-hidden="true"><use href="#arrow"/></svg>'
  back.append('Retour au stock')
  const prodLink = Object.assign(el('a', '', 'pref-link nav-pill-link'), {
    href: '#produits/' + product.slug,
  })
  prodLink.append('Gérer le produit')
  prodLink.insertAdjacentHTML('beforeend', '<svg aria-hidden="true"><use href="#arrow"/></svg>')
  links.append(back, prodLink)
  list.append(links)
  const layout = el('div', '', 'inventory-layout'),
    rail = el('aside', '', 'variant-rail'),
    choices = el('div'),
    units = el('div', '', 'unit-panel')
  choices.id = 'stockOptions'
  rail.append(el('h2', 'Configurations'), choices)
  layout.append(rail, units)
  const allGroups = data.stock.filter((item) => item.product === product.id)
  const hasOptions = (product.options || []).length > 0
  const groups = hasOptions ? allGroups.filter((g) => g.units.length > 0) : allGroups
  const tags = data.tagOptions.find((x) => x.product === product.id)
  if (tags && allGroups.some((g) => g.pool)) tagEditor(list, tags, allGroups)
  if (hasOptions) {
    const quick = el('section', '', 'co-panel stock-quick-add')
    const baseCents = product.baseCents || allGroups[0]?.cents || 0
    const renderQuickIdle = () => {
      quick.replaceChildren()
      const head = el('div', '', 'stock-quick-head')
      const title = el('div')
      title.append(
        el('h2', 'Ajouter du stock'),
        el(
          'p',
          'Choisissez les options de chaque appareil — la configuration est créée automatiquement.',
          'options-helper',
        ),
      )
      const btns = el('div', '', 'unit-form-actions')
      btns.append(
        button('+ Ajouter un exemplaire', () => openQuickForm(false), 'basket-save'),
        button('+ Ajouter un lot', () => openQuickForm(true), 'nav-pill-link'),
      )
      head.append(title, btns)
      quick.append(head)
    }
    const openQuickForm = (batch) => {
      quick.replaceChildren()
      const form = el('form', '', 'co-fields unit-add-form')
      let serial, missing, serials
      if (batch) {
        const lbl = el('label', 'Numéros de série (un par ligne, 100 maximum)', 'wide')
        serials = Object.assign(el('textarea'), { required: true, rows: 4 })
        lbl.append(serials)
        form.append(lbl)
      } else {
        const fieldLbl = el('label', 'Service Tag ou numéro de série', 'wide')
        serial = el('input')
        fieldLbl.append(serial)
        form.append(fieldLbl)
      }
      const selects = product.options.map((opt) => {
        const lbl = el('label', opt.name)
        const sel = el('select')
        sel.add(new Option('— Aucune —', ''))
        for (const v of opt.values) sel.add(new Option(v, v))
        lbl.append(sel)
        form.append(lbl)
        return [opt.name, sel]
      })
      const priceLbl = el('label', 'Prix en CHF (facultatif)')
      const priceInput = Object.assign(el('input'), {
        type: 'number',
        min: '0.01',
        max: '99999',
        step: '0.01',
        value: baseCents ? (baseCents / 100).toFixed(2) : '',
      })
      priceLbl.append(priceInput)
      form.append(priceLbl)
      const syncPrice = () => {
        const parts = selects.filter(([, s]) => s.value).map(([n, s]) => n + ' : ' + s.value)
        const label = (parts.length ? parts.join(' · ') : 'Configuration standard').toLowerCase()
        const match = allGroups.find((g) => g.label.toLowerCase() === label)
        priceInput.value = ((match ? match.cents : baseCents) / 100).toFixed(2)
      }
      for (const [, sel] of selects) sel.onchange = syncPrice
      syncPrice()

      if (batch) {
        const btns = el('div', '', 'unit-form-actions wide')
        btns.append(
          button('Annuler', renderQuickIdle, 'nav-pill-link'),
          el('button', 'Enregistrer le lot', 'basket-save'),
        )
        form.append(btns)
      } else {
        missing = el('input')
        missing.type = 'checkbox'
        missing.onchange = () => {
          serial.disabled = missing.checked
          if (missing.checked) serial.value = ''
        }
        const checkLbl = el('label', 'Sans numéro de série', 'co-check')
        checkLbl.prepend(missing)
        const bar = el('div', '', 'unit-form-bar wide')
        const btns = el('div', '', 'unit-form-actions')
        btns.append(
          button('Annuler', renderQuickIdle, 'nav-pill-link'),
          el('button', 'Enregistrer', 'basket-save'),
        )
        bar.append(checkLbl, btns)
        form.append(bar)
      }
      form.onsubmit = (e) => {
        e.preventDefault()
        const choices = Object.fromEntries(selects.map(([n, s]) => [n, s.value]))
        const cents = priceInput.value ? Math.round(priceInput.valueAsNumber * 100) : undefined
        if (batch) {
          api('stock', {
            action: 'batch',
            product: product.id,
            choices,
            cents,
            serials: serials.value
              .split('\n')
              .map((s) => s.trim())
              .filter(Boolean),
          })
        } else {
          api('stock', {
            product: product.id,
            choices,
            cents,
            serial: serial.value,
            noSerial: missing.checked,
          })
        }
      }
      quick.append(el('h2', batch ? 'Ajouter un lot d’exemplaires' : 'Ajouter un exemplaire'), form)
      ;(batch ? serials : serial).focus()
    }
    renderQuickIdle()
    list.append(quick)
  }
  if (hasOptions && !groups.length) {
    list.append(
      el(
        'p',
        'Aucun exemplaire en stock pour le moment. Utilisez « Ajouter un exemplaire » ci-dessus pour créer automatiquement la première configuration.',
        'options-helper',
      ),
    )
    return
  }
  const search = Object.assign(el('input'), {
    type: 'search',
    value: stockQuery,
    placeholder: 'Configuration, identifiant ou commande',
  })
  search.setAttribute('aria-label', 'Filtrer par produit, configuration, identifiant ou commande')
  const filters = el('label', '', 'find-order stock-detail-search')
  filters.innerHTML = '<svg aria-hidden="true"><use href="#search"/></svg>'
  filters.append(search)
  const empty = el('p', 'Aucun exemplaire ou produit trouvé.')
  list.append(filters, empty, layout)
  const rows = []
  for (const item of groups) {
    const row = el('section', '', 'co-panel')
    row.append(
      el('h2', item.name),
      el(
        'p',
        tags && item.pool
          ? item.label + ' · À répartir'
          : item.label +
              ' · ' +
              item.available +
              (item.available === 1 ? ' disponible' : ' disponibles'),
      ),
    )
    if (item.pool && !tags) row.append(el('p', 'Stock partagé · groupe ' + item.pool))
    const filter = inventoryUnits(item, row, product)
    const choice = button(
      '',
      () => {
        chosenGroup = item.id
        search.oninput()
      },
      '',
    )
    choice.append(
      el('b', item.label),
      el(
        'span',
        money(item.cents) +
          ' · ' +
          (item.pool
            ? 'Stock partagé'
            : item.available + (item.available === 1 ? ' disponible' : ' disponibles')),
      ),
    )
    choices.append(choice)
    rows.push({ filter, row, choice, id: item.id })
    const add = button('Ajouter un exemplaire', () => {
      const form = el('form', '', 'co-fields unit-add-form')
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
      const bar = el('div', '', 'unit-form-bar wide')
      const btns = el('div', '', 'unit-form-actions')
      btns.append(button('Annuler', draw, 'nav-pill-link'), el('button', 'Enregistrer', 'basket-save'))
      bar.append(label, btns)
      form.append(field, bar)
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
        const form = el('form', '', 'co-fields unit-add-form')
        const label = el('label', 'Numéros de série (un par ligne, 100 maximum)', 'wide')
        const serials = Object.assign(el('textarea'), { required: true, rows: 5 })
        label.append(serials)
        const btns = el('div', '', 'unit-form-actions wide')
        btns.append(
          button('Annuler', draw, 'nav-pill-link'),
          el('button', 'Enregistrer le lot', 'basket-save'),
        )
        form.append(label, btns)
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
    if ((!item.pool || item.pool === item.id) && !(tags && item.pool) && item.id !== tags?.sold)
      row.append(actions)
    const price = el('form', '', 'co-fields unit-price')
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
    row.insertBefore(price, actions.parentElement ? actions : null)
    units.append(row)
  }
  search.oninput = () => {
    stockQuery = search.value
    const query = normalize(stockQuery.trim())
    const matches = rows.filter(({ filter, choice }) => !(choice.hidden = !filter(query)))
    const selected = matches.find((x) => x.id === chosenGroup) || matches[0]
    for (const x of rows) {
      x.row.hidden = x !== selected
      x.choice.setAttribute('aria-pressed', String(x === selected))
    }
    empty.hidden = !!selected
    layout.hidden = !selected
  }
  search.oninput()
}
$('accountForm').onsubmit = (e) => {
  e.preventDefault()
  if (busy) return
  const username = $('username').value.trim()
  if (staffMode && !username) return lock('Saisissez votre identifiant.')
  api('login', { username, password: $('password').value })
}
$('logout').onclick = signOut
$('refresh').onclick = () => api('dashboard')
window.addEventListener('hashchange', async () => {
  const nextHash = location.hash || '#accueil'
  if (formDirty && nextHash === lastAdminHash) return
  if (formDirty) {
    const leave = await askDecision('Quitter sans enregistrer ?', 'Quitter', {
      message: 'Les modifications apportées à cette page seront perdues.',
      danger: true,
      cancel: 'Rester',
    })
    if ((location.hash || '#accueil') !== nextHash) return
    if (!leave) {
      history.replaceState(null, '', lastAdminHash)
      return
    }
    formDirty = false
  }
  lastAdminHash = nextHash
  draw()
  window.scrollTo(0, 0)
})
window.addEventListener('pageshow', (event) => {
  if (event.persisted) {
    logoutRequired = storedLogout()
    lockForLogout('')
    api('dashboard')
  }
})
