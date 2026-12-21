const fs = require('node:fs')
const path = require('node:path')
function pages() {
  const read = (file) => fs.readFileSync(path.resolve(__dirname, file), 'utf8')
  const shared = (name) => read('../front/shared/' + name)
  const admin = (name) => read('../front/admin/' + name)
  const header = admin('header.html')
    .replace('<nav ', '<nav hidden ')
    .replace(
      '</nav>',
      '<a id="openShop" href="/" target="_blank" rel="noopener" title="Ouvrir la boutique dans un nouvel onglet">Boutique ↗</a><button class="pref-link" id="logout">Déconnexion</button></nav>',
    )
  const views = [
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
  const html = read('admin.html')
    .replace('<!-- shared header -->', shared('symbols.html') + header)
    .replace('<!-- shared views -->', views.join('\n'))
  // Only the presentation modules are shared. Do not serve the demo data or simulated writes.
  const js = [
    read('admin.js'),
    shared('pricing.js'),
    shared('select.js'),
    shared('progress.js'),
    shared('promo.js'),
    shared('shipping.js'),
    admin('sections.js'),
    admin('connected.js'),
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
      'connected-options',
      'detail',
      'documents',
      'connected-order',
      'connected-support',
      'connected-templates',
    ].map((name) => admin(name + '.js')),
    "if(document.documentElement.dataset.session==='false')lock();else api('dashboard')",
  ].join('\n;\n')
  return { '/admin': html, '/admin.html': html, '/admin.js': js }
}
module.exports = { pages }
