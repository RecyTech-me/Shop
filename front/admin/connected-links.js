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
  for (const [id, label, panelId] of [
    ['sales', 'Ventes', 'statsPanels'],
    ['rentals', 'Locations', 'rentalStatsView'],
    ['traffic', 'Trafic', 'trafficView'],
    ['links', 'Liens de partage', 'linksView'],
  ]) {
    const b = button(label, () => {
      analyticsTab = id
      drawStats()
    })
    b.dataset.tab = id
    b.setAttribute('role', 'tab')
    b.setAttribute('aria-controls', panelId)
    tabs.append(b)
  }
  top.after(tabs)

  const rentalStatsView = el('div', '', 'links-view')
  rentalStatsView.id = 'rentalStatsView'
  rentalStatsView.hidden = true

  const trafficView = el('div', '', 'traffic-view')
  trafficView.id = 'trafficView'
  trafficView.hidden = true

  const view = el('div', '', 'links-view')
  view.id = 'linksView'
  view.hidden = true
  $('statsPanels').after(rentalStatsView, trafficView, view)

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
    $('linkSlug').value = $('linkSlug')
      .value.toLowerCase()
      .replace(/[^a-z0-9-]/g, '')
    updatePreview()
  }
  $('linkCancel').onclick = () => dialog.close()
  form.onsubmit = (e) => {
    e.preventDefault()
    api('link', {
      action: editingLinkSlug ? 'update' : 'create',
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
    for (const p of (data?.products || []).filter(
      (x) => (!x.archived && x.published) || x.slug === existing?.target,
    )) {
      sel.add(new Option(p.published ? p.name : p.name + ' (brouillon)', p.slug))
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
  const info = data.shareLinks || { links: [], clicks: [], sources: {}, rentalSources: {} }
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
    if (o.cancelled) continue
    const slug = info.sources?.[o.ref]
    if (!slug) continue
    if ((!from || o.dates[0] >= from) && (!to || o.dates[0] <= to)) {
      ordersBySlug.set(slug, (ordersBySlug.get(slug) || 0) + 1)
      if (o.payment === 'paid') revBySlug.set(slug, (revBySlug.get(slug) || 0) + netReceived(o))
    }
  }
  const rentalsBySlug = new Map()
  for (const d of data.rentalStats?.dossiers || []) {
    if (d.status === 'cancelled') continue
    const slug = info.rentalSources?.[String(d.id)]
    if (!slug) continue
    if ((!from || d.day >= from) && (!to || d.day <= to)) {
      rentalsBySlug.set(slug, (rentalsBySlug.get(slug) || 0) + 1)
      if (d.paid > 0) revBySlug.set(slug, (revBySlug.get(slug) || 0) + d.paid)
    }
  }
  const slugs = new Set([
    ...savedMap.keys(),
    ...clicksBySlug.keys(),
    ...ordersBySlug.keys(),
    ...rentalsBySlug.keys(),
  ])
  const rows = [...slugs]
    .map((slug) => {
      const saved = savedMap.get(slug)
      const clicks = clicksBySlug.get(slug) || 0
      const orders = ordersBySlug.get(slug) || 0
      const rentals = rentalsBySlug.get(slug) || 0
      const revenue = revBySlug.get(slug) || 0
      return { slug, saved, clicks, orders, rentals, conversions: orders + rentals, revenue }
    })
    .sort((a, b) => b.clicks - a.clicks || b.conversions - a.conversions || a.slug.localeCompare(b.slug))

  const totalClicks = rows.reduce((s, r) => s + r.clicks, 0)
  const totalOrders = rows.reduce((s, r) => s + r.orders, 0)
  const totalRentals = rows.reduce((s, r) => s + r.rentals, 0)
  const totalConversions = totalOrders + totalRentals
  const totalRev = rows.reduce((s, r) => s + r.revenue, 0)
  const rate = totalClicks ? ((totalConversions / totalClicks) * 100).toFixed(1) + ' %' : '—'

  view.replaceChildren()
  const kpis = el('div', '', 'links-figures')
  for (const [label, val, hint] of [
    ['Clics', String(totalClicks), 'Visites suivies sur la période'],
    [
      'Conversions attribuées',
      String(totalConversions),
      totalRentals
        ? totalOrders + ' commande(s) · ' + totalRentals + ' location(s)'
        : 'Commandes et locations depuis un lien suivi',
    ],
    ['CA attribué', format(totalRev / 100), 'Encaissements payés (ventes + locations)'],
    ['Conversion', rate, 'Conversions / clics'],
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
    ordersCol.append(
      el('b', String(r.conversions)),
      el('small', r.rentals ? r.orders + ' cmd · ' + r.rentals + ' loc' : 'Cmd'),
    )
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
          await askDecision('Copier le lien', 'Fermer', { copy: url })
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
          async () => {
            if (await askDecision('Supprimer le lien « ' + r.saved.label + ' » ?', 'Supprimer', { danger: true }))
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

function formatShortDay(iso) {
  const [, m, d] = iso.split('-')
  return d ? d + '.' + m : iso
}

function drawTrafficRank(title, entries, emptyText) {
  const card = el('section', '', 'co-panel traffic-card')
  card.append(el('h2', title))
  if (!entries.length) {
    card.append(el('p', emptyText, 'traffic-empty-note'))
    return card
  }
  const max = Math.max(...entries.map(([, n]) => n), 1)
  const list = el('div', '', 'traffic-rank')
  for (const [name, count] of entries) {
    const row = el('div', '', 'traffic-rank-row')
    const head = el('div', '', 'traffic-rank-head')
    head.append(el('span', name), el('b', String(count)))
    const track = el('div', '', 'traffic-rank-bar')
    const fill = el('span')
    fill.style.width = Math.max(4, Math.round((count / max) * 100)) + '%'
    track.append(fill)
    row.append(head, track)
    list.append(row)
  }
  card.append(list)
  return card
}

function drawTrafficView() {
  const view = $('trafficView')
  if (!view || !data) return
  const { from, to } = statsDateRange()
  const info = data.traffic || { daily: [], referrers: [], products: [] }
  const inRange = (d) => (!from || d >= from) && (!to || d <= to)

  const dailyRows = (info.daily || []).filter((r) => inRange(r.day))
  const totalVisitors = dailyRows.reduce((s, r) => s + r.visitors, 0)
  const totalViews = dailyRows.reduce((s, r) => s + r.views, 0)
  const periodOrders = records.filter(
    (o) => !o.cancelled && !o.immediate && !o.archived && inRange(o.dates[0]),
  ).length
  const rate = totalVisitors ? ((periodOrders / totalVisitors) * 100).toFixed(1) + ' %' : '—'

  view.replaceChildren()
  const kpis = el('div', '', 'links-figures')
  for (const [label, val, hint] of [
    ['Visites-jours uniques', String(totalVisitors), 'Somme des visiteurs uniques par jour'],
    ['Pages vues', String(totalViews), 'Visites catalogue et fiches'],
    ['Commandes web', String(periodOrders), 'Hors ventes sur place et annulations'],
    ['Conversion', rate, 'Commandes web / visites-jours'],
  ]) {
    const card = el('div')
    card.append(el('span', label), el('strong', val), el('small', hint))
    kpis.append(card)
  }
  view.append(kpis)

  if (!totalVisitors && !totalViews) {
    const empty = el('div', '', 'co-panel links-empty')
    empty.append(
      el('h2', 'Aucune visite enregistrée sur cette période'),
      el(
        'p',
        'Les visites de la boutique apparaîtront ici automatiquement, sans cookie publicitaire ni stockage d’adresse IP.',
      ),
    )
    view.append(empty)
    return
  }

  // Build daily or monthly buckets for the chart so bars always stay crisp.
  const byDay = new Map(dailyRows.map((r) => [r.day, r]))
  const startDay = from || dailyRows[0]?.day || to
  const endDay = to || dailyRows[dailyRows.length - 1]?.day || startDay
  const spanDays = Math.max(1, Math.round((Date.parse(endDay) - Date.parse(startDay)) / 86400000) + 1)
  const buckets = []
  if (spanDays <= 62) {
    const cur = new Date(startDay + 'T00:00:00Z')
    const end = new Date(endDay + 'T00:00:00Z')
    while (cur <= end) {
      const iso = cur.toISOString().slice(0, 10)
      const hit = byDay.get(iso)
      buckets.push({
        label: formatShortDay(iso),
        full: iso.split('-').reverse().join('.'),
        visitors: hit?.visitors || 0,
        views: hit?.views || 0,
      })
      cur.setUTCDate(cur.getUTCDate() + 1)
    }
  } else {
    const byMonth = new Map()
    for (const r of dailyRows) {
      const ym = r.day.slice(0, 7)
      const prev = byMonth.get(ym) || { visitors: 0, views: 0 }
      prev.visitors += r.visitors
      prev.views += r.views
      byMonth.set(ym, prev)
    }
    for (const [ym, val] of [...byMonth].sort(([a], [b]) => a.localeCompare(b))) {
      const [y, m] = ym.split('-')
      buckets.push({ label: m + '.' + y.slice(2), full: m + '/' + y, ...val })
    }
  }

  const maxV = Math.max(...buckets.map((b) => b.visitors), 1)
  const chartPanel = el('section', '', 'co-panel traffic-chart-panel')
  const chartHead = el('div', '', 'traffic-chart-head')
  chartHead.append(
    el('h2', spanDays <= 62 ? 'Visiteurs uniques par jour' : 'Visiteurs uniques par mois'),
    el('span', 'Pic : ' + maxV + (spanDays <= 62 ? ' / jour' : ' / mois'), 'traffic-peak'),
  )
  const bars = el('div', '', 'traffic-bars')
  for (const b of buckets) {
    const col = el('div', '', 'traffic-bar-col')
    col.title =
      b.full +
      ' · ' +
      b.visitors +
      ' visiteur' +
      (b.visitors > 1 ? 's' : '') +
      ' · ' +
      b.views +
      ' vue' +
      (b.views > 1 ? 's' : '')
    const bar = el('span', '', b.visitors ? 'traffic-bar' : 'traffic-bar zero')
    bar.style.height = b.visitors ? Math.max(8, Math.round((b.visitors / maxV) * 100)) + '%' : '3px'
    col.append(bar)
    bars.append(col)
  }
  const axis = el('div', '', 'traffic-axis')
  const firstLabel = buckets[0]?.label || ''
  const midLabel = buckets.length > 4 ? buckets[Math.floor(buckets.length / 2)].label : ''
  const lastLabel = buckets.length > 1 ? buckets[buckets.length - 1].label : ''
  axis.append(el('span', firstLabel), el('span', midLabel), el('span', lastLabel))
  chartPanel.append(chartHead, bars, axis)
  view.append(chartPanel)

  const refMap = new Map()
  for (const r of info.referrers || []) {
    if (!inRange(r.day)) continue
    const label =
      r.host === 'direct'
        ? 'Accès direct'
        : r.host.startsWith('src:')
          ? 'Lien · ' + r.host.slice(4)
          : r.host
    refMap.set(label, (refMap.get(label) || 0) + r.visits)
  }
  const topRefs = [...refMap].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10)

  const prodNames = new Map((data.products || []).map((p) => [p.slug, p.name]))
  const prodMap = new Map()
  for (const p of info.products || []) {
    if (!inRange(p.day)) continue
    const label = prodNames.get(p.slug) || p.slug
    prodMap.set(label, (prodMap.get(label) || 0) + p.views)
  }
  const topProds = [...prodMap].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10)

  const grid = el('div', '', 'traffic-grid')
  grid.append(
    drawTrafficRank('Sources de trafic', topRefs, 'Aucune source enregistrée.'),
    drawTrafficRank('Produits les plus consultés', topProds, 'Aucune fiche produit consultée.'),
  )
  view.append(
    grid,
    el(
      'p',
      'Mesure respectueuse de la vie privée : empreinte quotidienne anonymisée, sans cookie publicitaire ni conservation d’adresse IP. Les visites administrateur sont exclues.',
      'links-hint',
    ),
  )
}

function drawRentalStatsView() {
  const view = $('rentalStatsView')
  if (!view || !data) return
  view.replaceChildren()
  const all = data?.rentalStats?.dossiers || []
  const { from, to } = statsDateRange()
  const rows = []
  for (const d of all) {
    if (to && d.day > to) continue
    let paid = 0, retained = 0, balance = 0, stripeFee = 0, hasEstFee = false
    let included = !from || d.day >= from
    for (const m of d.movements) {
      if (to && m.day > to) continue
      // The deposit is a closing balance, including funds held before the period.
      if (m.kind === 'receive') balance += m.amount
      if (m.kind === 'refund' || m.kind === 'retain') balance -= m.amount
      if (from && m.day < from) continue
      included = true
      if (m.kind === 'payment') {
        paid += m.amount
        if (m.fee != null) stripeFee += m.fee
        else if (m.method === 'card' && m.amount > 0) {
          stripeFee += Math.round(m.amount * 0.029) + 30
          hasEstFee = true
        }
      }
      if (m.kind === 'refund-payment') paid -= m.amount
      if (m.kind === 'retain') retained += m.amount
    }
    if (included || balance) rows.push({ ...d, paid, stripeFee, netPaid: paid - stripeFee, hasEstFee, retained, balance })
  }
  const paid = rows.reduce((n, d) => n + d.paid, 0)
  const stripeFee = rows.reduce((n, d) => n + d.stripeFee, 0)
  const netPaid = paid - stripeFee
  const hasEstFee = rows.some((d) => d.hasEstFee)
  const retained = rows.reduce((n, d) => n + d.retained, 0)
  const held = rows.reduce((n, d) => n + d.balance, 0)
  const active = rows.filter((d) => ['confirmed', 'out'].includes(d.status)).length
  const done = rows.filter((d) => d.status === 'done').length
  const figures = el('div', '', 'links-figures')
  for (const [label, value, hint] of [
    [
      'Encaissé locations',
      money(paid),
      stripeFee
        ? 'Net : ' + money(netPaid) + ' (frais Stripe ' + (hasEstFee ? 'est. ' : '') + money(stripeFee) + ')'
        : 'Paiements moins remboursements sur la période',
    ],
    ['Retenues caution', money(retained), 'Dommages ou frais retenus'],
    ['Cautions détenues', money(held), 'Solde en fin de période'],
    ['Actives / terminées', active + ' / ' + done, rows.length + ' dossier(s) au total'],
  ]) {
    const card = el('div')
    card.append(el('span', label), el('strong', value), el('small', hint))
    figures.append(card)
  }
  view.append(figures)
  if (!rows.length) {
    const empty = el('div', '', 'co-panel links-empty')
    empty.append(
      el('h2', 'Aucun dossier de location sur cette période'),
      el('p', 'Les dossiers créés, les opérations et les cautions encore détenues apparaîtront ici.'),
    )
    view.append(empty)
  } else {
    const wrap = el('div', '', 'orders-table rental-stats-table')
    const head = el('div', '', 'rental-stats-row rental-stats-head')
    for (const h of ['Dossier', 'Période', 'Statut', 'Total', 'Encaissé', 'Caution détenue', 'Retenue'])
      head.append(el('span', h))
    wrap.append(head)
    const fmtD = (d) => (d ? d.split('-').reverse().join('.') : '')
    const numCell = (val, label) => {
      const c = el('span', '', 'link-num')
      c.append(el('b', val), el('small', label))
      return c
    }
    for (const d of rows) {
      const r = el('div', '', 'rental-stats-row')
      const main = el('span', '', 'link-main')
      const link = el('a', (d.ref || 'L-' + d.id) + ' · ' + d.client)
      link.href = '#locations/dossiers/' + d.id
      main.append(link, el('small', d.units + ' appareil(s) · créé le ' + fmtD(d.day)))
      const period = el('span', fmtD(d.start) + ' → ' + fmtD(d.end), 'link-dest')
      const status = el('span', '', 'rental-stats-status')
      const badge = el('span', d.label, 'badge')
      badge.dataset.tone =
        typeof rentBadgeTone === 'function' ? rentBadgeTone(d.status) : 'muted'
      status.append(badge)
      r.append(
        main,
        period,
        status,
        numCell(money(d.total), 'Total'),
        numCell(money(d.paid), 'Encaissé'),
        numCell(money(d.balance), 'Caution'),
        numCell(money(d.retained), 'Retenue'),
      )
      wrap.append(r)
    }
    view.append(wrap)
  }
  $('statsExport').disabled = !rows.length
  $('statsExport').onclick = () => {
    const esc = (v) => '"' + String(v ?? '').replaceAll('"', '""') + '"'
    const lines = [
      ['Dossier', 'Client', 'Création', 'Début', 'Fin', 'Statut', 'Appareils', 'Total CHF', 'Encaissé brut CHF', 'Frais Stripe CHF', 'Encaissé net sur la période CHF', 'Caution en fin de période CHF', 'Retenue sur la période CHF', 'Pénalité CHF'],
      ...rows.map((d) => [
        d.ref || 'L-' + d.id,
        d.client,
        d.day,
        d.start,
        d.end,
        d.label,
        d.units,
        (d.total / 100).toFixed(2),
        (d.paid / 100).toFixed(2),
        (d.stripeFee / 100).toFixed(2),
        (d.netPaid / 100).toFixed(2),
        (d.balance / 100).toFixed(2),
        (d.retained / 100).toFixed(2),
        (d.penalty / 100).toFixed(2),
      ]),
    ]
    const blob = new Blob(['\ufeff' + lines.map((l) => l.map(esc).join(';')).join('\n')], {
      type: 'text/csv;charset=utf-8',
    })
    const a = Object.assign(el('a'), { href: URL.createObjectURL(blob), download: 'recytech-locations.csv' })
    a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 1000)
  }
}

const baseDrawStats = drawStats
const baseExportClick = $('statsExport').onclick
drawStats = function () {
  setupLinksUI()
  const custom = $('statsPeriod').value === 'custom'
  for (const id of ['statsFrom', 'statsTo']) $(id).parentElement.hidden = !custom
  const isSales = analyticsTab === 'sales'
  const isRentals = analyticsTab === 'rentals'
  const isTraffic = analyticsTab === 'traffic'
  const isLinks = analyticsTab === 'links'
  for (const b of $('statsTabs').children) {
    const active = b.dataset.tab === analyticsTab
    b.setAttribute('aria-selected', String(active))
    b.classList.toggle('active', active)
  }
  $('statsTitle').textContent = isLinks
    ? 'Liens de partage'
    : isTraffic
      ? 'Trafic de la boutique'
      : isRentals
        ? 'Statistiques des locations'
        : 'Statistiques des ventes'
  $('statsMethod').closest('label').hidden = !isSales
  if ($('statsDateMode')) $('statsDateMode').closest('label').hidden = !isSales
  $('statsExport').hidden = !(isSales || isRentals)
  $('newShareLink').hidden = !isLinks
  $('statsCount').hidden = !isSales
  $('statsPanels').hidden = !isSales
  $('rentalStatsView').hidden = !isRentals
  $('trafficView').hidden = !isTraffic
  $('linksView').hidden = !isLinks
  if (isSales) $('statsExport').onclick = baseExportClick
  if (isLinks) drawLinksView()
  else if (isTraffic) drawTrafficView()
  else if (isRentals) drawRentalStatsView()
  else baseDrawStats()
}
