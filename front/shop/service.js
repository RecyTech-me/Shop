// Browser demo adapter. Keep private contact data in memory only.
const sessionOrders=new Map();
const cartKey='recytech.shop.cart.2';
function saveBasket(){
 try{
  if(!cartItems.length){sessionStorage.removeItem(cartKey);return}
  const lines=cartItems.map(({product,variant,accessory,quantity})=>({product,variant,accessory,quantity}));
  sessionStorage.setItem(cartKey,JSON.stringify({lines,pickup:$('pickup').checked,code:basketCode.current?.code}));
 }catch{/* Private browsing may disable storage. */}
}
function restoreBasket(){
 let data;
 try{data=JSON.parse(sessionStorage.getItem(cartKey))}catch{return}
 if(!Array.isArray(data?.lines))return;
 let changed=false;
 for(const stored of data.lines){
  const p=stored&&itemProduct(stored),v=p&&itemVariant(stored);
  if(!v||!Number.isInteger(stored.quantity)||stored.quantity<1){changed=true;continue}
  const quantity=Math.min(getAvailable(p,v),stored.quantity);
  if(quantity!==stored.quantity)changed=true;
  if(quantity)mergeLine(makeLine(p,v,stored.accessory===true,quantity));
 }
 if(data.pickup===true)$('pickup').checked=true;
 if(data.code&&typeof data.code==='string'&&cartItems.length){
  $('cartCode').value=data.code;
  $('cartApply').click();
 }
 if(changed)notifySaved('Panier ajusté aux disponibilités.');
}
function servicePage(id,title){
 const main=$(id),h=main.querySelector('h1');
 main.hidden=false;currentProduct=null;
 h.textContent=title;transitionTo(main);window.scrollTo(0,0);h.focus({preventScroll:true});
}
function showInfo(slug){
 const page=Object.hasOwn(pages,slug)?pages[slug]:null,body=$('pageBody');
 body.replaceChildren();
 const add=(parent,tag,value)=>{const el=document.createElement(tag);el.textContent=value;parent.append(el);return el};
 if(!page){
  servicePage('information','Page introuvable');
  add(body,'p','Cette page ou ce produit n’est plus disponible.');
  add(body,'a','Voir les produits').href='#catalogue';return;
 }
 servicePage('information',page.title);
 add(body,'p',page.intro);
 if(slug==='remboursements-retours')add(body,'a','Faire une demande depuis ma commande').href='#suivi';
 for(const block of page.sections){
  const section=add(body,'section','');add(section,'h2',block.title);
  for(const p of block.paragraphs)add(section,'p',p);
  if(block.bullets.length){
   const ul=add(section,'ul','');
   for(const bullet of block.bullets)add(ul,'li',bullet);
  }
 }
}
function showLookup(){
 servicePage('lookup','Suivre ma commande');
 $('lookupResult').textContent='';
 const list=$('recentOrders');list.replaceChildren();
 for(const [key,o] of [...sessionOrders].reverse()){
  const a=document.createElement('a');a.href='#suivi/'+key;
  a.textContent='Commande '+o.ref+' · '+format(orderAmounts(o.method,o).total)+' →';list.append(a);
 }
}
$('lookupForm').onsubmit=e=>{
 e.preventDefault();
 const found=[...sessionOrders].find(([,o])=>o.ref===normalizeText($('lookupRef').value).toUpperCase()&&o.contactEmail.toLowerCase()===$('lookupEmail').value.trim().toLowerCase());
 if(found){location.hash='suivi/'+found[0];return}
 $('lookupResult').textContent='L’envoi du lien est indisponible dans cette version locale. Aucun e-mail n’a été envoyé.';
};
$('detailVisual').onclick=()=>{
 const box=$('photoZoom'),picture=box.querySelector('div');
 picture.innerHTML=photo(currentProduct,true);refreshPhotos(picture,true);box.showModal();
};
$('photoZoom').querySelector('button').onclick=()=>$('photoZoom').close();
$('photoZoom').onclick=e=>{if(e.target===$('photoZoom'))$('photoZoom').close()};
