const fs=require('node:fs')
const read=file=>fs.readFileSync(__dirname+'/'+file,'utf8')
let html=read('../checkout/checkout-v1-standalone.html')
function patch(key,value){
 if(html.split(key).length!==2)throw Error(key)
 html=html.replace(key,()=>value)
}
patch('RecyTech — Commande V2','RecyTech — Suivi V2')
patch('</style>',read('tracking.css')+'</style>')
patch('<footer class="site-footer">',read('tracking.html.part')+'<footer class="site-footer">')
patch('<button data-preview="Suivi de commande — à concevoir">Suivre ma commande</button>','<a href="#suivi">Suivre ma commande</a>')
patch('<a href="#catalogue">Retour à la boutique</a>','<a id="followOrder" href="#suivi">Suivre ma commande</a> <a class="shopAgain" href="#catalogue">Retour à la boutique</a>')
patch("let slug=location.hash.slice(1)||'commande';",`let slug=location.hash.slice(1)||'suivi';
 $('tracking').hidden=true;
 if(slug==='suivi'){showOrder();return;}`)
patch(' simulated=true;', ' captureOrder();\n simulated=true;')
const seed=html.match(/if\(!location.hash\)\{\n mergeLine[^}]+\}/)
if(!seed)throw Error('Missing checkout demo data')
patch(seed[0],read('tracking.js'))
new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1])
fs.writeFileSync(__dirname+'/tracking-v1-standalone.html',html)
