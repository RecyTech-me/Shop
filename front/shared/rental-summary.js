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
function rentalSummary(r, e, price) {
  const date = (d) => d.split('-').reverse().join('.')
  const serviceNames = { delivery: 'Livraison', collection: 'Récupération', setup: 'Installation' }
  return `<div class="row between"><b>Du ${date(r.start)} au ${date(r.end)}</b><span class="badge">${e(r.label)}</span></div>
${r.groups
  .map(
    (
      g,
    ) => `<div class="line"><div class="row between"><strong>${g.qty} × ${e(g.name)}</strong><span>${price(g.price)}</span></div>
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
<div class="row between"><b>${r.status === 'request' ? 'Estimation' : 'Total'}</b><h2>${price(r.total)}</h2></div>
<p>Caution remboursable · ${price(r.deposit)}</p>
${r.terms ? `<p>${rentTerms[r.terms]} ${r.upfront ? ' · À régler à l’avance ' + price(r.upfront) : ''}${r.method ? ' · ' + rentMethods[r.method] : ''}</p><p>Reste à payer · ${price(r.total - (r.paid || 0))}</p>` : ''}
${r.message ? `<p>${e(r.message)}</p>` : ''}
${r.expires ? `<p>Échéance · ${new Date(r.expires).toLocaleString('fr-CH', { timeZone: 'Europe/Zurich' })}</p>` : ''}`
}
