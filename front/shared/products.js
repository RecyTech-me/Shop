function getModel(p) {
  return (
    productModels[p[6]] || {
      description: p[1] + ' reconditionné.',
      specs: [['Type', p[1]]],
    }
  )
}
function getVariants(p) {
  return (
    getModel(p).variants || [{ id: 'base', name: 'Configuration standard', price: p[3], stock: p[4] }]
  )
}
for (const product of products) {
  const key = product[6]
  const model = getModel(product)
  model.accessory = product[2] === 3 || product[2] === 5
  if (key !== 'noel') model.weightGrams = demoWeights[key]
  productModels[key] = model
}
const itemProduct = (x) => products.find((p) => p[6] === x.product)
function makeLine(p, v, cable, n) {
  return {
    product: p[6],
    name: p[0],
    variant: v.id,
    configuration: v.name,
    accessory: !!cable && getModel(p).accessory,
    quantity: n,
    unit: v.price,
  }
}
