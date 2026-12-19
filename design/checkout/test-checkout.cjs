const fs=require('node:fs'),assert=require('node:assert/strict')
const html=fs.readFileSync(__dirname+'/checkout-v1-standalone.html','utf8')
const js=html.match(/<script>([\s\S]*?)<\/script>/)[1]
const nodes={},make=()=>({value:'',innerHTML:'',textContent:'',checked:false,hidden:true,disabled:false,events:{},classList:{toggle(){}},addEventListener(k,f){this.events[k]=f},setAttribute(){},focus(){},checkValidity(){return this.valid!==false},reset(){},querySelector(){return null},querySelectorAll(){return []}})
const doc={getElementById(id){return nodes[id]??=make()},addEventListener(){}},win={addEventListener(){},scrollTo(){}},loc={hash:''}
const api=new Function('document','window','location','history','requestAnimationFrame',js+'\nreturn {quoteDelivery,shippingRules,productModels,refreshDelivery,route,changeLine,cartItems,listingProduct,products}')(doc,win,loc,{replaceState(a,b,h){loc.hash=h}},f=>f())
const go=h=>{loc.hash='#'+h;api.route()}
const n=nodes
const pay=id=>{
 for(const key of ['card','transfer','cash','bitcoin'])doc.getElementById(key+'Pay').checked=key===id
 n.paymentMethods.events.change()
}
assert.equal(n.checkout.hidden,false)
assert.equal(n.coTotal.textContent,'136.00 CHF')
assert.equal(n.cashOption.hidden,true)
assert.match(n.checkoutLines.innerHTML,/Câble vidéo/)
assert.match(n.checkoutLines.innerHTML,/16 Go/)
n.differentBilling.checked=true
n.differentBilling.events.change()
assert.equal(n.billingAddress.disabled,false)
pay('bitcoin')
assert.equal(n.coSaving.textContent,'−11.50 CHF')
assert.equal(n.coTotal.textContent,'124.50 CHF')
go('panier')
n.pickup.checked=true
n.orderButton.events.click()
go(loc.hash)
assert.equal(n.cashOption.hidden,false)
assert.equal(n.coMode.textContent,'Retrait')
assert.match(html,/Retrait sur rendez-vous/)
assert.match(html,/le lieu, la date et l’heure du retrait/)
assert(n.deliveryAddress.disabled&&n.billingAddress.disabled)
pay('cash')
assert.equal(n.coTotal.textContent,'103.50 CHF')
go('panier')
n.pickup.checked=false
go('commande')
assert(n.cardPay.checked&&n.cashPay.disabled)
assert.equal(n.coTotal.textContent,'136.00 CHF')
assert(!n.deliveryAddress.disabled&&!n.billingAddress.disabled)
pay('transfer')
assert.equal(n.verifyPayment.textContent,'Virement bancaire')
assert.doesNotMatch(html,/Les articles sont réservés pendant/)
n.checkoutForm.valid=false
go('verification')
assert(n.reviewPanel.hidden)
n.checkoutForm.valid=true
for(const [key,value] of Object.entries({firstName:'Alex',lastName:'Test',street:'Rue du Test 1',postal:'2017',town:'Boudry',billTown:'Neuchâtel'}))doc.getElementById(key).value=value
n.checkoutForm.events.submit({preventDefault(){}})
api.route()
assert(!n.reviewPanel.hidden)
assert.equal(n.verifyContact.textContent.trim(),'Alex Test')
assert.match(n.verifyAddress.textContent,/2017 Boudry/)
assert.match(n.verifyBilling.textContent,/Neuchâtel/)
go('commande')
assert.equal(n.firstName.value,'Alex')
go('verification')
n.simulateButton.events.click()
go(loc.hash)
assert.equal(api.cartItems.length,0)
assert.equal(n.checkoutDone.hidden,false)
assert.match(n.doneSummary.textContent,/136.00 CHF/)
go('verification')
assert(!n.cartPage.hidden)
console.log('Checkout checks passed')
