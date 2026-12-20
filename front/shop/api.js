// The static design preview has no network permissions.
const connected = document.documentElement.hasAttribute('data-connected')
async function shopRequest(path, input) {
  const response = await fetch(
    '/api/' + path,
    input
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }
      : { cache: 'no-store' },
  )
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Service indisponible.')
  return data
}
async function syncStore() {
  const data = await shopRequest('session')
  sessionOrders.clear()
  for (const record of data.orders) sessionOrders.set(record.ref, record)
  for (const p of products) {
    const variants = getVariants(p)
    for (const v of variants) {
      const item = data.stock.find((s) => s.product === p[6] && s.variant === v.id)
      v.stock = item?.stock || 0
      if (item) {
        v.price = item.cents / 100
        p[0] = item.name
        const model = getModel(p)
        model.description = item.description
        if (item.grams) model.weightGrams = item.grams
      }
    }
    p[4] = variants.reduce((n, v) => n + v.stock, 0)
    p[3] = Math.min(...variants.map((v) => v.price))
  }
}
let pendingCheckout
async function submitConnected() {
  const method = $('paymentMethods').querySelector(':checked').value
  const pickup = $('pickup').checked
  const fields = contactKeys
    .concat(addressKeys, 'customerNote')
    .filter((key) => !$(key).matches(':disabled'))
  const request = {
    method,
    pickup,
    contact: Object.fromEntries(fields.map((key) => [key, $(key).value.trim()])),
    lines: cartItems.map(({ product, variant, quantity, accessory }) => ({
      product,
      variant,
      quantity,
      accessory: !!accessory,
    })),
    code: basketCode.current?.code,
    expected: Math.round(
      discountTotals(cartItems, method, basketCode.current, pickup ? 0 : quoteDelivery(cartItems).fee)
        .total * 100,
    ),
  }
  const payload = JSON.stringify(request)
  if (pendingCheckout?.payload !== payload) pendingCheckout = { payload, key: crypto.randomUUID() }
  const record = await shopRequest('orders', { ...request, key: pendingCheckout.key })
  pendingCheckout = null
  sessionOrders.set(record.ref, record)
  order = record
  $('followOrder').href = '#suivi/' + record.ref
}
async function changeConnected() {
  const record = order
  const change = { action, ref: record.ref, version: record.version }
  if (action.startsWith('edit'))
    change.fields = Object.fromEntries(
      [...$('actionFields').querySelectorAll('input')].map((input) => [
        input.id.slice(6),
        input.value.trim(),
      ]),
    )
  if (action === 'resolvePayment') change.method = $('actionFields').querySelector(':checked').value
  if (action === 'askReturn' || action === 'askWarranty') {
    change.reason = $('supportReason').value
    change.index = Number($('supportItem').value)
  }
  $('saveAction').disabled = true
  try {
    const changed = await shopRequest('order', change)
    sessionOrders.set(record.ref, changed)
    if (order === record && location.hash === '#suivi/' + record.ref) {
      order = changed
      renderOrder('Modifications enregistrées.')
    }
    await syncStore()
    render()
  } catch (error) {
    $('actionNote').textContent = error.message
  } finally {
    $('saveAction').disabled = false
  }
}
