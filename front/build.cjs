// Assemble the two entry points directly from source. No standalone design HTML inputs.
const fs = require('node:fs'),
  path = require('node:path')
const read = (file) => fs.readFileSync(path.join(__dirname, file), 'utf8').replaceAll('\r\n', '\n')
const policy = require('./policy.cjs')
const hash = (text) =>
  "'sha256-" + require('node:crypto').createHash('sha256').update(text).digest('base64') + "'"
const ver = (text) =>
  require('node:crypto').createHash('sha256').update(text).digest('hex').slice(0, 10)
const output = path.join(__dirname, 'dist')
fs.mkdirSync(output, { recursive: true })
const write = (file, text) => fs.writeFileSync(path.join(output, file), text)
const join = (files) => files.map((file) => '/* ' + file + ' */\n' + read(file)).join('\n')
const adminFiles =
  'orders stock products photos inventory sale support promotions documents emails contact dashboard settings'.split(
    ' ',
  )
const css = [
  'shared/base.css',
  ...['select', 'cart', 'promo', 'checkout', 'tracking'].map((x) => 'shared/' + x + '.css'),
  'shared/common.css',
]
const scripts = [
  'core',
  'images',
  'fixtures',
  'products',
  'shipping',
  'pricing',
  'promo',
  'progress',
  'select',
].map((name) => 'shared/' + name + '.js')
const assets = path.join(__dirname, 'assets')
const publicAssets = path.join(output, 'assets')
fs.mkdirSync(publicAssets, { recursive: true })
for (const entry of fs.readdirSync(assets, { withFileTypes: true })) {
  if (!entry.isFile() || !/^[-\w]+\.(webp|svg|woff2|txt)$/.test(entry.name))
    throw Error('Unexpected asset ' + entry.name)
  fs.copyFileSync(path.join(assets, entry.name), path.join(publicAssets, entry.name))
}
function embed(s) {
  return s.replace(/assets\/([\w.-]+\.(webp|svg|woff2))/g, (_, name, ext) => {
    const mime = { webp: 'image/webp', svg: 'image/svg+xml', woff2: 'font/woff2' }[ext]
    return 'data:' + mime + ';base64,' + fs.readFileSync(path.join(assets, name)).toString('base64')
  })
}
function build(name, title, body, styles, files, first = '') {
  const bundle = first + '\n' + join([...scripts, ...files])
  const style = join([...css, ...styles])
  const content =
    read('shared/symbols.html') +
    '<a class="jump" href="#main">Aller au contenu</a>' +
    body +
    '<div id="savedNotice" role="status"></div>'
  const shell = (head, tail, meta = '', markup = content) => `<!doctype html>
<html lang="fr-CH"><head><meta charset="utf-8">${meta}
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<meta name="referrer" content="no-referrer">
<title>RecyTech — ${title}</title>${head}</head><body>
${markup}
<noscript>Activez JavaScript pour utiliser la boutique.</noscript>
${tail}</body></html>`
  new (require('node:vm').Script)(bundle, { filename: name + '.js' })
  const ids = [...content.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])
  if (new Set(ids).size !== ids.length)
    throw Error('Duplicate ID ' + ids.find((x, i) => ids.indexOf(x) !== i))
  write(name + '.css', style)
  write(name + '.js', bundle)
  write(
    name + '.html',
    shell(
      '<link rel="icon" href="assets/logo-paper.svg" type="image/svg+xml"><link rel="stylesheet" href="' +
        name +
        '.css?v=' +
        ver(style) +
        '">',
      '<script src="' + name + '.js?v=' + ver(bundle) + '"></script>',
    ),
  )
  if (process.argv.includes('--portable')) {
    const js = embed(bundle),
      cssText = embed(style)
    if (/<\/script/i.test(js) || /<\/style/i.test(cssText))
      throw Error('Unexpected closing tag in embedded content')
    const meta =
      '<meta http-equiv="Content-Security-Policy" content="' +
      policy(hash(js), hash(cssText), true) +
      '">'
    write(
      name + '-portable.html',
      shell(
        embed('<link rel="icon" href="assets/logo-paper.svg" type="image/svg+xml">') +
          '<style>' +
          cssText +
          '</style>',
        '<script>' + js + '</script>',
        meta,
        embed(content),
      ),
    )
  }
}
const view = (file) => read(file + '.html')
const promo = (prefix) => view('shared/promo').replaceAll('PREFIX', prefix)
const shopBody = ['header', 'catalogue', 'cart', 'checkout', 'tracking', 'service', 'footer']
  .map((x) => view('shop/' + x))
  .join('\n')
  .replace('<!-- promo -->', promo('cart'))
build(
  'index',
  'Boutique',
  shopBody,
  ['shop/shop.css'],
  ['api', 'configuration', 'catalogue', 'cart', 'checkout', 'tracking', 'service', 'route'].map(
    (x) => 'shop/' + x + '.js',
  ),
  'const pages=' + JSON.stringify(JSON.parse(read('shop/pages.json'))).replaceAll('<', '\\u003c') + ';',
)
const adminViews = [
  'settings',
  'dashboard',
  'emails',
  'promotions',
  'sale',
  'orders',
  'stock',
  'products',
]
const adminBody =
  view('admin/header') +
  adminViews
    .map((name) => view('admin/' + name))
    .join('\n')
    .replace('<!-- promo -->', promo('sale')) +
  view('admin/tracking') +
  view('admin/tools') +
  view('admin/access')
build(
  'admin',
  'Administration',
  adminBody,
  [...adminFiles.filter((x) => x !== 'photos').map((x) => 'admin/' + x + '.css'), 'admin/admin.css'],
  [
    'admin/detail.js',
    'admin/scanner.js',
    'admin/preferences.js',
    'admin/orders.js',
    'admin/order-list.js',
    'admin/stock-list.js',
    'admin/warehouse.js',
    'admin/catalog-list.js',
    'admin/csv.js',
    'admin/sections.js',
    'admin/stats.js',
    ...adminFiles.slice(1).map((x) => 'admin/' + x + '.js'),
    'admin/access.js',
    'admin/tools.js',
  ],
)
