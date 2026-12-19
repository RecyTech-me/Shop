const fs=require('node:fs')
const read=path=>fs.readFileSync(path,'utf8')
let page=read('../catalogue/catalogue-v1-standalone.html')
page=page.replace('RecyTech — Catalogue V2','RecyTech — Panier V2')
 .replace(/#miniCart\{[^\n]+[\s\S]*?\.cart-continue\{[^\n]+\n/,'')
 .replace(/<dialog id="miniCart".*?<\/dialog>/,read('cart.html.part'))
 .replace('</style>',read('cart.css')+'\n</style>')
 .replace("const slug=location.hash.slice(1);",`const slug=location.hash.slice(1)||'panier';
 editing=-1;$('cartPage').hidden=slug!=='panier';
 if(slug==='panier'){
  currentProduct=null;$('listing').hidden=true;$('productPage').hidden=true;
  drawCart();transitionTo($('cartPage'));$('cartTitle').focus({preventScroll:true});
  window.scrollTo(0,0);return;
 }`)
 .replace('if(!currentProduct)window.scrollTo(0,target)','if(!$("listing").hidden)window.scrollTo(0,target)')
 .replace(/function updateCart\(\)[\s\S]*?<\/script>/,()=>read('cart.js')+'\n</script>')
if(page.includes('miniCart')||!page.includes('class="basket-layout"'))throw Error('build mismatch')
new Function(page.match(/<script>([\s\S]*?)<\/script>/)[1])
fs.writeFileSync('cart-v1-standalone.html',page)
