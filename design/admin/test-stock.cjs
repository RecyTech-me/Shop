const {JSDOM,VirtualConsole}=require('jsdom')
const assert=require('node:assert/strict')
const file=__dirname+'/stock-v1-standalone.html'
const html=require('node:fs').readFileSync(file,'utf8')
const errors=[]
const virtualConsole=new VirtualConsole().on('jsdomError',e=>{errors.push(e.message);console.error(e.message.slice(0,160))})
const w=new JSDOM(html,{url:require('node:url').pathToFileURL(file).href,runScripts:'dangerously',pretendToBeVisual:true,virtualConsole,beforeParse(w){w.scrollTo=(x,y)=>{w.scrollY=y}}}).window
const q=s=>w.document.querySelector(s)
const visible=s=>q(s)&&!q(s).closest('[hidden]')
function click(s){assert(visible(s)&&!q(s).matches(':disabled'),s);q(s).click()}
function fill(s,v){q(s).value=v;q(s).dispatchEvent(new w.Event('change',{bubbles:true}))}
async function nav(s,hash){
 const moved=new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>reject(Error(s)),1200)
  w.addEventListener('hashchange',()=>{clearTimeout(timeout);resolve()},{once:true})
 })
 click(s);await moved
 assert.equal(w.location.hash,'#'+hash)
 assert.equal(w.document.querySelectorAll('main:not([hidden])').length,1)
}
const product=key=>'#stockList a[href="#stock/'+key+'"]'
const open=key=>nav(product(key),'stock/'+key)
const stock=()=>nav('#stockDetail .back-link','stock')
const searchStock=value=>{q('#stockQuery').value=value;q('#stockQuery').dispatchEvent(new w.Event('input'))}
function checkZeroCells(){
 const zeros=[...w.document.querySelectorAll('#stockList .stock-number')].filter(el=>el.firstChild.textContent==='0')
 assert(zeros.length>0)
 for(const cell of zeros){
  const css=w.getComputedStyle(cell)
  assert.notEqual(css.borderTopStyle,'dashed')
  assert.equal(parseFloat(css.paddingTop)||0,0)
  assert(['','auto'].includes(css.gridColumn),css.gridColumn)
  assert(!cell.classList.contains('empty'))
 }
}
async function run(){
 checkZeroCells()
 assert(visible('#inventory'))
 assert.equal(q('#stockList').children.length,12)
 assert.equal(q(product('optiplex7060-8')+' .free').firstChild.textContent,'8')
 await open('optiplex7060-8')
 click('#newUnit');fill('#serialInput','TEST-123');click('#unitForm .basket-save')
 assert.match(q('#stockNotice').textContent,/TEST-123/)
 assert.match(q('#stockSummary').textContent,/Disponibles 9/)
 await stock()
 searchStock('test-123')
 assert.equal(q('#stockList').children.length,1)
 await open('optiplex7060-8')
 click('#units button')
 assert.match(q('#stockSummary').textContent,/Disponibles 8/)
 click('#units button')
 assert.match(q('#stockSummary').textContent,/Disponibles 9/)
 await stock();searchStock('')
 await open('optiplex7060-16')
 click('#newUnit');fill('#serialInput',' test-123 ');click('#unitForm .basket-save')
 assert.match(q('#unitError').textContent,/déjà utilisé/)
 click('#missingSerial');click('#unitForm .basket-save')
 const internal=q('#stockNotice').textContent.match(/REC-\d+/)[0]
 await stock();searchStock(internal)
 assert.equal(q('#stockList').children.length,1)
 searchStock('')
 await open('keyboard-base')
 click('#units button');fill('#stockQty','0');click('#unitForm .basket-save')
 assert.match(q('#stockSummary').textContent,/Disponibles 0 · Réservés 2/)
 await stock();click('[data-stock="empty"]');checkZeroCells()
 assert.equal(q('#stockList').children.length,1)
 click('[data-stock="all"]')
 await open('optiplex7060-16')
 await nav('#units a[href="#dossier/RT-1009"]','dossier/RT-1009')
 assert.equal(q('#assigned').querySelectorAll('a').length,2)
 for(let i=0;i<4;i++)click('#processOrder')
 const link=q('#assigned a')
 await nav('#assigned a',link.hash.slice(1))
 assert.equal(q('#units .unit span').textContent,'Sorti')
 assert.equal(q('#units .unit:first-child button'),null)
 await nav('#adminNav a[href="#commandes"]','commandes')
 await nav('#orderRows a[href="#dossier/RT-1007"]','dossier/RT-1007')
 assert.equal(q('#assigned').children.length,5)
 assert(w.eval('new Set(records.flatMap(o=>(o.assigned||[]).map(a=>a.unit.id))).size===records.flatMap(o=>o.assigned||[]).length'))
 assert(w.eval("(()=>{const before=inventory.flatMap(g=>g.units).filter(u=>u.ref).length;return allocate({lines:[{product:'noel',quantity:1}]})===false&&inventory.flatMap(g=>g.units).filter(u=>u.ref).length===before})()"))
 assert.deepEqual(errors,[])
 w.close()
 console.log('Inventory and assignment checks passed')
}
run().catch(e=>{console.error(e);process.exitCode=1})
