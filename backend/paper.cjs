const PDF = require('pdfkit')
const sharp = require('sharp')
const path = require('node:path')
const asset = (name) => path.join(__dirname, '../front/assets', name)
const ink = '#103328',
  green = '#08764b',
  muted = '#465f55',
  line = '#ccd9cd'
const money = (n) => (n / 100).toFixed(2) + ' CHF'
const join = (...parts) => parts.filter(Boolean).join('\n')
const methods = {
  cash: 'Espèces',
  card: 'Carte bancaire',
  transfer: 'Virement bancaire',
  bitcoin: 'Bitcoin',
  manual: 'Vente manuelle',
}
let logo

async function pdf({ order: o, issuer: i, subtotal, saving }, invoice, label = null) {
  logo ??= await sharp(asset('logo-paper.svg')).resize(150).png().toBuffer()
  const title = label !== null ? 'Étiquette d’adresse' : invoice ? 'Facture' : 'Bon de livraison'
  const doc = new PDF({
    size: label !== null ? [(105 * 72) / 25.4, (148 * 72) / 25.4] : 'A4',
    margin: 0,
    info: { Title: title + ' · ' + o.ref, Author: i.name },
  })
  doc
    .registerFont('body', path.join(__dirname, 'fonts/dm-sans.ttf'))
    .registerFont('head', path.join(__dirname, 'fonts/bricolage-grotesque.ttf'))
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  const x = label !== null ? 18 : 45,
    right = doc.page.width - x,
    w = right - x,
    bottom = doc.page.height - x
  const font = (size, bold) => doc.font(bold ? 'head' : 'body').fontSize(size)
  const height = (s, width, size, bold = false) => font(size, bold).heightOfString(s, { width })
  function write(s, left, y, width, size = 11, bold = false, color = ink, align = 'left') {
    if (!s) return y
    font(size, bold).fillColor(color).text(s, left, y, { width, align })
    return doc.y
  }
  const rule = (y, color = line, weight = 0.8, left = x) =>
    doc.lineWidth(weight).moveTo(left, y).lineTo(right, y).stroke(color)
  const customer = [o.firstName, o.lastName].filter(Boolean).join(' ')
  const city = [o.postal, o.town].filter(Boolean).join(' ')
  if (label !== null) {
    doc
      .rect(5, 5, doc.page.width - 10, doc.page.height - 10)
      .lineWidth(0.6)
      .stroke(ink)
    doc.image(logo, x, 18, { width: 27 })
    write(title, x + 34, 22, w - 34, 16, true, green)
    rule(56)
    write('EXPÉDITEUR', x, 68, w, 8, true, muted)
    const from = join(i.name, i.sender || i.billing)
    let size = 10
    while (size > 6 && height(from, w, size) > 91) size -= 0.5
    let y = write(from, x, 83, w, size)
    rule(y + 12)
    y = write('DESTINATAIRE', x, Math.max(y + 34, 174), w, 8, true, muted) + 10
    const address = join(o.street, city)
    size = 16
    while (size > 6 && height(customer, w, size, true) + height(address, w, size) > bottom - y - 50)
      size -= 0.5
    y = write(customer, x, y, w, size, true)
    write(address, x, y, w, size)
    rule(bottom - 41)
    write(
      'Commande ' +
        o.ref +
        (o.parcels.length > 1 ? ' · Colis ' + (label + 1) + '/' + o.parcels.length : ''),
      x,
      bottom - 34,
      w,
      10,
      true,
    )
    write('À affranchir · Aucun code-barres postal inclus', x, bottom - 17, w, 9, false, muted)
    doc.end()
    return finished
  }
  const half = w / 2 - 8
  doc.image(logo, x, x, { width: 29 })
  const brandEnd = write(i.name, x + 36, x + 1, half - 36, 22, true)
  const leftEnd = write(
    join(i.billing, i.support),
    x,
    Math.max(brandEnd, x + 30) + 5,
    half,
    10,
    false,
    muted,
  )
  write(title, right - half, x + 1, half, 22, true, ink, 'right')
  const rightEnd = write('Commande ' + o.ref, right - half, x + 35, half, 10, false, muted, 'right')
  let y = Math.max(leftEnd, rightEnd) + 18
  rule(y, green, 1.7)
  y += 19
  const bill = invoice && o.billStreet
  const mode = invoice
    ? [methods[o.method], { paid: 'Payé', due: 'En attente', refunded: 'Remboursé' }[o.payment]]
        .filter(Boolean)
        .join(' · ')
    : o.pickup
      ? 'Retrait sur rendez-vous'
      : 'Expédition'
  const next =
    Math.max(
      write(
        invoice ? 'Facturation' : o.pickup ? 'Retrait' : 'Livraison',
        x,
        y,
        half,
        11,
        true,
        green,
      ),
      write(mode, right - half, y, half, 11, true, green, 'right'),
    ) + 4
  const to = join(
    (invoice && o.billName) || customer,
    bill ? o.billStreet : !o.pickup && o.street,
    bill ? [o.billPostal, o.billTown].filter(Boolean).join(' ') : !o.pickup && city,
  )
  y =
    Math.max(
      write(to, x, next, half),
      write(
        'Commande du ' + o.dates[0].split('-').reverse().join('.'),
        right - half,
        next,
        half,
        10,
        false,
        muted,
        'right',
      ),
    ) + 24
  const qty = right - (invoice ? 147 : 56),
    width = qty - x - 18
  function table() {
    doc.rect(x, y, w, 28).fill('#eff5ec')
    write('Article', x + 8, y + 7, width, 10, true)
    write('Qté', qty, y + 7, 48, 10, true, ink, 'center')
    if (invoice) write('Montant', right - 96, y + 7, 88, 10, true, ink, 'right')
    y += 28
  }
  function page() {
    doc.addPage()
    write(i.name, x, x, half, 13, true, green)
    write(title + ' · ' + o.ref, right - half, x, half, 10, true, ink, 'right')
    y = x + 28
  }
  if (y > bottom - 75) page()
  table()
  function article(name, detail, n, amount) {
    const h = height(name, width, 11, true) + (detail ? height(detail, width, 10) + 3 : 0) + 20
    if (y + h > bottom) {
      page()
      table()
    }
    const end = write(name, x + 8, y + 10, width, 11, true)
    if (detail) write(detail, x + 8, end + 3, width, 10, false, muted)
    write(String(n), qty, y + 10, 48, 11, false, ink, 'center')
    if (invoice) write(money(amount), right - 96, y + 10, 88, 11, false, ink, 'right')
    y += h
    rule(y)
  }
  for (const l of o.lines) {
    article(
      l.name,
      l.configuration === 'Configuration standard' ? '' : l.configuration,
      l.quantity,
      l.amount ?? Math.round(l.unit * 100) * l.quantity,
    )
    if (l.addons?.length) {
      for (const a of l.addons) {
        const qty =
          l.addonCents && l.addons.length === 1 && l.addonCents === a.cents ? 1 : l.quantity
        article(a.label, l.name, qty, a.cents * qty)
      }
    } else if (l.accessory) article('Câble vidéo', l.name, 1, 500)
  }
  if (invoice) {
    const rows = [['Sous-total', subtotal]]
    if (o.manualCents) rows.push(['Remise manuelle', -o.manualCents])
    if (o.promo) rows.push(['Code ' + o.promo.code, -o.promo.cents])
    if (saving) rows.push(['Remise de paiement', -saving])
    if (!o.pickup) rows.push(['Livraison', Math.round(o.fee * 100)])
    const bank =
      o.payment === 'due' && o.method === 'transfer' && i.iban
        ? join(i.holder, i.bank, 'IBAN ' + i.iban, i.bic && 'BIC ' + i.bic, 'Référence ' + o.ref)
        : ''
    const sumX = right - 246
    const needed = rows.reduce((n, [k]) => n + Math.max(22, height(k, 145, 11) + 6), 0) + 65
    if (y + Math.max(needed, height(bank, half, 10) + 20) > bottom) page()
    y += 18
    if (bank) write(bank, x, y, half, 10, false, muted)
    for (const [key, value] of rows) {
      const end = write(key, sumX, y, 145)
      write(money(value), right - 100, y, 100, 11, false, ink, 'right')
      y = Math.max(end + 6, y + 22)
    }
    rule(y, green, 1.5, sumX)
    write('Total', sumX, y + 9, 80, 15, true, green)
    write(money(o.totalCents), right - 160, y + 9, 160, 15, true, green, 'right')
  }
  doc.end()
  return finished
}

