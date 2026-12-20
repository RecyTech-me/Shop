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
  url: require('node:url').pathToFileURL(file).href + '#commandes',
  runScripts: 'dangerously',
  pretendToBeVisual: true,
  virtualConsole,
  beforeParse(w) {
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
const detail = (n) => nav('a[href="#dossier/RT-' + n + '"]', 'dossier/RT-' + n)
const list = () => nav('#adminNav a[href="#commandes"]', 'commandes')
const processNext = () => {
  click('#processOrder')
  assert(visible('#abortOp'))
  click('#processOrder')
}
function search(value) {
  q('#findOrder').value = value
  q('#findOrder').dispatchEvent(new w.Event('input'))
}
async function run() {
  assert.equal(q('#orderCount').textContent, '9 commandes')
  assert(!visible('#orderPages'))
  const firstRef = () => q('#orderRows .ref').textContent
  assert.equal(firstRef(), 'RT-1009')
  assert.match(q('#orderRows small').textContent, /17:42/)
  click('[data-order-sort="date"]')
  assert.equal(firstRef(), 'RT-1001')
  click('[data-order-sort="amount"]')
  assert.equal(firstRef(), 'RT-1002')
  click('[data-order-sort="amount"]')
  assert.equal(firstRef(), 'RT-1009')
  click('[data-order-sort="date"]')
  for (const [key, n] of [
    ['cancelled', 1003],
    ['issue', 1003],
    ['failed', 1005],
    ['wait', 1006],
  ]) {
    click('[data-group="' + key + '"]')
    assert.equal(firstRef(), 'RT-' + n)
    assert.equal(q('#orderCount').textContent, '1 commande')
  }
  click('[data-group="all"]')
  search('lea')
  assert.equal(q('#orderCount').textContent, '1 commande')
  search('xxxx')
  assert(visible('#noOrders'))
  click('#clearOrders')
  click('[data-group="ready"]')
  assert.equal(q('#orderCount').textContent, '2 commandes')
  w.scrollTo(0, 382)
  await detail(1009)
  assert.equal(q('#trackTotal').textContent, '136.00 CHF')
  click('#processOrder')
  click('#abortOp')
  assert.equal(q('#orderState').textContent, 'Commande confirmée')
  processNext()
  assert(!q('#swapView') && !visible('#editContact') && !visible('#cancelOrder'))
  assert.equal(q('#orderState').textContent, 'En préparation')
  processNext()
  processNext()
  assert.equal(q('#orderState').textContent, 'Commande livrée')
  assert(!visible('#processOrder'))
  await list()
  assert.equal(w.scrollY, 382)
  assert.equal(q('[data-group="closed"] span').textContent, '1')
  assert.equal(q('#orderCount').textContent, '1 commande')
  click('[data-group="all"]')
  await detail(1008)
  processNext()
  processNext()
  assert.match(q('#processOrder').textContent, /espèces/)
  processNext()
  assert.equal(q('#paymentBadge').textContent, 'Payé')
  processNext()
  assert.equal(q('#orderState').textContent, 'Commande retirée')
  await list()
  await detail(1006)
  assert.match(q('#processOrder').textContent, /virement/)
  processNext()
  assert.equal(q('#paymentBadge').textContent, 'Payé')
  await list()
  await detail(1005)
  assert(!visible('#processOrder'))
  await list()
  await detail(1003)
  assert.equal(q('#paymentBadge').textContent, 'À rembourser')
  processNext()
  assert.equal(q('#paymentBadge').textContent, 'Remboursé')
  assert(!visible('#processOrder'))
  await list()
  await detail(1001)
  assert(visible('#cases'))
  assert.match(q('#caseList').textContent, /clavier/)
  await list()
  click('[data-group="issue"]')
  assert(visible('#noOrders'))
  click('[data-group="cancelled"]')
  assert.equal(firstRef(), 'RT-1003')
  click('[data-group="all"]')
  w.eval("for(let i=0;i<32;i++)records.push({...records[0],ref:'RT-'+(1100+i)})")
  click('[data-group="all"]')
  assert(visible('#orderPages'))
  assert.equal(q('#orderRows').children.length, 20)
  assert(q('#prevOrders').disabled)
  click('#nextOrders')
  assert.equal(q('#pageLabel').textContent, 'Page 2 sur 3')
  const opened = firstRef()
  w.scrollTo(0, 640)
  await detail(opened.slice(3))
  await nav('#tracking .back-link', 'commandes')
  assert.equal(w.scrollY, 640)
  assert.equal(w.document.activeElement.hash, '#dossier/' + opened)
  assert.equal(q('#pageLabel').textContent, 'Page 2 sur 3')
  click('#nextOrders')
  assert.equal(q('#orderRows').children.length, 1)
  assert(q('#nextOrders').disabled)
  click('#prevOrders')
  search('RT-1001')
  assert(!visible('#orderPages'))
  assert.equal(firstRef(), 'RT-1001')
  assert.deepEqual(errors, [])
  w.close()
  console.log('Order management checks passed')
}
run().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
