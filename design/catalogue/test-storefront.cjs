const fs=require('fs'),assert=require('node:assert/strict')
for(const file of ['catalogue-v1-standalone.html','product-v1-standalone.html']){
 
 const base=require('node:path').resolve(__dirname,file.startsWith('product')&&!fs.existsSync(__dirname+'/'+file)?'../product':'.',file); const js=fs.readFileSync(base,'utf8').match(/<script>([\s\S]*?)<\/script>/)[1]
 assert.match(fs.readFileSync(base,"utf8"),/html\{overflow-y:auto;scrollbar-gutter:stable\}/)
 const nodes={},make=()=>({value:'',innerHTML:'',textContent:'',checked:false,hidden:true,disabled:false,events:{},classes:new Set(),classList:{toggle(k,v){this[k]=v}},addEventListener(k,f){this.events[k]=f},setAttribute(){},focus(){},showModal(){this.open=true},close(){this.open=false},querySelector(){return null},querySelectorAll(){return []}})
 const doc={getElementById(id){return nodes[id]??=make()},addEventListener(){}},win={addEventListener(){},scrollTo(x,y){this.scrollY=y}},loc={hash:''}
 const api=new Function('document','window','location','history','requestAnimationFrame',js+'\nreturn {returnHome,route,render,products,getVariants,listingProduct,setSort,cartItems,reset}')(doc,win,loc,{},f=>f())
 const go=slug=>{loc.hash='#'+slug;api.route()}
 const click=id=>nodes[id].events.click()
 const choose=n=>nodes.variantOptions.events.change({target:{name:'configuration',value:String(n)}})
 const remove=()=>nodes.cartItems.events.click({target:{closest(){return {dataset:{remove:'0'}}}}})
 assert.equal(nodes.listing.hidden,file.startsWith('product'))
 go('catalogue')
 const markup=nodes.products.innerHTML
 assert.equal((markup.match(/class="from"/g)||[]).length,1)
 assert.equal((markup.match(/<a class="product /g)||[]).length,12)
 assert.equal((markup.match(/href="data:image\/webp/g)||[]).length,11)
 assert(!markup.includes('undefined'))
 nodes.searchInput.value='Dell';nodes.maxPrice.value='49';api.setSort('priceDown');api.render()
 assert.equal(nodes.filterButton.classList['has-filter'],true)
 click('reset');assert.equal(nodes.searchInput.value,'Dell');assert.equal(nodes.filterButton.classList['has-filter'],false)
 assert(nodes.products.innerHTML.split('</a>')[0].includes('7060'))
 api.reset()
 win.scrollY=538;nodes.products.events.click({target:{closest(){return{hash:'#produit/optiplex7060'}}}})
 go('produit/optiplex7060');choose(1);nodes.videoCable.events.change({target:{checked:true}})
 assert.equal(nodes.productPage.classList['page-enter'],true)
 assert(nodes.specList.innerHTML.includes('16 Go'));assert.equal(nodes.addTotal.hidden,true)
 click('increaseQty');assert.equal(nodes.addTotal.hidden,false);assert.equal(nodes.addTotal.textContent,'140.00 CHF')
 go('catalogue');assert.equal(win.scrollY,538)
 assert.equal(nodes.listing.classList['page-enter'],true);assert.equal(nodes.productPage.classList['page-enter'],false)
 go('produit/optiplex7060');assert.equal(nodes.videoCable.checked,true);assert.equal(nodes.unitPrice.textContent,'70.00 CHF');assert.equal(nodes.qtyValue.textContent,2)
 click('addButton');assert.equal(nodes.cartTotal.textContent,'140.00 CHF');assert.equal(nodes.detailStock.textContent,'3 en stock')
 click('continueShopping');assert.equal(loc.hash,'catalogue');go('catalogue')
 assert.equal(api.listingProduct(api.products[2])[4],11)
 remove();assert.equal(api.listingProduct(api.products[2])[4],13)
 go('produit/noel');click('increaseQty');click('addButton');assert(nodes.addButton.disabled)
 assert.equal(api.listingProduct(api.products[3])[4],0);assert.equal(api.listingProduct(api.products[2])[4],11)
 assert(!nodes.products.innerHTML.includes('#produit/p2417h'));remove()
 assert.equal(api.listingProduct(api.products[3])[4],2)
 go('produit/optiplex7060');choose(0);for(let i=0;i<7;i++)click('increaseQty');click('addButton')
 assert.deepEqual(api.listingProduct(api.products[2]).slice(3,6),[65,5,false])
 go('catalogue');go('produit/optiplex7060');assert.equal(nodes.detailStock.textContent,'5 en stock')
 const html=fs.readFileSync(base,'utf8')
 assert.equal((html.match(/class="brand" href="#catalogue"/g)||[]).length,2)
 assert(html.includes('href="https://recytech.me/">L’association'))
 const cartCount=nodes.cartCount.textContent
 api.returnHome();go('catalogue')
 assert.equal(win.scrollY,0);assert.equal(nodes.listing.hidden,false)
 assert.equal(nodes.cartCount.textContent,cartCount)
 win.scrollY=400;api.returnHome();assert.equal(win.scrollY,0)
 console.log(file,'passed')
}
async function testPhotos(){
 const source=require('node:path').join(__dirname,'catalogue-v1-standalone.html')
 const script=fs.readFileSync(source,'utf8').match(/<script>([\s\S]*?)<\/script>/)[1]
 const fragment=script.slice(script.indexOf('const frames='),script.indexOf('const photoObserver='))
 let size=900
 class MockImage{
  style={setProperty(){}}
  decode(){this.naturalWidth=this.naturalHeight=size;return size?Promise.resolve():Promise.reject(Error('offline'))}
 }
 const {improvePhoto,originalPhotos}=new Function('Image',fragment+';return {improvePhoto,originalPhotos}')(MockImage)
 assert.equal(Object.keys(originalPhotos).length,11)
 for(const dim of [0,100,900]){
  size=dim
  let replacement=null
  const frame={dataset:{photo:'optiplex7060'},isConnected:true,getAttribute:()=> 'Dell OptiPlex 7060',replaceWith(img){replacement=img}}
  improvePhoto(frame,'high')
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(Boolean(replacement),dim===900)
  if(replacement)assert.equal(replacement.alt,'Dell OptiPlex 7060')
 }
 console.log('Image replacement, lower resolution and offline fallback passed')
}
testPhotos().catch(err=>{console.error(err);process.exitCode=1})
