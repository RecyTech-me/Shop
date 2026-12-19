let editing=-1;
const itemProduct=x=>products.find(p=>p[6]===x.product);
const itemVariant=x=>getVariants(itemProduct(x)).find(v=>v.id===x.variant);
function makeLine(p,v,cable,n){
 return {product:p[6],name:p[0],variant:v.id,configuration:v.name,accessory:cable,quantity:n,unit:v.price+(cable?5:0)};
}
function mergeLine(line){
 const found=cartItems.find(x=>x.product===line.product&&x.variant===line.variant&&x.accessory===line.accessory);
 if(found)found.quantity+=line.quantity;else cartItems.push(line);
 return cartItems.indexOf(found||line);
}
function editor(x,i){
 const p=itemProduct(x),variants=getVariants(p);
 const options=variants.length>1?'<fieldset><legend>Configuration</legend><div class="option-grid">'+variants.map(v=>{
  const disabled=v.id!==x.variant&&getAvailable(p,v)<x.quantity;
  return '<label class="selection-card"><input type="radio" name="cartVariant" value="'+v.id+'" '+(v.id===x.variant?'checked ':'')+(disabled?'disabled':'')+'><strong>'+v.name+'</strong><small>'+(disabled?'Stock insuffisant':format(v.price))+'</small></label>'
 }).join('')+'</div></fieldset>':'';
 const cable=getModel(p).accessory?'<label class="accessory-option"><input type="checkbox" id="cartCable" '+(x.accessory?'checked':'')+'><span>Câble vidéo</span><strong>+ 5.00 CHF / unité</strong></label>':'';
 return '<div class="basket-editor" id="editLine">'+options+cable+'<div class="edit-controls"><button class="basket-cancel" data-action="cancel" data-index="'+i+'">Annuler</button><button class="basket-save" data-action="save" data-index="'+i+'">Enregistrer</button></div></div>'
}
function cartRow(x,i){
 const p=itemProduct(x),v=itemVariant(x),variants=getVariants(p);
 const info=[variants.length>1?v.name:'',x.accessory?'Câble vidéo inclus dans le prix':'',p[8]?'Ordinateur, écran, clavier et souris':''].filter(Boolean).join(' · ');
 const link='#produit/'+x.product;
 const attr=' data-index="'+i+'"';
 const limit=getAvailable(p,v)===0;
 const edit=getModel(p).accessory||variants.length>1?'<button data-action="edit" aria-expanded="'+(i===editing)+'"'+attr+'>Modifier</button>':'';
 return '<article class="basket-item"><a class="basket-image" href="'+link+'" tabindex="-1" aria-hidden="true">'+photo(p)+'</a>'+
 '<div class="basket-info"><h2><a href="'+link+'">'+x.name+'</a></h2>'+(info?'<p>'+info+'</p>':'')+
 '<div class="basket-actions">'+edit+'<button data-action="remove"'+attr+' data-remove="'+i+'" aria-label="Retirer '+x.name+'">Retirer</button></div></div>'+
 '<div class="quantity"><button data-action="decrease"'+attr+' aria-label="Diminuer la quantité de '+x.name+'" '+(x.quantity===1?'disabled':'')+'>−</button><output>'+x.quantity+'</output><button data-action="increase"'+attr+' aria-label="Augmenter la quantité de '+x.name+'" '+(limit?'disabled':'')+'>+</button></div>'+
 '<div class="basket-amount"><strong>'+format(x.quantity*x.unit)+'</strong>'+(x.quantity>1?'<small>'+format(x.unit)+' / unité</small>':'')+(limit?'<small>Stock maximal</small>':'')+'</div>'+
 (editing===i?editor(x,i):'')+'</article>';
}
function drawCart(){
 const count=cartItems.reduce((n,x)=>n+x.quantity,0);
 $('cartCount').textContent=count;
 $('cartButton').setAttribute('aria-label','Panier, '+count+' article'+(count===1?'':'s'));
 $('itemCount').textContent=count;
 $('cartLayout').hidden=!count;$('cartEmpty').hidden=!!count;$('continueShopping').hidden=!count;
 $('cartItems').innerHTML=cartItems.map(cartRow).join('');
 $('cartTotal').textContent=format(cartItems.reduce((n,x)=>n+x.unit*x.quantity,0));
 if(!$('cartPage').hidden)refreshPhotos($('cartItems'),true);
}
function updateCart(){
 render();drawCart();
 if(currentProduct)updatePurchase();
}
function changeLine(i,action,id,cable){
 const x=cartItems[i];if(!x)return;
 const p=itemProduct(x),v=itemVariant(x);
 let focus=action;
 if(action==='increase'&&getAvailable(p,v)>0)x.quantity++;
 if(action==='decrease'&&x.quantity>1)x.quantity--;
 if(action==='remove'){cartItems.splice(i,1);editing=-1;i=Math.min(i,cartItems.length-1)}
 if(action==='edit'){editing=editing===i?-1:i}
 if(action==='cancel'){editing=-1;focus='edit'}
 if(action==='save'){
  const next=getVariants(p).find(opt=>opt.id===id);
  if(!next||(next.id!==v.id&&getAvailable(p,next)<x.quantity))return;
  const updated=makeLine(p,next,!!cable&&!!getModel(p).accessory,x.quantity);
  cartItems.splice(i,1);
  const duplicate=cartItems.some(y=>y.product===x.product&&y.variant===next.id&&y.accessory===updated.accessory);
  if(duplicate)i=mergeLine(updated);else cartItems.splice(i,0,updated);
  choices.set(p[6],{selectedVariant:getVariants(p).findIndex(opt=>opt.id===id),quantity:1,accessory:updated.accessory});
  editing=-1;focus='edit';
 }
 updateCart();
 const panel=$('cartItems');
 const target=panel.querySelector('[data-index="'+i+'"][data-action="'+focus+'"]:not(:disabled)')||panel.querySelector('[data-index="'+i+'"]:not(:disabled)')||$('cartEmpty').querySelector('a');
 target?.focus({preventScroll:true});
}
$('addButton').addEventListener('click',()=>{
 const p=currentProduct,v=getVariants(p)[selectedVariant];
 if(quantity>getAvailable(p,v))return;
 mergeLine(makeLine(p,v,accessory,quantity));updateCart();location.hash='panier';
});
$('cartButton').addEventListener('click',()=>{location.hash='panier';window.scrollTo(0,0)});
$('cartItems').addEventListener('click',e=>{
 const b=e.target.closest('[data-action]');if(!b)return;
 const i=Number(b.dataset.index),action=b.dataset.action;
 if(action==='save'){
  const id=$('cartItems').querySelector('input[name="cartVariant"]:checked')?.value||cartItems[i].variant;
  changeLine(i,action,id,$('cartCable')?.checked);
 }else changeLine(i,action);
});
window.addEventListener('hashchange',route);
if(!location.hash){
 mergeLine(makeLine(products[2],getVariants(products[2])[1],false,1));
 mergeLine(makeLine(products[3],getVariants(products[3])[0],true,1));
}
updateCart();route();
