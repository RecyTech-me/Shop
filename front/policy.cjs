// Only the connected local app needs same-origin requests.
function policy(script = "'self'", styles = "'self'", portable = false, connected = false) {
  const local = portable ? '' : "'self' "
  return [
    "default-src 'none'",
    "base-uri 'none'",
    "object-src 'none'",
    "form-action 'none'",
    connected ? "connect-src 'self'" : "connect-src 'none'",
    'script-src ' + script,
    "script-src-attr 'none'",
    'style-src ' + styles,
    "style-src-attr 'unsafe-inline'",
    'img-src ' + local + 'data: blob: https://shop.recytech.me/static/uploads/products/',
    'font-src ' + local + 'data:',
    'media-src blob:',
    ...(portable ? [] : ["frame-ancestors 'none'"]),
  ].join('; ')
}
module.exports = policy