async function rentalPdf({ rental: r, issuer: i, slots = [], label = '' }) {
  logo ??= await sharp(asset('logo-paper.svg')).resize(150).png().toBuffer()
  // A method is selected on acceptance. Cancellation alone says nothing about acceptance.
  const title = r.method ? 'Contrat de location' : r.terms ? 'Devis de location' : 'Demande de location'
  const ref = r.ref || 'L-' + r.id
  const fmt = (d) => (d ? String(d).split('-').reverse().join('.') : '')
  const doc = new PDF({
    size: 'A4',
    margin: 0,
    info: { Title: title + ' · ' + ref, Author: i.name },
  })
  doc
    .registerFont('body', path.join(__dirname, 'fonts/dm-sans.ttf'))
    .registerFont('head', path.join(__dirname, 'fonts/bricolage-grotesque.ttf'))
  const chunks = []
  const finished = new Promise((resolve, reject) => {
    doc.on('data', (c) => chunks.push(c))
    doc.on('end', () => resolve(Buffer.concat(chunks)))
    doc.on('error', reject)
  })
  const x = 45,
    right = doc.page.width - x,
    w = right - x,
    bottom = doc.page.height - x
  const font = (size, bold) => doc.font(bold ? 'head' : 'body').fontSize(size)
  const height = (s, width, size, bold = false) => font(size, bold).heightOfString(s, { width })
  function write(s, left, y, width, size = 11, bold = false, color = ink, align = 'left') {
    if (!s) return y
    font(size, bold).fillColor(color).text(s, left, y, { width, align })
    return doc.y
  }
  const rule = (y, color = line, weight = 0.8, left = x) =>
    doc.lineWidth(weight).moveTo(left, y).lineTo(right, y).stroke(color)
  const half = w / 2 - 8
  doc.image(logo, x, x, { width: 29 })
  const brandEnd = write(i.name, x + 36, x + 1, half - 36, 22, true)
  const leftEnd = write(
    join(i.billing, i.support),
    x,
    Math.max(brandEnd, x + 30) + 5,
    half,
    10,
    false,
    muted,
  )
  write(title, right - half, x + 1, half, 22, true, ink, 'right')
  const rightEnd = write(
    'Dossier ' + ref + (label ? ' · ' + label : ''),
    right - half,
    x + 35,
    half,
    10,
    false,
    muted,
    'right',
  )
  let y = Math.max(leftEnd, rightEnd) + 18
  rule(y, green, 1.7)
  y += 18
  const c = r.contact || {}
  const clientCol = write(
    join(c.name, c.email, c.phone, c.address),
    x,
    write('Locataire', x, y, half, 11, true, muted) + 5,
    half,
    10,
  )
  const termsMap = {
    advance: 'Paiement intégral à l’avance',
    part: 'Acompte puis solde à la remise',
    pickup: 'Paiement au retrait',
    invoice: 'Sur facture',
  }
  const infoCol = write(
    join(
      'Du ' + fmt(r.start) + ' au ' + fmt(r.end),
      r.terms ? termsMap[r.terms] : '',
      r.method ? 'Moyen : ' + (methods[r.method] || r.method) : '',
      r.expires
        ? 'Échéance : ' + new Date(r.expires).toLocaleString('fr-CH', { timeZone: 'Europe/Zurich' })
        : '',
    ),
    right - half,
    write('Période et conditions', right - half, y, half, 11, true, muted, 'right') + 5,
    half,
    10,
    false,
    ink,
    'right',
  )
  y = Math.max(clientCol, infoCol) + 22
  const qtyX = right - 150
  const page = () => {
    doc.addPage()
    y = x
    doc.rect(x, y, w, 24).fill('#f4f9f0')
    write('Matériel / Prestation', x + 8, y + 7, qtyX - x - 14, 10, true, muted)
    write('Qté', qtyX, y + 7, 48, 10, true, muted, 'center')
    write('Montant', right - 96, y + 7, 88, 10, true, muted, 'right')
    y += 24
    rule(y)
  }
  doc.rect(x, y, w, 24).fill('#f4f9f0')
  write('Matériel / Prestation', x + 8, y + 7, qtyX - x - 14, 10, true, muted)
  write('Qté', qtyX, y + 7, 48, 10, true, muted, 'center')
  write('Montant', right - 96, y + 7, 88, 10, true, muted, 'right')
  y += 24
  rule(y)
  const addRow = (name, sub, n, amount) => {
    const h = Math.max(
      30,
      height(name, qtyX - x - 16, 11, true) + (sub ? height(sub, qtyX - x - 16, 9) + 4 : 0) + 16,
    )
    if (y + h > bottom - 40) page()
    const end = write(name, x + 8, y + 8, qtyX - x - 16, 11, true)
    if (sub) write(sub, x + 8, end + 3, qtyX - x - 16, 9, false, muted)
    write(String(n), qtyX, y + 8, 48, 11, false, ink, 'center')
    write(money(amount), right - 96, y + 8, 88, 11, false, ink, 'right')
    y += h
    rule(y)
  }
  const serviceNames = { delivery: 'Livraison', collection: 'Récupération', setup: 'Installation' }
  ;(r.groups || []).forEach((g, idx) => {
    const serials = slots
      .filter((s) => s.group === idx)
      .map((s) => s.identifier + (s.variantLabel && s.variantLabel !== 'Configuration standard' ? ' (' + s.variantLabel + ')' : ''))
    const sub = [
      g.variantLabel && g.variantLabel !== 'Configuration standard' ? g.variantLabel : '',
      g.os ? [g.os, g.language, 'Clavier ' + g.keyboard, ...(g.apps || [])].filter(Boolean).join(' · ') : '',
      g.extra ? 'Logiciels demandés : ' + g.extra : '',
      serials.length ? 'Exemplaires : ' + serials.join(', ') : '',
      'Caution unitaire : ' + money(g.qty ? Math.round(g.deposit / g.qty) : 0),
    ]
      .filter(Boolean)
      .join('\n')
    addRow(g.name, sub, g.qty, g.price)
  })
  for (const [k, v] of Object.entries(r.services || {}))
    addRow(serviceNames[k] || k, 'Prestation RecyTech', 1, v)
  if (r.estimate != null && r.estimate !== r.total - (r.penalty || 0))
    addRow('Ajustement du devis', '', 1, r.total - (r.penalty || 0) - r.estimate)
  if (r.penalty) addRow('Frais de retard validés', '', 1, r.penalty)

  const sumX = right - 246
  const sumRows = [
    ['Total location', r.total],
    ['Caution remboursable', r.deposit],
  ]
  if (r.paid) sumRows.push(['Déjà payé', r.paid])
  if (r.paid && r.total > r.paid) sumRows.push(['Solde à régler', r.total - r.paid])
  if (r.balance) sumRows.push(['Caution détenue', r.balance])
  const bank =
    r.status !== 'cancelled' && r.terms && i.iban && (!r.method || r.method === 'transfer')
      ? join(
          'Coordonnées de virement :',
          i.holder,
          i.bank,
          'IBAN ' + i.iban,
          i.bic && 'BIC ' + i.bic,
          'Référence ' + ref,
        )
      : ''
  const needed = sumRows.length * 22 + 120
  if (y + needed > bottom) page()
  y += 18
  if (bank) write(bank, x, y, half, 9.5, false, muted)
  let sy = y
  for (const [k, v] of sumRows) {
    const end = write(k, sumX, sy, 145, 10.5)
    write(money(v), right - 100, sy, 100, 10.5, false, ink, 'right')
    sy = Math.max(end + 5, sy + 20)
  }
  rule(sy, green, 1.5, sumX)
  write(!r.terms ? 'Total estimé' : 'Total', sumX, sy + 8, 100, 14, true, green)
  write(money(r.total), right - 150, sy + 8, 150, 14, true, green, 'right')
  y = Math.max(sy + 44, y + height(bank, half, 9.5) + 28)
  if (r.message) {
    y = write('Remarque : ' + r.message, x, y, w, 10, false, muted) + 16
  }
  if (r.method && r.status !== 'cancelled') {
    if (y + 72 > bottom) page()
    rule(y, line, 0.8)
    y += 12
    write(
      'Le matériel est remis en bon état de fonctionnement et doit être restitué complet à la date convenue. La caution est restituée après contrôle au retour.',
      x,
      y,
      w,
      9,
      false,
      muted,
    )
    y += 32
    write('Pour RecyTech (date et signature)', x, y, half, 9.5, true, muted)
    write('Le locataire (date et signature)', right - half, y, half, 9.5, true, muted)
    rule(y + 34, line, 0.8, x)
  }
  doc.end()
  return finished
}
module.exports = { pdf, rentalPdf }
