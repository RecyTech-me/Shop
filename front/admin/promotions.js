let editingCampaign = null
const campaignProducts = () => [...catalog.keys()]
const campaignProduct = (id) => campaignProducts().find((p) => p[6] === id)
const promoNames = {
  all: 'Tous les produits',
  only: 'Uniquement',
  except: 'Tous sauf',
  categories: 'Catégories',
}

function scopeSummary(c) {
  const names = (ids) => ids.map((id) => campaignProduct(id)?.[0] || id).join(', ')
  if (c.scope === 'all') return promoNames.all
  if (c.scope === 'categories')
    return (
      c.include.map((i) => categories[i][0]).join(', ') +
      (c.exclude.length ? ' · Sauf ' + names(c.exclude) : '')
    )
  return promoNames[c.scope] + ' ' + names(c.scope === 'only' ? c.include : c.exclude)
}

function showCampaigns() {
  const list = $('promoList')
  list.replaceChildren()
  const header = makeText('div', '', 'promo-record promo-head')
  for (const name of ['Code et produits', 'Réduction', 'Validité', 'Utilisations', 'Statut', ''])
    header.append(makeText('span', name))
  list.append(header)
  const date = (s) => s.split('-').reverse().join('.')
  for (const c of campaigns) {
    const status = campaignState(c)
    const row = makeText('div', '', 'promo-record')
    const details = actionButton('', () => editCampaign(c))
    details.className = 'promo-link'
    const subtitle =
      scopeSummary(c) +
      (c.commission
        ? ' · ' +
          (c.partner
            ? c.partner + ' (' + c.commission / 100 + ' %)'
            : 'Commission ' + c.commission / 100 + ' %')
        : '')
    details.append(makeText('b', c.code), makeText('small', subtitle))
    const discount = makeText(
      'strong',
      c.kind === 'percent' ? c.amount / 100 + ' %' : format(c.amount / 100),
    )
    const validity =
      c.start && c.end
        ? date(c.start) + ' – ' + date(c.end)
        : c.start
          ? 'Dès le ' + date(c.start)
          : c.end
            ? 'Jusqu’au ' + date(c.end)
            : 'Sans limite'
    const dates = makeText('span', validity, 'promo-dates')
    if (c.minimum) dates.append(makeText('small', 'Dès ' + format(c.minimum / 100)))
    const count = makeText('span', String(c.uses) + (c.limit ? ' / ' + c.limit : ''), 'promo-uses')
    count.setAttribute('aria-label', count.textContent + ' utilisations')
    const badge = makeText('span', status, 'stage')
    badge.dataset.tone = status === 'Actif' ? 'ready' : status === 'Planifié' ? 'active' : 'closed'
    const actions = makeText('div', '', 'promo-actions')
    const toggle = actionButton(c.enabled ? 'Désactiver' : 'Activer', () => {
      if (typeof saveCampaign === 'function') return saveCampaign(c, { ...c, enabled: !c.enabled })
      c.enabled = !c.enabled
      showCampaigns()
      notifySaved(c.code + (c.enabled ? ' activé.' : ' désactivé.'))
    })
    actions.append(
      actionButton('Modifier', () => editCampaign(c)),
      toggle,
    )
    row.append(details, discount, dates, count, badge, actions)
    list.append(row)
  }
}

function scopePicker(container, title, items, checked) {
  container.replaceChildren()
  const search = field('Rechercher un produit', '', 'search')
  search.required = false
  const choices = makeText('div', '', 'promo-choices')
  const heading = makeText('div', '', 'promo-picker')
  heading.append(makeText('b', title))
  if (items.length > 7) heading.append(search)
  const selected = new Set(checked)
  for (const [id, name] of items) {
    const input = document.createElement('input')
    input.type = 'checkbox'
    input.value = id
    input.checked = selected.has(id)
    const label = makeText('label', '', 'co-check')
    label.append(input, name)
    choices.append(label)
  }
  search.oninput = () => {
    for (const el of choices.children)
      el.hidden = !normalizeSearch(el.textContent).includes(normalizeSearch(search.value))
  }
  search.onkeydown = (e) => {
    if (e.key === 'Enter') e.preventDefault()
  }
  container.append(heading, choices)
}

