// Tracked share links dashboard integrated inside #analytics (#statistiques).
let analyticsTab = 'sales'
let editingLinkSlug = ''

function setupLinksUI() {
  if ($('statsTabs')) return
  const top = $('analytics').querySelector('.orders-top')
  const createBtn = button('+ Nouveau lien', () => openLinkDialog(), 'basket-save')
  createBtn.id = 'newShareLink'
  createBtn.hidden = true
  top.append(createBtn)

  const tabs = el('div', '', 'stats-tabs')
  tabs.id = 'statsTabs'
  tabs.setAttribute('role', 'tablist')
  for (const [id, label] of [
    ['sales', 'Ventes'],
    ['links', 'Liens de partage'],
  ]) {
    const b = button(label, () => {
      analyticsTab = id
      drawStats()
    })
    b.dataset.tab = id
    b.setAttribute('role', 'tab')
    tabs.append(b)
  }
  top.after(tabs)

  const view = el('div', '', 'links-view')
  view.id = 'linksView'
  view.hidden = true
  $('statsPanels').after(view)

  const dialog = el('dialog')
  dialog.id = 'linkDialog'
  dialog.setAttribute('aria-labelledby', 'linkDialogTitle')
  const form = el('form', '', 'co-panel')
  form.id = 'linkForm'
  form.method = 'dialog'
  form.innerHTML =
    '<h2 id="linkDialogTitle">Nouveau lien de partage</h2>' +
    '<div class="co-fields">' +
    '<label class="wide">Nom du lien<input id="linkLabel" required maxlength="80" placeholder="Ex. Instagram bio, Flyer Noël"></label>' +
    '<label class="wide">Identifiant court<div class="link-slug-wrap"><span>/r/</span><input id="linkSlug" required maxlength="50" pattern="[a-z0-9][a-z0-9-]*" placeholder="instagram" autocapitalize="none" spellcheck="false"></div></label>' +
    '<label class="wide">Destination<select id="linkTarget"></select></label>' +
    '</div>' +
    '<p id="linkPreview" class="link-preview"></p>' +
    '<div class="mail-buttons"><button type="button" id="linkCancel">Annuler</button><button class="basket-save" type="submit">Enregistrer</button></div>'
  dialog.append(form)
  $('analytics').append(dialog)

  const slugify = (s) =>
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 50)

  let manualSlug = false
  const updatePreview = () => {
    const slug = $('linkSlug').value.trim().toLowerCase()
    $('linkPreview').textContent = slug ? location.origin + '/r/' + slug : ''
  }
  $('linkLabel').oninput = () => {
    if (!editingLinkSlug && !manualSlug) {
      $('linkSlug').value = slugify($('linkLabel').value)
    }
    updatePreview()
  }
  $('linkSlug').oninput = () => {
    manualSlug = true
    $('linkSlug').value = $('linkSlug').value.toLowerCase().replace(/[^a-z0-9-]/g, '')
    updatePreview()
  }
  $('linkCancel').onclick = () => dialog.close()
  form.onsubmit = (e) => {
    e.preventDefault()
    api('link', {
      action: 'save',
      label: $('linkLabel').value.trim(),
      slug: $('linkSlug').value.trim().toLowerCase(),
      target: $('linkTarget').value,
    })
  }
  dialog.resetState = (existing) => {
    editingLinkSlug = existing?.slug || ''
    manualSlug = !!existing
    $('linkDialogTitle').textContent = existing ? 'Modifier le lien' : 'Nouveau lien de partage'
    $('linkLabel').value = existing?.label || ''
    $('linkSlug').value = existing?.slug || ''
    $('linkSlug').readOnly = !!existing
    const sel = $('linkTarget')
    sel.replaceChildren(new Option('Catalogue complet', ''))
    for (const p of (data?.products || []).filter((x) => !x.archived)) {
      sel.add(new Option(p.name, p.slug))
    }
    sel.value = existing?.target || ''
    updatePreview()
  }
}

function openLinkDialog(existing = null) {
  setupLinksUI()
  const dialog = $('linkDialog')
  dialog.resetState(existing)
  dialog.showModal()
  $('linkLabel').focus()
}

function statsDateRange() {
  const period = $('statsPeriod').value,
    custom = period === 'custom',
    today = todayCH()
  let from = custom ? $('statsFrom').value : '',
    to = custom ? $('statsTo').value : today
  if (!custom && period !== 'all') {
    const d = new Date(today)
    d.setUTCDate(d.getUTCDate() - Number(period) + 1)
    from = d.toISOString().slice(0, 10)
  }
  return { from, to }
}

