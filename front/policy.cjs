// Only the connected local app needs same-origin requests.
function policy(
  script = "'self'",
  styles = "'self'",
  portable = false,
  connected = false,
  stripe = false,
) {
  const local = portable ? '' : "'self' "
  const scriptSrc = script + (stripe ? ' https://js.stripe.com' : '')
  const connectSrc = connected
    ? "'self'" + (stripe ? ' https://api.stripe.com https://*.stripe.com https://*.stripe.network' : '')
    : "'none'"
  const imgSrc =
    local +
    'data: blob: https://shop.recytech.me/static/uploads/products/' +
    (stripe ? ' https://*.stripe.com' : '')
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'none'",
    'connect-src ' + connectSrc,
    'script-src ' + scriptSrc,
    "script-src-attr 'none'",
    'style-src ' + styles,
    "style-src-attr 'unsafe-inline'",
    'img-src ' + imgSrc,
    'font-src ' + local + 'data:',
    'media-src blob:',
    ...(stripe
      ? [
          'frame-src https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com https://*.stripe.com',
        ]
      : []),
    ...(portable ? [] : ["frame-ancestors 'none'"]),
  ].join('; ')
}
module.exports = policy