function drawScope(c = {}) {
  const mode = $('promoScope').value
  const items = campaignProducts().map((p) => [p[6], p[0]])
  $('promoTarget').replaceChildren()
  $('promoExcept').replaceChildren()
  if (mode === 'categories') {
    scopePicker(
      $('promoTarget'),
      'Catégories éligibles',
      categories.slice(1).map(([name], i) => [String(i + 1), name]),
      c.include,
    )
    scopePicker($('promoExcept'), 'Produits à exclure', items, c.exclude)
  } else if (mode !== 'all') {
    const only = mode === 'only'
    scopePicker(
      $('promoTarget'),
      only ? 'Produits éligibles' : 'Produits exclus',
      items,
      only ? c.include : c.exclude,
    )
  }
  showCoverage()
}

function readScope() {
  const checked = (id) => [...$(id).querySelectorAll('input:checked')].map((x) => x.value)
  const scope = $('promoScope').value
  return {
    scope,
    include: scope === 'except' ? [] : checked('promoTarget'),
    exclude: checked(scope === 'except' ? 'promoTarget' : 'promoExcept'),
  }
}

function showCoverage() {
  const scope = readScope()
  const eligible = campaignProducts().filter((p) => promoEligible(scope, p))
  $('promoCoverage').textContent =
    eligible.length +
    ' produit' +
    (eligible.length === 1 ? ' éligible' : 's éligibles') +
    ' sur ' +
    catalog.size +
    ' · Toutes configurations'
}

function promoUnits() {
  const percent = $('promoKind').value === 'percent'
  $('promoUnit').textContent = percent ? 'Valeur (%)' : 'Valeur (CHF)'
  $('promoValue').max = percent ? 100 : 999999
}

function editCampaign(c) {
  editingCampaign = c || null
  $('promoHeading').textContent = c ? 'Modifier le code' : 'Créer un code'
  $('promoError').textContent = ''
  $('promoName').value = c?.code || ''
  $('promoName').readOnly = typeof saveCampaign === 'function' ? !!c : !!c?.uses
  $('promoKind').value = c?.kind || 'percent'
  $('promoValue').value = c ? c.amount / 100 : ''
  $('promoScope').value = c?.scope || 'all'
  $('promoStart').value = c?.start || ''
  $('promoEnd').value = c?.end || ''
  $('promoLimit').value = c?.limit || ''
  $('promoMinimum').value = c?.minimum ? c.minimum / 100 : ''
  if ($('promoPartner')) $('promoPartner').value = c?.partner || ''
  if ($('promoCommission')) $('promoCommission').value = c?.commission ? c.commission / 100 : ''
  $('promoEnabled').checked = c?.enabled ?? true
  promoUnits()
  drawScope(c)
  $('promoDialog').showModal()
  $('promoDialog').scrollTop = 0
  $('promoName').focus()
}
$('createPromo').onclick = () => editCampaign()
$('cancelPromo').onclick = () => $('promoDialog').close()
$('promoScope').onchange = () => drawScope()
$('promoKind').onchange = promoUnits
$('promoTarget').onchange = $('promoExcept').onchange = showCoverage
$('promoForm').onsubmit = (e) => {
  e.preventDefault()
  const code = cleanCode($('promoName').value)
  const old = editingCampaign
  const c = {
    code,
    kind: $('promoKind').value,
    amount: Math.round($('promoValue').valueAsNumber * 100),
    enabled: $('promoEnabled').checked,
    minimum: Math.round(Number($('promoMinimum').value) * 100),
    limit: Number($('promoLimit').value),
    partner: $('promoPartner')?.value.trim() || '',
    commission: Math.round(Number($('promoCommission')?.value || 0) * 100),
    uses: old?.uses || 0,
    start: $('promoStart').value,
    end: $('promoEnd').value,
    ...readScope(),
  }
  const fail = (message) => {
    $('promoError').textContent = message
    $('promoError').scrollIntoView({ block: 'nearest' })
  }
  if (campaigns.some((other) => other !== old && other.code === code))
    return fail('Ce code existe déjà.')
  if (c.start && c.end && c.end < c.start) return fail('La fin doit être égale ou postérieure au début.')
  if (c.limit && c.limit < c.uses) return fail('Le code a déjà été utilisé ' + c.uses + ' fois.')
  if (c.scope === 'except' && !c.exclude.length)
    return fail('Sélectionnez au moins un produit à exclure.')
  if (!campaignProducts().some((p) => promoEligible(c, p)))
    return fail('Sélectionnez au moins un produit éligible.')
  if (typeof saveCampaign === 'function') return saveCampaign(old, c)
  if (old) Object.assign(old, c)
  else campaigns.unshift(c)
  $('promoDialog').close()
  showCampaigns()
  notifySaved('Code ' + code + ' enregistré.')
}
