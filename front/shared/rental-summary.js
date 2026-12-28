const rentMethods = {
  card: 'Stripe',
  bitcoin: 'Bitcoin',
  transfer: 'Virement',
  cash: 'Espèces au retrait',
}
const rentTerms = {
  advance: 'Paiement anticipé',
  part: 'Acompte puis solde à la remise',
  pickup: 'Au retrait',
  invoice: 'Sur facture',
}
function rentBadgeTone(status) {
  if (['confirmed', 'out', 'done', 'ready', 'estimate'].includes(status)) return 'ok'
  if (['request', 'quote', 'due', 'review', 'reserved', 'returned'].includes(status)) return 'warn'
  if (['cancelled', 'declined', 'expired', 'repair'].includes(status)) return 'danger'
  return 'muted'
}
function rentalSummary(r, e, price) {
  const date = (d) => d.split('-').reverse().join('.')
  const serviceNames = { delivery: 'Livraison', collection: 'Récupération', setup: 'Installation' }
  return `<div class="row between rent-summary-head"><b>Du ${date(r.start)} au ${date(r.end)}</b><span class="badge" data-tone="${rentBadgeTone(r.status)}">${e(r.label)}</span></div>
${r.groups
  .map(
    (
      g,
    ) => `<div class="line"><div class="row between"><strong>${g.qty} × ${e(g.name)}${g.variantLabel && g.variantLabel !== 'Configuration standard' ? ` <small class="rent-variant-tag">(${e(g.variantLabel)})</small>` : ''}</strong><strong class="rent-price">${price(g.price)}</strong></div>
${g.os ? `<small>${[g.os, g.language, 'Clavier logiciel ' + g.keyboard, ...g.apps].map(e).join(' · ')}</small>` : ''}
${g.extra || g.review?.length ? `<p>Sur demande · ${e([...g.review, g.extra].filter(Boolean).join(', '))}</p>` : ''}</div>`,
  )
  .join('')}
<p>${
    Object.entries(r.services)
      .map(([k, v]) => serviceNames[k] + ' ' + price(v))
      .join(' · ') || 'Retrait et retour chez RecyTech'
  }</p>
${r.estimate != null && r.estimate !== r.total - (r.penalty || 0) ? `<p>Ajustement du devis · ${price(r.total - (r.penalty || 0) - r.estimate)}</p>` : ''}
${r.penalty ? `<p>Frais de retard · ${price(r.penalty)}</p>` : ''}
<div class="row between rent-summary-total"><b>${['request', 'estimate'].includes(r.status) ? 'Estimation' : 'Total'}</b><strong class="rent-total-amount">${price(r.total)}</strong></div>
<p>Caution remboursable · ${price(r.deposit)}</p>
${r.terms && r.status !== 'cancelled' ? `<p>${rentTerms[r.terms]} ${r.upfront ? ' · À régler à l’avance ' + price(r.upfront) : ''}${r.method ? ' · ' + rentMethods[r.method] : ''}</p><p>Reste à payer · ${price(r.total - (r.paid || 0))}</p>` : ''}
${r.message ? `<p>${e(r.message)}</p>` : ''}
${r.expires ? `<p>Échéance · ${new Date(r.expires).toLocaleString('fr-CH', { timeZone: 'Europe/Zurich' })}</p>` : ''}`
}
