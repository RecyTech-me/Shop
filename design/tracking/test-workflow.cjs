const {chromium}=require('playwright')
const assert=require('node:assert/strict')
const {pathToFileURL}=require('node:url')
;(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,chromiumSandbox:true})
 try{
  for(const width of [320,390,1440]){
   const page=await browser.newPage({viewport:{width,height:800}})
   const errors=[]
   page.on('pageerror',e=>errors.push(e.message))
   page.setDefaultTimeout(3500)
   await page.route('https://**/*',route=>route.abort())
   const click=selector=>page.locator(selector).first().click()
   async function check(){
    await page.waitForTimeout(300)
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Overflow at '+width+' '+page.url())
   }
   await page.goto(pathToFileURL(__dirname+'/tracking-v1-standalone.html').href+'#produit/optiplex7060')
   await check()
   for(const y of [0,400,1900,0]){
    await page.evaluate(y=>scrollTo(0,y),y)
    await page.waitForTimeout(100)
    const rect=await page.locator('#addButton').boundingBox()
    if(width<720)assert(rect.y>=0&&rect.y+rect.height<=800,JSON.stringify(rect))
   }
   await click('#addButton');await check()
   await click('#orderButton');await check()
   for(const [id,v] of Object.entries({firstName:'Alex',lastName:'Test',contactEmail:'alex@example.org',street:'Rue A 1',postal:'2000',town:'Test'}))await page.fill('#'+id,v)
   await click('#transferPay')
   for(const id of ['firstName','street','paymentMethods']){
    await click('#reviewButton')
    await click('[data-edit="'+id+'"]')
    await check()
    assert.equal(await page.evaluate(()=>document.activeElement.id),id==='paymentMethods'?'transferPay':id)
   }
   await click('#reviewButton');await click('#simulateButton');await click('#followOrder');await check()
   assert.match(await page.innerText('#transferInfo'),/RT-1001/)
   assert((await page.innerText('#transferInfo')).includes(await page.innerText('#trackTotal')))
   await click('#cancelOrder');await click('#saveAction')
   assert(await page.isHidden('#transferInfo'))
   await page.goto(pathToFileURL(__dirname+'/../admin/products-v1-standalone.html').href)
   await check()
   await click('#catalogRows a[href="#stock/optiplex7060"]');await check()
   const box=page.locator('.unit-pick label').first()
   const hit=await box.boundingBox()
   assert(hit.width>=44&&hit.height>=44)
   await box.click({position:{x:3,y:3}})
   assert(await box.locator('input').isChecked())
   assert.deepEqual(errors,[])
   await page.close()
   console.log('Workflow passed at '+width)
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
