const { issuer } = require('./admin-settings.cjs')
const DEFAULT_ORIGIN = 'https://shop.recytech.me'
const methodLabels = {
  card: 'Carte bancaire (Stripe)',
  transfer: 'Virement bancaire',
  bitcoin: 'Bitcoin',
  cash: 'Espèces au retrait',
}
const chf = (cents) => (cents / 100).toFixed(2) + ' CHF'
const esc = (s) =>
  String(s ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')

function orderSnapshot(db, saleId) {
  const row = db.one('SELECT * FROM orders WHERE id=?', saleId)
  if (!row) return null
  const contact = JSON.parse(row.contact)
  const lines = db.all(
    'SELECT id,name,label,unit,quantity,addon FROM lines WHERE sale=? ORDER BY id',
    saleId,
  )
  const hasAddons = !!db.one("SELECT 1 FROM sqlite_master WHERE name='line_addons'")
  const addonMap = hasAddons
    ? new Map(
        db
          .all(
            'SELECT la.line,la.addons FROM line_addons la JOIN lines l ON l.id=la.line WHERE l.sale=?',
            saleId,
          )
          .map((x) => [x.line, JSON.parse(x.addons)]),
      )
    : new Map()
  for (const l of lines) {
    const saved = addonMap.get(l.id)
    l.addons = saved || (l.addon ? [{ label: 'Câble vidéo', cents: l.addon }] : [])
  }
  return { row, contact, lines }
}

function formatOrderBody(db, saleId, kind, origin = DEFAULT_ORIGIN) {
  const snap = orderSnapshot(db, saleId)
  if (!snap) return ''
  const { row, contact, lines } = snap
  const link = origin + '/#suivi/' + encodeURIComponent(row.ref)
  const parts = [
    'Bonjour' + (contact.firstName ? ' ' + contact.firstName : '') + ',',
    '',
    kind === 'paid'
      ? 'Nous avons bien reçu le paiement de votre commande ' +
        row.ref +
        '. Nous préparons vos articles.'
      : 'Merci pour votre commande ' + row.ref + ' chez RecyTech.',
    '',
    'Récapitulatif :',
    ...lines.map(
      (l) =>
        '• ' +
        l.quantity +
        ' × ' +
        l.name +
        (l.label && l.label !== 'Configuration standard' ? ' (' + l.label + ')' : '') +
        (l.addons.length ? ' + ' + l.addons.map((a) => a.label).join(', ') : '') +
        ' — ' +
        chf(l.unit * l.quantity + l.addon),
    ),
  ]
  if (row.discount) parts.push('Code promo : −' + chf(row.discount))
  if (row.saving) parts.push('Remise paiement : −' + chf(row.saving))
  parts.push(
    row.pickup ? 'Mode : Retrait sur rendez-vous (0.00 CHF)' : 'Livraison : ' + chf(row.fee),
    'Total : ' + chf(row.total),
    '',
    'Paiement : ' + (methodLabels[row.method] || row.method),
  )
  if (!row.pickup && contact.street) {
    parts.push(
      'Adresse de livraison : ' + contact.street + ', ' + contact.postal + ' ' + contact.town,
    )
  }
  if (row.method === 'transfer' && kind === 'created') {
    const bank = issuer(db)
    if (bank.iban) {
      parts.push(
        '',
        'Coordonnées de virement :',
        'Titulaire : ' + bank.holder,
        'Banque : ' + bank.bank,
        'IBAN : ' + bank.iban,
        'Référence : ' + row.ref,
      )
    }
  }
  parts.push('', 'Suivre ma commande : ' + link, '', 'Bien à vous,', 'L’équipe RecyTech')
  return parts.join('\n')
}

function renderHtml(db, msg, origin = DEFAULT_ORIGIN) {
  const prefs = issuer(db)
  const snap = msg.kind === 'notice' ? orderSnapshot(db, msg.sale) : null
  const paragraphs = String(msg.body || '')
    .trim()
    .split(/\n{2,}/)
    .filter(Boolean)
    .map(
      (block) =>
        '<p style="margin:0 0 14px;color:#243227;font-size:15px;line-height:1.55">' +
        esc(block).replaceAll('\n', '<br>') +
        '</p>',
    )
    .join('')

  let summary = ''
  if (snap) {
    const { row, lines } = snap
    const rows = lines
      .map(
        (l) =>
          '<tr><td style="padding:8px 0;border-bottom:1px solid #e7ece4;color:#243227;font-size:14px">' +
          esc(
            l.quantity +
              ' × ' +
              l.name +
              (l.label && l.label !== 'Configuration standard' ? ' · ' + l.label : '') +
              (l.addons.length ? ' (+ ' + l.addons.map((a) => a.label).join(', ') + ')' : ''),
          ) +
          '</td><td align="right" style="padding:8px 0;border-bottom:1px solid #e7ece4;color:#243227;font-size:14px;white-space:nowrap">' +
          esc(chf(l.unit * l.quantity + l.addon)) +
          '</td></tr>',
      )
      .join('')
    const extra = [
      row.discount ? ['Code promo', '−' + chf(row.discount)] : null,
      row.saving ? ['Remise paiement', '−' + chf(row.saving)] : null,
      [row.pickup ? 'Retrait' : 'Livraison', row.pickup ? '0.00 CHF' : chf(row.fee)],
    ]
      .filter(Boolean)
      .map(
        ([k, v]) =>
          '<tr><td style="padding:6px 0;color:#4f6256;font-size:13px">' +
          esc(k) +
          '</td><td align="right" style="padding:6px 0;color:#4f6256;font-size:13px;white-space:nowrap">' +
          esc(v) +
          '</td></tr>',
      )
      .join('')
    summary =
      '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:18px 0;padding:14px 16px;background:#f7faf5;border:1px solid #dce6d8;border-radius:12px">' +
      rows +
      extra +
      '<tr><td style="padding:10px 0 2px;font-weight:700;color:#102f24;font-size:15px">Total</td>' +
      '<td align="right" style="padding:10px 0 2px;font-weight:700;color:#0c7548;font-size:16px;white-space:nowrap">' +
      esc(chf(row.total)) +
      '</td></tr></table>'
  }

  let ctaUrl = '',
    ctaLabel = ''
  if (msg.kind === 'request') {
    const match = String(msg.body || '').match(/https?:\/\/[^\s]+/)
    if (match) {
      ctaUrl = match[0]
      ctaLabel = 'Accéder à ma commande →'
    }
  } else if (msg.kind === 'rental') {
    const match = String(msg.body || '').match(/https?:\/\/[^\s]+#devis\/[^\s]+/)
    if (match) {
      ctaUrl = match[0]
      ctaLabel = 'Voir mon dossier de location →'
    }
  } else if (msg.kind === 'notice' && msg.ref) {
    ctaUrl = origin + '/#suivi/' + encodeURIComponent(msg.ref)
    ctaLabel = 'Suivre ma commande →'
  }
  const cta = ctaUrl
    ? '<p style="margin:22px 0 8px"><a href="' +
      esc(ctaUrl) +
      '" style="display:inline-block;background:#0c7548;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:12px 22px;border-radius:10px">' +
      esc(ctaLabel) +
      '</a></p>'
    : ''

  return (
    '<!doctype html><html lang="fr"><body style="margin:0;padding:24px 12px;background:#f4f6f1;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background:#ffffff;border:1px solid #dfe6da;border-radius:16px;overflow:hidden">' +
    '<tr><td style="padding:20px 26px;background:#f4f9f0;border-bottom:1px solid #dce6d8">' +
    '<span style="font-size:20px;font-weight:800;color:#0c7548;letter-spacing:-0.3px">RecyTech</span>' +
    (msg.ref
      ? '<span style="float:right;font-size:13px;font-weight:700;color:#102f24;background:#e3f2d8;padding:4px 10px;border-radius:999px">' +
        esc(msg.ref) +
        '</span>'
      : '') +
    '</td></tr>' +
    '<tr><td style="padding:24px 26px">' +
    '<h1 style="margin:0 0 16px;font-size:20px;line-height:1.3;color:#102f24">' +
    esc(msg.subject) +
    '</h1>' +
    paragraphs +
    summary +
    cta +
    '</td></tr>' +
    '<tr><td style="padding:16px 26px;background:#f8faf6;border-top:1px solid #e7ece4;color:#5b6e62;font-size:12px;line-height:1.5">' +
    esc(prefs.name || 'RecyTech') +
    (prefs.support ? ' · ' + esc(prefs.support) : '') +
    ' · <a href="' +
    esc(origin) +
    '" style="color:#0c7548;text-decoration:none">' +
    esc(origin.replace(/^https?:\/\//, '')) +
    '</a></td></tr>' +
    '</table></td></tr></table></body></html>'
  )
}

module.exports = { formatOrderBody, renderHtml }
