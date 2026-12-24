const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')

function cssVersion() {
  const file = path.resolve(__dirname, '../front/dist/index.css')
  if (!fs.existsSync(file)) return ''
  return (
    '?v=' + crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex').slice(0, 10)
  )
}

const PREFIX = '/association-documents'
const GROUPS = {
  committee: {
    title: 'Documents du comité',
    documents: [
      ['pv-comité-04.04.2025.pdf', 'Procès-verbal du comité du 4 avril 2025'],
      ['pv-comité-02.05.2025.pdf', 'Procès-verbal du comité du 2 mai 2025'],
      ['pv-comité-05.12.2025.pdf', 'Procès-verbal du comité du 5 décembre 2025'],
      ['pv-comité-09.05.2026.pdf', 'Procès-verbal du comité du 9 mai 2026'],
    ],
  },
  'general-meeting': {
    title: 'Documents des assemblées générales',
    documents: [['pv-ag-constitutive.pdf', 'Procès-verbal de l’assemblée générale constitutive']],
  },
}

const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

function renderPage(groupKey) {
  const group = GROUPS[groupKey]
  const items = group.documents
    .map(
      ([file, label], i) =>
        '<li style="padding:14px 0;' +
        (i ? 'border-top:1px solid var(--line);' : '') +
        'display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap">' +
        '<span>' +
        esc(label) +
        '</span>' +
        '<a class="basket-save" href="' +
        PREFIX +
        '/' +
        groupKey +
        '/' +
        encodeURIComponent(file) +
        '" target="_blank" rel="noopener">Ouvrir le PDF</a></li>',
    )
    .join('')
  const nav = [
    ['committee', 'Comité', PREFIX + '/committee'],
    ['general-meeting', 'Assemblées générales', PREFIX + '/general-meeting'],
  ]
    .map(
      ([k, label, href]) =>
        '<a class="chip' +
        (k === groupKey ? ' active' : '') +
        '" href="' +
        href +
        '">' +
        esc(label) +
        '</a>',
    )
    .join('')
  return `<!doctype html>
<html lang="fr-CH"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>RecyTech — ${esc(group.title)}</title>
<link rel="icon" href="/assets/logo-paper.svg" type="image/svg+xml">
<link rel="stylesheet" href="/index.css${cssVersion()}">
</head><body>
<header><div class="shell nav" style="height:auto;min-height:76px;padding-block:12px;flex-wrap:wrap;gap:8px 16px">
<a class="brand" href="/#catalogue"><img src="/assets/logo-footer.svg" alt="">RecyTech</a>
<nav class="header-right" aria-label="Navigation" style="gap:4px 12px;flex-wrap:wrap">
<a href="/admin" style="display:inline-flex;align-items:center;min-height:44px;padding:0 10px;font-weight:700;color:var(--green)">Administration</a>
<a href="/" style="display:inline-flex;align-items:center;min-height:44px;padding:0 10px;font-weight:700;color:var(--green)">Boutique</a>
</nav></div></header>
<main id="main" class="shell" style="padding:28px 0 64px">
<a class="back-link" href="/admin"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>Retour à l’administration</a>
<h1 style="margin:8px 0 8px;font-size:clamp(30px,4vw,46px);line-height:1.08;letter-spacing:-1.2px">${esc(group.title)}</h1>
<p style="color:var(--muted);margin:0 0 20px">Espace privé · Association RecyTech</p>
<nav style="display:flex;gap:10px;flex-wrap:wrap;margin:0 0 22px" aria-label="Catégories de documents">${nav}
<a class="chip" href="https://recytech.me/documents/statutes/statuts-recytech.pdf" target="_blank" rel="noopener">Statuts (publics) ↗</a>
</nav>
<section class="co-panel" style="padding-block:12px">
<ul style="list-style:none;margin:0;padding:0">${items}</ul>
</section>
</main></body></html>`
}

function handle(req, res, headers, url, isAdmin, documentsDir) {
  if (url !== PREFIX && !url.startsWith(PREFIX + '/')) return false
  const privateHeaders = {
    ...headers,
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow, noarchive',
  }
  if (!['GET', 'HEAD'].includes(req.method)) {
    res.writeHead(405, { ...privateHeaders, Allow: 'GET, HEAD' })
    res.end()
    return true
  }
  if (!isAdmin()) {
    res.writeHead(302, { ...privateHeaders, Location: '/admin' })
    res.end()
    return true
  }
  if (url === PREFIX || url === PREFIX + '/') {
    res.writeHead(302, { ...privateHeaders, Location: PREFIX + '/committee' })
    res.end()
    return true
  }
  const rest = url.slice(PREFIX.length + 1)
  const parts = rest.split('/')
  const groupKey = parts[0]
  const group = Object.hasOwn(GROUPS, groupKey) ? GROUPS[groupKey] : null
  if (!group || parts.length > 2) {
    res.writeHead(404, { ...privateHeaders, 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Document introuvable.')
    return true
  }
  if (parts.length === 1 || parts[1] === '') {
    const html = Buffer.from(renderPage(groupKey))
    res.writeHead(200, {
      ...privateHeaders,
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Length': html.length,
    })
    res.end(req.method === 'HEAD' ? undefined : html)
    return true
  }
  let filename
  try {
    filename = decodeURIComponent(parts[1])
  } catch {
    res.writeHead(400, { ...privateHeaders, 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Nom de document invalide.')
    return true
  }
  const entry = group.documents.find(([name]) => name === filename)
  if (!entry || !documentsDir) {
    res.writeHead(404, { ...privateHeaders, 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Document introuvable.')
    return true
  }
  const base = path.resolve(documentsDir, groupKey)
  const target = path.resolve(base, entry[0])
  if (!target.startsWith(base + path.sep) || !fs.existsSync(target)) {
    res.writeHead(404, { ...privateHeaders, 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('Document introuvable.')
    return true
  }
  const pdf = fs.readFileSync(target)
  res.writeHead(200, {
    ...privateHeaders,
    'Content-Type': 'application/pdf',
    'Content-Disposition': 'inline; filename="' + encodeURIComponent(entry[0]) + '"',
    'Content-Length': pdf.length,
  })
  res.end(req.method === 'HEAD' ? undefined : pdf)
  return true
}

module.exports = { GROUPS, handle, renderPage }
