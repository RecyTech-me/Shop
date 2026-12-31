const fs = require('node:fs')
const path = require('node:path')
const crypto = require('node:crypto')
const ver = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 10)

function pages(localRentals = true) {
  const read = (file) => fs.readFileSync(path.resolve(__dirname, file), 'utf8')
  const shared = (name) => read('../front/shared/' + name)
  const admin = (name) => read('../front/admin/' + name)
  const header = admin('header.html')
    .replace('<a href="#stock"', localRentals ? '<a href="#locations">Locations</a><a href="#stock"' : '<a href="#stock"')
    .replace('<nav ', '<nav hidden ')
    .replace(
      '</nav>',
      '<a id="openShop" href="/">Boutique</a><button class="pref-link" id="logout">Déconnexion</button></nav>',
    )
  const views = [
    '<main id="rentalAdmin" hidden class="shell rent"></main>',
    admin('dashboard.html'),
    admin('orders.html'),
    admin('promotions.html'),
    admin('settings.html'),
    admin('tools.html'),
    admin('tracking.html'),
    admin('emails.html'),
    admin('products.html').split('<div id="productEditor"')[0] + '</main>',
    admin('stock.html').replace(/<div id="stockDetail"[\s\S]*?(?=<dialog id="movementDialog")/, ''),
    admin('sale.html').replace('<!-- promo -->', shared('promo.html').replaceAll('PREFIX', 'sale')),
  ]
  const html = admin('admin.html')
    .replace('<!-- shared header -->', shared('symbols.html') + header)
    .replace('<!-- shared views -->', views.join('\n'))
  // Only the presentation modules are shared. Do not serve the demo data or simulated writes.
  const js = [
    shared('decision.js'),
    admin('admin.js'),
    shared('pricing.js'),
    shared('select.js'),
    shared('progress.js'),
    shared('promo.js'),
    shared('shipping.js'),
    admin('sections.js'),
    admin('connected.js'),
    shared('rental-summary.js'),
    admin('rentals.js'),
    admin('tag-editor.js'),
    ...[
      'order-list',
      'csv',
      'stock-list',
      'warehouse',
      'catalog-list',
      'stats',
      'dashboard',
      'promotions',
      'scanner',
      'connected-moves',
      'connected-rules',
      'connected-team',
      'connected-smtp',
      'connected-sale',
      'connected-products',
      'detail',
      'documents',
      'connected-order',
      'connected-support',
      'connected-templates',
      'connected-links',
    ].map((name) => admin(name + '.js')),
    "if(document.documentElement.dataset.session==='false')lock();else api('dashboard')",
  ].join('\n;\n')
  const cssPath = path.resolve(__dirname, '../front/dist/admin.css')
  const cssVer = fs.existsSync(cssPath) ? '?v=' + ver(fs.readFileSync(cssPath)) : ''
  const jsVer = '?v=' + ver(js)
  const versionedHtml = html
    .replace('href="/admin.css"', 'href="/admin.css' + cssVer + '"')
    .replace('src="/admin.js"', 'src="/admin.js' + jsVer + '"')
  return { '/admin': versionedHtml, '/admin.html': versionedHtml, '/admin.js': js }
}
module.exports = { pages }
