const shippingRules = {
  packaging: 1000,
  limit: 30000,
  lightLimit: 10000,
  lightFee: 12,
  heavyFee: 21,
  cable: 150,
}
function quoteDelivery(lines, rules = shippingRules) {
  const units = []
  for (const line of lines) {
    const parts = typeof productModels !== 'undefined' && productModels[line.product]?.parts
    const weights =
      line.weights || (parts?.length ? parts.flatMap((c) => Array(c.qty).fill(c.grams)) : null)
    const components =
      !weights && line.product === 'noel' ? bundleParts.map(([key]) => key) : [line.product]
    for (let i = 0; i < line.quantity; i++) {
      if (weights) units.push(...weights)
      else
        for (const key of components) {
          const model = productModels[key]
          const variant = key === line.product && model?.variants?.find((v) => v.id === line.variant)
          units.push(variant?.grams ?? model?.weightGrams)
        }
    }
    if (line.accessory) units.push(rules.cable)
  }
  if (units.some((g) => !Number.isSafeInteger(g) || g <= 0 || g + rules.packaging > rules.limit))
    return null
  const parcels = []
  for (const grams of units.sort((a, b) => b - a)) {
    const index = parcels.findIndex((weight) => weight + grams <= rules.limit)
    if (index < 0) parcels.push(rules.packaging + grams)
    else parcels[index] += grams
  }
  return {
    parcels,
    fee: parcels.reduce((n, g) => n + (g <= rules.lightLimit ? rules.lightFee : rules.heavyFee), 0),
  }
}
function shipmentSummary(o) {
  const parcels = o.parcels?.length ? o.parcels : [o]
  return parcels
    .map((parcel, i) => {
      const text = [parcel.carrier, parcel.parcelRef].filter(Boolean).join(' · ')
      if (parcels.length === 1) return text
      return 'Colis ' + (i + 1) + ' · ' + (text || 'Suivi à venir')
    })
    .join('\n')
}
if (typeof module !== 'undefined') module.exports = { quoteDelivery }