function drawLinksView() {
  const view = $('linksView')
  if (!view || !data) return
  const { from, to } = statsDateRange()
  const info = data.shareLinks || { links: [], clicks: [], sources: {} }
  const savedMap = new Map(info.links.map((l) => [l.slug, l]))
  const clicksBySlug = new Map()
  for (const c of info.clicks || []) {
    if ((!from || c.day >= from) && (!to || c.day <= to)) {
      clicksBySlug.set(c.slug, (clicksBySlug.get(c.slug) || 0) + c.clicks)
    }
  }
  const ordersBySlug = new Map()
  const revBySlug = new Map()
  for (const o of records) {
    const slug = info.sources?.[o.ref]
    if (!slug) continue
    if ((!from || o.dates[0] >= from) && (!to || o.dates[0] <= to)) {
      ordersBySlug.set(slug, (ordersBySlug.get(slug) || 0) + 1)
      if (o.payment === 'paid') revBySlug.set(slug, (revBySlug.get(slug) || 0) + netReceived(o))
    }
  }
  const slugs = new Set([...savedMap.keys(), ...clicksBySlug.keys(), ...ordersBySlug.keys()])
  const rows = [...slugs]
    .map((slug) => {
      const saved = savedMap.get(slug)
      const clicks = clicksBySlug.get(slug) || 0
      const orders = ordersBySlug.get(slug) || 0
      const revenue = revBySlug.get(slug) || 0
      return { slug, saved, clicks, orders, revenue }
    })
    .sort((a, b) => b.clicks - a.clicks || b.orders - a.orders || a.slug.localeCompare(b.slug))

  const totalClicks = rows.reduce((s, r) => s + r.clicks, 0)
  const totalOrders = rows.reduce((s, r) => s + r.orders, 0)
  const totalRev = rows.reduce((s, r) => s + r.revenue, 0)
  const rate = totalClicks ? ((totalOrders / totalClicks) * 100).toFixed(1) + ' %' : '—'

  view.replaceChildren()
  const kpis = el('div', '', 'links-figures')
  for (const [label, val, hint] of [
    ['Clics', String(totalClicks), 'Visites suivies sur la période'],
    ['Commandes attribuées', String(totalOrders), 'Passées depuis un lien suivi'],
    ['CA attribué', format(totalRev / 100), 'Encaissements nets payés'],
    ['Conversion', rate, 'Commandes / clics'],
  ]) {
    const card = el('div')
    card.append(el('span', label), el('strong', val), el('small', hint))
    kpis.append(card)
  }
  view.append(kpis)

  if (!rows.length) {
    const empty = el('div', '', 'co-panel links-empty')
    empty.append(
      el('h2', 'Aucun lien suivi pour le moment'),
      el(
        'p',
        'Créez un lien court (/r/instagram, /r/flyer-noel…) pour suivre les clics et les commandes depuis chaque source.',
      ),
      button('+ Créer un premier lien', () => openLinkDialog(), 'basket-save'),
    )
    view.append(empty)
    return
  }

  const table = el('div', '', 'orders-table links-table')
  const head = el('div', '', 'link-row link-head')
  for (const col of ['Lien', 'Destination', 'Clics', 'Commandes', 'CA attribué', 'Actions'])
    head.append(el('span', col))
  table.append(head)

  const prodNames = new Map((data.products || []).map((p) => [p.slug, p.name]))
  for (const r of rows) {
    const row = el('div', '', 'link-row')
    const url = r.saved
      ? location.origin + '/r/' + r.slug
      : location.origin + '/?src=' + encodeURIComponent(r.slug)
    const infoCol = el('span', '', 'link-main')
    infoCol.append(
      el('b', r.saved ? r.saved.label : r.slug),
      el('small', r.saved ? '/r/' + r.slug : 'Source libre · ?src=' + r.slug),
    )
    const destCol = el(
      'span',
      r.saved?.target ? prodNames.get(r.saved.target) || r.saved.target : 'Catalogue',
      'link-dest',
    )
    const clicksCol = el('span', '', 'link-num')
    clicksCol.append(el('b', String(r.clicks)), el('small', 'Clics'))
    const ordersCol = el('span', '', 'link-num')
    ordersCol.append(el('b', String(r.orders)), el('small', 'Cmd'))
    const revCol = el('span', '', 'link-num')
    revCol.append(el('b', format(r.revenue / 100)), el('small', 'CA'))

    const actions = el('span', '', 'link-actions')
    const copyBtn = button(
      'Copier',
      async () => {
        try {
          await navigator.clipboard?.writeText(url)
          copyBtn.textContent = 'Copié ✓'
          setTimeout(() => {
            copyBtn.textContent = 'Copier'
          }, 1800)
        } catch {
          prompt('Lien à copier :', url)
        }
      },
      'nav-pill-link',
    )
    actions.append(copyBtn)
    if (r.saved) {
      actions.append(
        button('Modifier', () => openLinkDialog(r.saved), 'nav-pill-link'),
        button(
          'Supprimer',
          () => {
            if (confirm('Supprimer le lien « ' + r.saved.label + ' » ?'))
              api('link', { action: 'delete', slug: r.slug })
          },
          'link-delete',
        ),
      )
    }
    row.append(infoCol, destCol, clicksCol, ordersCol, revCol, actions)
    table.append(row)
  }
  view.append(
    table,
    el(
      'p',
      'Astuce : vous pouvez aussi partager directement ' +
        location.origin +
        '/?src=nom-source sans créer de lien au préalable. Aucune donnée personnelle ni adresse IP n’est enregistrée.',
      'links-hint',
    ),
  )
}

const baseDrawStats = drawStats
drawStats = function () {
  setupLinksUI()
  const isLinks = analyticsTab === 'links'
  for (const b of $('statsTabs').children) {
    const active = b.dataset.tab === analyticsTab
    b.setAttribute('aria-selected', String(active))
    b.classList.toggle('active', active)
  }
  $('statsTitle').textContent = isLinks ? 'Liens de partage' : 'Statistiques des ventes'
  $('statsMethod').closest('label').hidden = isLinks
  $('statsExport').hidden = isLinks
  $('newShareLink').hidden = !isLinks
  $('statsCount').hidden = isLinks
  $('statsPanels').hidden = isLinks
  $('linksView').hidden = !isLinks
  if (isLinks) drawLinksView()
  else baseDrawStats()
}
