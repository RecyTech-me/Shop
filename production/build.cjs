const fs = require('node:fs')
const path = require('node:path')
const [output, revision] = process.argv.slice(2)
if (!/^[a-f0-9]{40}$/.test(revision)) throw Error('Missing release SHA')
const read = (file) => fs.readFileSync(path.resolve(__dirname, file), 'utf8')
const front = (file) => read('../front/' + file)
const dir = path.join(output, 'catalogue-' + revision)
fs.mkdirSync(path.join(dir, 'assets'), { recursive: true })
for (const file of fs.readdirSync(path.join(__dirname, '../front/assets')))
  if (/^(?:logo-.*\.svg|.*\.woff2|.*-OFL\.txt)$/.test(file))
    fs.copyFileSync(path.join(__dirname, '../front/assets', file), path.join(dir, 'assets', file))
const listing = front('shop/catalogue.html').split('<div class="catalogue" id="products">')
if (listing.length !== 2) throw Error('Catalogue markup changed')
const html = read('home.ejs')
  .replace(
    '<!-- SYMBOLS -->',
    front('shared/symbols.html').replace('style="display:none"', 'class="symbols"'),
  )
  .replace('<!-- LISTING -->', listing[0] + '<div class="catalogue" id="products">')
  .replaceAll('RELEASE_ID', revision)
fs.writeFileSync(path.join(output, 'home.ejs'), html)
const css = ['shared/base.css', 'shared/select.css', 'shared/common.css', 'shop/shop.css']
  .map(front)
  .join('\n')
fs.writeFileSync(
  path.join(dir, 'shop.css'),
  css +
    read('admin-nav.css') +
    '\n.symbols{display:none}.tools,.flash {display:flex;gap:16px;flex-wrap:wrap;padding-block:12px}.tools a,.flash a{text-decoration:underline}.product .title{overflow-wrap:anywhere}',
)
const js = [
  front('shared/core.js'),
  front('shared/select.js'),
  read('catalogue.js'),
  read('admin-nav.js'),
].join('\n;\n')
new (require('node:vm').Script)(js)
fs.writeFileSync(path.join(dir, 'shop.js'), js)
