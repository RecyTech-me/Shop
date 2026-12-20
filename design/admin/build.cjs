const fs=require('node:fs')
const read=file=>fs.readFileSync(__dirname+'/'+file,'utf8')
let html=read('../tracking/tracking-v1-standalone.html')
function patch(key,value){
 if(html.split(key).length!==2)throw Error(key)
 html=html.replace(key,()=>value)
}
patch('RecyTech — Suivi V2','RecyTech — Commandes · Administration')
patch('</style>',read('orders.css')+read('stock.css')+read('products.css')+read('inventory.css')+read('sale.css')+read('support.css')+read('promotions.css')+read('documents.css')+read('emails.css')+read('contact.css')+read('dashboard.css')+'</style>')
patch('<div class="header-right">','<nav id="adminNav" aria-label="Administration"><a href="#accueil">Accueil</a><a href="#commandes">Commandes</a><a href="#produits">Produits</a><a href="#stock">Stock</a><a href="#promos">Promos</a><a href="#emails">E-mails</a></nav><div class="header-right" hidden>')
patch('<main class="shell" id="listing">',read('dashboard.html.part')+read('emails.html.part')+read('promotions.html.part')+read('sale.html.part').replace('<!-- promo -->',read('../cart/promo.html.part').replaceAll('PREFIX','sale'))+read('orders.html.part')+read('stock.html.part')+read('products.html.part')+'<main class="shell" id="listing" hidden>')
patch('<footer class="site-footer">','<footer class="site-footer" hidden>')
patch('<p id="orderNote"></p>',`<p id="orderNote"></p>
<div id="assigned" hidden></div><div id="operations" hidden>
<p id="operationHint" role="status"></p>
<div class="op-buttons"><button id="abortOp" hidden>Revenir</button><button class="basket-save" id="processOrder"></button></div>
</div>`)
patch('<div class="co-panel" id="orderDetails">','<section class="co-panel" id="cases" hidden><div class="co-heading"><h2>Service après-vente</h2><button id="newCase">+ Nouvelle demande</button></div><div id="caseList"></div></section><div class="co-panel" id="orderDetails">')
patch("for(const key of components)units.push(productModels[key]?.weightGrams);","if(line.weights)units.push(...line.weights);else for(const key of components)units.push(productModels[key]?.weightGrams);")
patch("$('orderLines').innerHTML=order.lines.map(checkoutLine).join('');","if(order.manual)manualOrderLines(order);else $('orderLines').innerHTML=order.lines.map(checkoutLine).join('');")
patch('<strong id="trackTotal"></strong></p>','<strong id="trackTotal"></strong></p>'+read('documents.html.part'))
patch('<button id="editContact">','<button id="contactClient">Contacter le client</button><button id="editContact">')
patch('<form id="trackForm"',read('contact.html.part')+'<form id="trackForm"')
const shopRoute=html.match(/function route\(\)\{[\s\S]*?\n\}/)
if(!shopRoute)throw Error('Missing shop route')
patch(shopRoute[0],"")
patch('updateCart();route();',read('orders.js')+'\n'+read('stock.js')+'\n'+read('products.js')+'\n'+read('photos.js')+'\n'+read('inventory.js')+'\n'+read('sale.js')+'\n'+read('support.js')+'\n'+read('promotions.js')+'\n'+read('documents.js')+'\n'+read('emails.js')+'\n'+read('contact.js')+'\n'+read('dashboard.js')+'\nroute();')
new Function(html.match(/<script>([\s\S]*?)<\/script>/)[1])
fs.writeFileSync(__dirname+'/orders-v1-standalone.html',html)
fs.writeFileSync(__dirname+'/stock-v1-standalone.html',html.replace('RecyTech — Commandes · Administration','RecyTech — Stock · Administration').replace("const initialAdminPage='commandes'","const initialAdminPage='stock'"))
fs.writeFileSync(__dirname+'/products-v1-standalone.html',html.replace('RecyTech — Commandes · Administration','RecyTech — Produits · Administration').replace("const initialAdminPage='commandes'","const initialAdminPage='produits'"))
fs.writeFileSync(__dirname+'/promotions-v1-standalone.html',html.replace('RecyTech — Commandes · Administration','RecyTech — Promos · Administration').replace("const initialAdminPage='commandes'","const initialAdminPage='promos'"))
fs.writeFileSync(__dirname+'/emails-v1-standalone.html',html.replace('RecyTech — Commandes · Administration','RecyTech — E-mails · Administration').replace("const initialAdminPage='commandes'","const initialAdminPage='emails'"))
fs.writeFileSync(__dirname+'/dashboard-v1-standalone.html',html.replace('RecyTech — Commandes · Administration','RecyTech — Tableau de bord · Administration').replace("const initialAdminPage='commandes'","const initialAdminPage='accueil'"))
