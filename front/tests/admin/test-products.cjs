const { JSDOM, VirtualConsole } = require('jsdom')
const assert = require('node:assert/strict')
const file = __dirname + '/../../dist/admin-portable.html'
const html = require('node:fs').readFileSync(file, 'utf8')
const errors = []
const virtualConsole = new VirtualConsole().on('jsdomError', (e) => {
  errors.push(e.message)
  console.error(e.message.slice(0, 160))
})
const w = new JSDOM(html, {
  url: require('node:url').pathToFileURL(file).href + '#produits',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  virtualConsole,
  beforeParse(w) {
    w.HTMLDialogElement.prototype.showModal = function () {
      this.open = true
    }
    w.HTMLDialogElement.prototype.close = function () {
      this.open = false
    }
    w.scrollTo = (x, y) => {
      w.scrollY = y
    }
  },
}).window
const q = (s) => w.document.querySelector(s)
const visible = (s) => q(s) && !q(s).closest('[hidden]')
function click(s) {
  assert(visible(s) && !q(s).matches(':disabled'), s)
  q(s).click()
}
function fill(s, v) {
  q(s).value = v
  q(s).dispatchEvent(new w.Event('change', { bubbles: true }))
}
async function nav(s, hash) {
  const moved = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(Error(s)), 1200)
    w.addEventListener(
      'hashchange',
      () => {
        clearTimeout(timeout)
        resolve()
      },
      { once: true },
    )
  })
  click(s)
  await moved
  assert.equal(w.location.hash, '#' + hash)
  assert.equal(w.document.querySelectorAll('main:not([hidden])').length, 1)
}
const list = () => nav('#productEditor .back-link', 'produits')
const edit = (key) => nav('#catalogRows a[href="#produits/' + key + '"]', 'produits/' + key)
async function run() {
  assert.equal(q('#catalogRows').children.length, 12)
  await nav('#newProduct', 'produits/nouveau')
  const cancelStyle = w.getComputedStyle(q('#closeProduct'))
  assert.equal(cancelStyle.alignItems, 'center')
  assert.equal(cancelStyle.minHeight, w.getComputedStyle(q('#saveProduct')).minHeight)
  fill('#productName', 'Brouillon à ignorer')
  fill('#basePrice', '25')
  await nav('#closeProduct', 'produits')
  assert.equal(q('#catalogRows').children.length, 12)
  await edit('optiplex7060')
  fill('#productName', 'Modification à ignorer')
  await nav('#closeProduct', 'produits')
  await edit('optiplex7060')
  assert.equal(q('#productName').value, 'Dell OptiPlex 7060')
  click('#variantRows .row-buttons button:last-child')
  assert.match(q('#variantNotice').textContent, /pack/)
  click('#variantRows .variant-row:nth-child(2) button')
  fill('#dialogFields input', '16 Go DDR4')
  fill('#dialogFields input[type=number]', '79')
  click('#applyAction')
  assert.match(q('#variantRows').textContent, /79.00 CHF/)
  click('#variantRows .variant-row:nth-child(2) button:last-child')
  fill('#dialogFields select', 'optiplex7060-8')
  click('#applyAction')
  assert.match(q('#variantRows').textContent, /Archivée/)
  assert.equal(w.eval("inventory.find(g=>g.key==='optiplex7060-8').units.filter(u=>!u.ref).length"), 14)
  assert.equal(w.eval('records[0].assigned[0].unit.ref.ref'), 'RT-1009')
  assert.equal(w.eval('records[0].lines[0].unit'), 65)
  click('#variantRows .variant-row:nth-child(2) button')
  await list()
  await nav('#newProduct', 'produits/nouveau')
  fill('#productName', 'Mon écran')
  fill('#basePrice', '45')
  fill('#productType', '3')
  await nav('#saveProduct', 'produits/custom1')
  click('#publishProduct')
  assert.match(q('#lifeHint').textContent, /poids/)
  fill('#itemWeight', '4.25')
  fill('#itemDescription', 'Description de test')
  click('#addSpec')
  fill('#specRows input', 'Taille')
  fill('#specRows input:nth-child(2)', '24 pouces')
  const upload = q('#uploadPhotos')
  w.URL.createObjectURL = (file) => 'blob:demo/' + file.name
  w.URL.revokeObjectURL = () => {}
  w.HTMLImageElement.prototype.decode = async function () {
    w.lastImage = this.src
  }
  w.HTMLCanvasElement.prototype.getContext = () => ({ drawImage() {}, fillRect() {} })
  w.HTMLCanvasElement.prototype.toBlob = (callback) =>
    callback({ name: w.lastImage.split('/').pop(), type: 'image/webp' })
  Object.defineProperty(upload, 'files', {
    value: [
      new w.File([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)], 'a.png', { type: 'image/png' }),
      new w.File([Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10)], 'b.png', { type: 'image/png' }),
    ],
  })
  await upload.onchange({ target: upload })
  click('#itemPhotos .photo-row:last-child .primary-photo')
  assert.equal(q('#itemPhotos img').src, 'blob:demo/b.png')
  click('#saveProduct')
  click('#publishProduct')
  assert.equal(q('#itemPhotos img').src, 'blob:demo/b.png')
  await nav('#seeStock', 'stock/custom1')
  assert.equal(q('#stockHero img').src, 'blob:demo/b.png')
  await nav('#editCatalog', 'produits/custom1')
  assert.equal(q('#publicationState').textContent, 'Publié')
  click('#newOption')
  fill('#baseName', 'Standard')
  fill('#optionName', 'Pro')
  click('#optionForm .basket-save')
  click('#variantRows .variant-row:last-child button:last-child')
  click('#abortAction')
  assert.equal(q('#variantRows').children.length, 2)
  click('#variantRows .variant-row:last-child button:last-child')
  click('#applyAction')
  assert.equal(q('#variantRows').children.length, 1)
  click('#archiveProduct')
  click('#applyAction')
  assert.equal(q('#publicationState').textContent, 'Archivé')
  click('#archiveProduct')
  assert.equal(q('#publicationState').textContent, 'Brouillon')
  click('#deleteProduct')
  await nav('#applyAction', 'produits')
  assert.equal(q('#catalogRows').children.length, 12)
  await nav('#newProduct', 'produits/nouveau')
  fill('#productName', 'Duo')
  fill('#basePrice', '15')
  fill('#productType', '6')
  fill('#partRows select', 'keyboard-base')
  click('#addPart')
  fill('#partRows .component:last-child select', 'mouse-base')
  await nav('#saveProduct', 'produits/custom2')
  assert(!visible('#seeStock'))
  click('#publishProduct')
  assert.equal(q('#publicationState').textContent, 'Publié')
  await list()
  assert.equal(q('a[href="#produits/custom2"] ~ .available').textContent, '17')
  assert.deepEqual(errors, [])
  w.close()
  console.log('Product checks passed')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
