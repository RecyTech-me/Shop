const cablePrice = 5

function addonLabels(x) {
  if (Array.isArray(x.addons)) return x.addons.map((a) => (typeof a === 'string' ? a : a.label))
  return x.accessory ? ['Câble vidéo'] : []
}

function addonKey(x) {
  return addonLabels(x)
    .map((s) => s.toLowerCase())
    .sort()
    .join('|')
}

function lineTotal(x) {
  if (Array.isArray(x.addons)) {
    const extra = x.addons.reduce((s, a) => s + (a.cents || 0), 0)
    return ((Math.round(x.unit * 100) + extra) * x.quantity) / 100
  }
  return x.unit * x.quantity + (x.accessory ? cablePrice : 0)
}
const promoToday = () =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Zurich' }).format(new Date())
const cleanCode = (value) => value.trim().toUpperCase()

function campaignState(c, date = promoToday()) {
  if (!c.enabled) return 'Désactivé'
  if (c.start && c.start > date) return 'Planifié'
  if (c.end && c.end < date) return 'Expiré'
  if (c.limit && c.uses >= c.limit) return 'Épuisé'
  return 'Actif'
}

function promoEligible(c, p) {
  return (
    p &&
    !c.exclude.includes(p[6]) &&
    (c.scope === 'all' ||
      c.scope === 'except' ||
      c.include.includes(c.scope === 'categories' ? String(p[2]) : p[6]))
  )
}

function offer(code, lines, lookup = itemProduct) {
  const c = campaigns.find((x) => x.code === cleanCode(code))
  if (!c) return { error: 'Code inconnu.' }
  const state = campaignState(c)
  if (state !== 'Actif')
    return {
      error:
        state === 'Planifié' ? 'Ce code n’est pas encore actif.' : 'Code ' + state.toLowerCase() + '.',
    }
  const eligible = lines.reduce(
    (sum, x) => sum + (promoEligible(c, lookup(x)) ? Math.round(lineTotal(x) * 100) : 0),
    0,
  )
  if (!eligible) return { error: 'Ce code ne s’applique à aucun de ces articles.' }
  if (eligible < c.minimum)
    return { error: 'Minimum de ' + format(c.minimum / 100) + ' sur les articles éligibles.' }
  const cents =
    c.kind === 'fixed' ? Math.min(eligible, c.amount) : Math.round((eligible * c.amount) / 10000)
  return cents ? { code: c.code, cents } : { error: 'Montant éligible insuffisant.' }
}
const paymentRules = {}

function discountTotals(
  lines,
  method,
  promo,
  fee = 0,
  rate = paymentRules[method + 'Rate'] ?? 10,
  manualCents = 0,
) {
  const subtotal = lines.reduce((sum, x) => sum + Math.round(lineTotal(x) * 100), 0)
  const net = Math.max(0, subtotal - (promo?.cents || 0) - manualCents)
  const saving = ['cash', 'bitcoin'].includes(method)
    ? Math.round((net * Math.round(rate * 100)) / 10000)
    : 0
  return {
    subtotal: subtotal / 100,
    saving: saving / 100,
    total: (net - saving + Math.round(fee * 100)) / 100,
  }
}

function usePromo(promo) {
  if (promo) campaigns.find((c) => c.code === promo.code).uses++
}
const checkoutMethods = {
  card: 'Carte bancaire',
  bitcoin: 'Bitcoin',
  transfer: 'Virement bancaire',
  cash: 'Espèces au retrait',
}

function orderAmounts(method, record = order) {
  if (record.totalCents != null && record.method === method && record.subtotalCents != null)
    return {
      subtotal: record.subtotalCents / 100,
      saving: record.savingCents / 100,
      total: record.totalCents / 100,
    }
  return discountTotals(record.lines, method, record.promo, record.fee, record.rate, record.manualCents)
}
