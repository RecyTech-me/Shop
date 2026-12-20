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
  url: require('node:url').pathToFileURL(file).href + '#stock',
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
const product = (key) => '#stockList a[href="#stock/' + key + '"]'
const open = (key) => nav(product(key), 'stock/' + key)
const stock = () => nav('#stockDetail .back-link', 'stock')
const searchStock = (value) => {
  q('#stockQuery').value = value
  q('#stockQuery').dispatchEvent(new w.Event('input'))
}
function checkZeroCells() {
  const zeros = [...w.document.querySelectorAll('#stockList .stock-number')].filter(
    (el) => el.firstChild.textContent === '0',
  )
  assert(zeros.length > 0)
  for (const cell of zeros) {
    const css = w.getComputedStyle(cell)
    assert.notEqual(css.borderTopStyle, 'dashed')
    assert.equal(parseFloat(css.paddingTop) || 0, 0)
    assert(['', 'auto'].includes(css.gridColumn), css.gridColumn)
    assert(!cell.classList.contains('empty'))
  }
}
async function run() {
  checkZeroCells()
  assert(visible('#inventory'))
  assert.equal(q('#stockList').children.length, 11)
  assert.equal(q(product('optiplex7060') + ' .free').firstChild.textContent, '13')
  await open('optiplex7060')
  click('#newUnit')
  fill('#serialInput', 'TEST-123')
  click('#unitForm .basket-save')
  assert.match(q('#stockNotice').textContent, /TEST-123/)
  assert.match(q('#stockSummary').textContent, /Disponibles 9/)
  await stock()
  searchStock('test-123')
  assert.equal(q('#stockList').children.length, 1)
  await open('optiplex7060')
  click('#units button')
  fill('#moveType', 'hold')
  fill('#moveReason', 'Réparation')
  click('#saveMove')
  assert.match(q('#stockSummary').textContent, /Disponibles 8/)
  click('#units button')
  fill('#moveType', 'free')
  click('#saveMove')
  assert.match(q('#stockSummary').textContent, /Disponibles 9/)
  await stock()
  searchStock('')
  await open('optiplex7060')
  click('[data-variant="16"]')
  click('#newUnit')
  fill('#serialInput', ' test-123 ')
  click('#unitForm .basket-save')
  assert.match(q('#unitError').textContent, /déjà utilisé/)
  fill('#serialInput', '')
  click('#missingSerial')
  click('#unitForm .basket-save')
  const internal = q('#stockNotice').textContent.match(/REC-\d+/)[0]
  await stock()
  searchStock(internal)
  assert.equal(q('#stockList').children.length, 1)
  await open('optiplex7060')
  assert.equal(q('#stockOptions [aria-pressed="true"]').dataset.variant, '16')
  await stock()
  searchStock('')
  await open('keyboard')
  click('#units button')
  fill('#stockQty', '0')
  fill('#quantityReason', 'Don')
  click('#unitForm .basket-save')
  assert.match(q('#stockSummary').textContent, /Disponibles 0Réservés 2/)
  await stock()
  click('[data-stock="empty"]')
  checkZeroCells()
  assert.equal(q('#stockList').children.length, 1)
  click('[data-stock="all"]')
  await open('optiplex7060')
  click('[data-variant="16"]')
  await nav('#units a[href="#dossier/RT-1009"]', 'dossier/RT-1009')
  assert.equal(q('#assigned').querySelectorAll('a').length, 2)
  for (let i = 0; i < 4; i++) click('#processOrder')
  const link = q('#assigned a')
  await nav('#assigned a', link.hash.slice(1))
  assert.equal(q('#units .unit span').textContent, 'Sorti')
  assert.equal(q('#units .unit:first-child button'), null)
  await nav('#adminNav a[href="#commandes"]', 'commandes')
  await nav('#orderRows a[href="#dossier/RT-1007"]', 'dossier/RT-1007')
  assert.equal(q('#assigned').children.length, 5)
  assert(
    w.eval(
      'new Set(records.flatMap(o=>(o.assigned||[]).map(a=>a.unit.id))).size===records.flatMap(o=>o.assigned||[]).length',
    ),
  )
  assert(
    w.eval(
      "(()=>{const before=inventory.flatMap(g=>g.units).filter(u=>u.ref).length;return allocate({lines:[{product:'noel',quantity:1}]})===false&&inventory.flatMap(g=>g.units).filter(u=>u.ref).length===before})()",
    ),
  )
  await nav('#adminNav a[href="#stock"]', 'stock')
  await nav('#adminNav a[href="#produits"]', 'produits')
  await nav('#newProduct', 'produits/nouveau')
  fill('#productName', 'Dell OptiPlex 7060')
  fill('#basePrice', '50')
  click('#productForm .basket-save')
  assert.match(q('#productError').textContent, /existe déjà/)
  fill('#productName', 'Test PC')
  fill('#productType', '2')
  await nav('#productForm .basket-save', 'produits/custom1')
  await nav('#seeStock', 'stock/custom1')
  assert.equal(q('#stockName').textContent, 'Test PC')
  click('#newUnit')
  fill('#serialInput', 'PCTEST-1')
  click('#unitForm .basket-save')
  await nav('#editCatalog', 'produits/custom1')
  click('#newOption')
  fill('#baseName', '8 Go')
  fill('#optionName', '8 go')
  click('#optionForm .basket-save')
  assert.match(q('#optionError').textContent, /distinct/)
  fill('#optionName', '16 Go')
  fill('#optionPrice', '65')
  click('#optionForm .basket-save')
  await nav('#seeStock', 'stock/custom1')
  click('[data-variant="opt2"]')
  assert.equal(q('#stockOptions').children.length, 2)
  assert.match(q('#stockOptions [aria-pressed="true"]').textContent, /65.00 CHF/)
  assert(!q('#units .unit'))
  click('#newUnit')
  fill('#serialInput', 'PCTEST-2')
  click('#unitForm .basket-save')
  click('[data-variant="base"]')
  assert.match(q('#units').textContent, /PCTEST-1/)
  assert.doesNotMatch(q('#units').textContent, /PCTEST-2/)
  await stock()
  assert.equal(q(product('custom1') + ' .free').firstChild.textContent, '2')
  assert.equal(q('#stockList').children.length, 12)
  await open('optiplex7060')
  await nav('#editCatalog', 'produits/optiplex7060')
  click('#newOption')
  fill('#optionName', '32 Go de RAM')
  fill('#optionPrice', '85')
  click('#optionForm .basket-save')
  await nav('#seeStock', 'stock/optiplex7060')
  click('[data-variant="8"]')
  assert(q('#units a[href="#dossier/RT-1007"]'))
  const links = () => Array.from(w.document.querySelectorAll('#units a'), (a) => a.href)
  const before = links()
  const editDell = () => nav('#editCatalog', 'produits/optiplex7060')
  await editDell()
  const groupValues = (axis, a, b) => {
    click('#newGroup')
    fill('#axisName', axis)
    fill('#axisValues .value-field:first-child input', a)
    fill('#axisValues .value-field:last-child input', b)
    click('#generate')
  }
  groupValues('Stockage', '256 Go', '256 go')
  assert.match(q('#groupError').textContent, /unique/)
  fill('#axisValues .value-field:last-child input', '512 Go')
  click('#generate')
  assert.equal(q('#proposalRows').children.length, 6)
  assert(q('#proposalRows input[type=checkbox]').disabled)
  click('#closeGroup')
  assert.equal(q('#variantRows').children.length, 3)
  groupValues('Stockage', '256 Go', '512 Go')
  click('#proposalRows .config-row:last-child input[type=checkbox]')
  fill('#proposalRows .config-row:nth-child(2) input[type=number]', '72.50')
  click('#generate')
  await nav('#seeStock', 'stock/optiplex7060')
  assert.equal(q('#stockOptions').children.length, 5)
  assert.deepEqual(links(), before)
  assert.match(q('#stockOptions').textContent, /72.50 CHF/)
  assert.match(q('#stockSummary').textContent, /Disponibles 9/)
  click('[data-variant="opt4"]')
  assert.match(q('#stockSummary').textContent, /Disponibles 0/)
  await editDell()
  click('#newOption')
  fill('#axisChoice', '1')
  fill('#axisValues input', '1 To')
  click('#generate')
  assert.equal(q('#proposalRows').children.length, 3)
  click('#generate')
  assert.equal(q('#variantRows').children.length, 8)
  groupValues('État', 'Bon', 'Excellent')
  assert.equal(q('#proposalRows').children.length, 16)
  click('#generate')
  await nav('#seeStock', 'stock/optiplex7060')
  assert.equal(q('#stockOptions').children.length, 16)
  click('[data-variant="8"]')
  assert.deepEqual(links(), before)
  await stock()
  assert.equal(q(product('optiplex7060') + ' .free').firstChild.textContent, '15')
  await open('optiplex7060')
  click('#newUnit')
  click('#moreUnits')
  click('#moreUnits')
  assert.equal(q('#stockQty').value, '3')
  fill('#serialInput', 'LOT-A\nLOT-B\nlot-a')
  click('#saveUnits')
  assert.match(q('#unitError').textContent, /déjà utilisé/)
  assert(!w.eval("inventory.some(g=>g.units.some(u=>u.serial==='LOT-A'))"))
  fill('#serialInput', 'LOT-A\nLOT-B\nTEST-123')
  click('#saveUnits')
  assert.match(q('#unitError').textContent, /déjà utilisé/)
  assert(!w.eval("inventory.some(g=>g.units.some(u=>u.serial==='LOT-B'))"))
  fill('#serialInput', 'LOT-A\nLOT-B')
  click('#saveUnits')
  assert.match(q('#unitError').textContent, /manquants/)
  click('#missingSerial')
  click('#saveUnits')
  assert.match(q('#stockNotice').textContent, /3 exemplaires ajoutés/)
  assert.match(q('#stockSummary').textContent, /Disponibles 12/)
  assert(w.eval("currentStock.units.slice(-3).map(u=>u.serial).join(',')==='LOT-A,LOT-B,'"))
  click('#newUnit')
  fill('#serialInput', 'LOT-C\r\nLOT-D\tLOT-E')
  assert.equal(q('#stockQty').value, '3')
  click('#saveUnits')
  click('#newUnit')
  fill('#stockQty', '25')
  click('#missingSerial')
  click('#saveUnits')
  assert.match(q('#stockSummary').textContent, /Disponibles 40/)
  assert(w.eval('new Set(currentStock.units.map(u=>u.id)).size===currentStock.units.length'))
  assert.equal(q('#units').children.length, 20)
  click('#moreRows')
  assert.equal(q('#units').children.length, 40)
  click('[data-status="hold"]')
  assert(visible('#holdHelp'))
  assert.equal(q('#units').children.length, 1)
  click('[data-status="reserved"]')
  assert(q('#units a[href="#dossier/RT-1007"]'))
  click('#newUnit')
  click('#closeUnit')
  assert(visible('#newUnit') && visible('#units'))
  assert.deepEqual(errors, [])
  w.close()
  console.log('Inventory and assignment checks passed')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
