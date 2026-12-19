const fs=require('node:fs')
const read=name=>fs.readFileSync(__dirname+'/'+name,'utf8')
let page=read('../cart/cart-v1-standalone.html')
function replace(key,value){
 if(page.split(key).length!==2)throw Error('Unexpected cart template: '+key)
 page=page.replace(key,()=>value)
}
replace('RecyTech — Panier V2','RecyTech — Commande V2')
replace('</style>',read('checkout.css')+'</style>')
replace('<footer class="site-footer">',read('checkout.html.part')+'<footer class="site-footer">')
replace(' data-preview="La saisie des coordonnées et le paiement seront disponibles dans la prochaine maquette."','')
replace("const slug=location.hash.slice(1)||'panier';",`let slug=location.hash.slice(1)||'commande';
 $('checkout').hidden=true;
 if(['commande','verification','simulation'].includes(slug)){
  if(openCheckout(slug))return;
  slug='panier';history.replaceState(null,'','#panier');
 }`)
const init="window.addEventListener('hashchange',route);"
replace(init,read('checkout.js')+'\n'+init)
fs.writeFileSync(__dirname+'/checkout-v1-standalone.html',page)
