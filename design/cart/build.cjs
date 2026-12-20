require('../shared/build.cjs')
const fs=require('node:fs')
const read=path=>fs.readFileSync(path,'utf8')
let page=read('../catalogue/catalogue-v1-standalone.html')
page=page.replace('RecyTech — Catalogue V2','RecyTech — Panier V2')
 .replace(/#miniCart\{[^\n]+[\s\S]*?\.cart-continue\{[^\n]+\n/,'')
 .replace(/<dialog id="miniCart".*?<\/dialog>/,read('cart.html.part').replace('<!-- promo -->',read('promo.html.part').replaceAll('PREFIX','cart')))
 .replace('</style>',read('cart.css')+read('promo.css')+'\n</style>')
 .replace('<fieldset id="accessoryField">','<p class="included-power" id="includedPower" hidden><svg aria-hidden="true"><use href="#check"/></svg><span id="powerLabel"></span></p><fieldset id="accessoryField">')
 .replace('<legend>Accessoires</legend>', '<legend>Accessoires en option</legend>')
 .replace("$('accessoryField').hidden=!model.accessory;",`$('includedPower').hidden=p[2]===4;
 $('powerLabel').textContent=p[8]?'Câbles d’alimentation fournis':p[2]===1?'Chargeur fourni':'Câble d’alimentation fourni';
 $('accessoryField').hidden=!model.accessory;`)
 .replace("const slug=location.hash.slice(1);",`const slug=location.hash.slice(1)||'panier';
 editing=-1;$('cartPage').hidden=slug!=='panier';
 if(slug==='panier'){
  currentProduct=null;$('listing').hidden=true;$('productPage').hidden=true;
  drawCart();transitionTo($('cartPage'));$('cartTitle').focus({preventScroll:true});
  window.scrollTo(0,0);return;
 }`)
 .replace('if(!currentProduct)window.scrollTo(0,target)','if(!$("listing").hidden)window.scrollTo(0,target)')
 .replace("function productPrice(){",()=>read('shipping.js')+'\n'+read('promo.js')+'\nfunction productPrice(){')
 .replace("function productPrice(){return getVariants(currentProduct)[selectedVariant].price+(accessory?5:0)}","function productPrice(){return getVariants(currentProduct)[selectedVariant].price}")
 .replace("format(productPrice()*quantity)","format(productPrice()*quantity+(accessory?cablePrice:0))")
 .replace("hidden=quantity===1||!stock","hidden=(quantity===1&&!accessory)||!stock")
 .replace("accessory=e.target.checked","accessory=getModel(currentProduct).accessory&&e.target.checked")
 .replace("getModel(currentProduct).specs.map", "[...getModel(currentProduct).specs,['Poids',productWeight(currentProduct)>0?weightLabel(productWeight(currentProduct)):'À confirmer']].map")
 .replace('function loadOriginal(key,priority){',`function loadOriginal(key,priority){
  if(key==='optiplex7060')return decodePhoto(key,priority,'https://shop.recytech.me/static/uploads/products/1777666634411-9cf434c190572ca2.png').catch(()=>decodePhoto(key,priority,originalPhotos[key]));
  return decodePhoto(key,priority,originalPhotos[key]);
 }
 function decodePhoto(key,priority,url){`)
 .replace('image.src=originalPhotos[key];','image.src=url;')
 .replace(/function updateCart\(\)[\s\S]*?<\/script>/,()=>read('cart.js')+'\n</script>')
if(page.includes('miniCart')||!page.includes('class="basket-layout"'))throw Error('build mismatch')
new Function(page.match(/<script>([\s\S]*?)<\/script>/)[1])
fs.writeFileSync('cart-v1-standalone.html',page)
