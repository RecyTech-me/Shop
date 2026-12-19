const initialAdminPage='commandes';
const inventory=products.filter(p=>p[6]!=='noel').flatMap(p=>getVariants(p).map(v=>({
 key:p[6]+'-'+v.id,p,v,bulk:p[2]===4,units:[],name:p[0]+(v.id==='base'?'':' · '+v.name)
})));
let unitSeq=1000,currentStock,stockFilter='all',stockY=0;
function addUnit(group,serial='',ref=null){
 const id='REC-'+(++unitSeq);
 const unit={id,serial,ref,hold:false};
 group.units.push(unit);
 return unit;
}
function demoUnit(group,ref){
 const serial=group.bulk||unitSeq%4===0?'':'DEMO'+(unitSeq+1);
 return addUnit(group,serial,ref);
}
function allocate(o){
 if(o.cancelled||o.assigned)return;
 const needed=[];
 for(const line of o.lines){
  const parts=line.product==='noel'?bundleParts:[[line.product,line.variant]];
  for(let i=0;i<line.quantity;i++)for(const [product,variant] of parts){
   const group=inventory.find(g=>g.key===product+'-'+variant);
   const unit=group?.units.find(u=>!u.ref&&!u.hold&&!needed.some(n=>n.unit===u));
   if(!unit)return false;
   needed.push({group,unit});
  }
 }
 for(const {unit} of needed)unit.ref=o;
 o.assigned=needed;
 return true;
}
// The catalogue fixtures describe free inventory. Seed outstanding and historical units separately.
for(const g of inventory)for(let i=0;i<g.v.stock;i++)demoUnit(g);
for(const o of records){
 if(o.cancelled)continue;
 for(const line of o.lines){
  const parts=line.product==='noel'?bundleParts:[[line.product,line.variant]];
  for(let i=0;i<line.quantity;i++)for(const [p,v] of parts)demoUnit(inventory.find(g=>g.key===p+'-'+v));
 }
 if(!allocate(o))throw Error(o.ref);
}
demoUnit(inventory.find(g=>g.key==='optiplex7060-8')).hold=true;
function unitState(u){
 if(u.ref&&!u.ref.cancelled)return u.ref.stage===3||(!u.ref.pickup&&u.ref.stage===2)?'gone':'reserved';
 return u.hold?'hold':'free';
}
const stockLabels={free:'Disponibles',reserved:'Réservés',hold:'À vérifier'};
const statusText={free:'Disponible',reserved:'Réservé',hold:'À vérifier',gone:'Sorti'};
const countsFor=g=>g.units.reduce((n,u)=>{n[unitState(u)]++;return n},{free:0,reserved:0,hold:0,gone:0});
const filters={all:'Tout',...stockLabels,empty:'En rupture'};
function makeText(tag,text,cls){
 const el=document.createElement(tag);el.textContent=text;if(cls)el.className=cls;return el;
}
function unitMatches(u,term){
 return [u.serial,u.id,u.ref?.ref].some(value=>value&&normalizeSearch(value).includes(term));
}
function drawStock(){
 const term=normalizeSearch($('stockQuery').value);
 const data=inventory.filter(g=>normalizeSearch(g.name+' '+g.p[1]).includes(term)||g.units.some(u=>unitMatches(u,term))).map(g=>({g,n:countsFor(g)}));
 const subset=k=>data.filter(({n})=>k==='all'||(k==='empty'?n.free===0:n[k]>0));
 for(const button of $('stockFilters').children){
  const k=button.dataset.stock;
  button.setAttribute('aria-pressed',String(k===stockFilter));
  button.lastChild.textContent=subset(k).length;
 }
 const list=$('stockList');list.replaceChildren();
 for(const {g,n} of subset(stockFilter)){
  const link=document.createElement('a');link.href='#stock/'+g.key;link.className='stock-row';
  const product=document.createElement('div');product.className='stock-product';
  product.innerHTML='<div class="basket-image" aria-hidden="true">'+photo(g.p)+'</div>';
  const caption=makeText('span','');
  caption.append(makeText('b',g.p[0]),makeText('small',g.v.id==='base'?g.p[1]:g.v.name));
  product.append(caption);link.append(product);
  for(const [k,label] of Object.entries(stockLabels)){
   const amount=makeText('span',n[k],'stock-number '+k+(n[k]?'':' stock-zero'));
   amount.setAttribute('aria-label',label+' '+n[k]);
   amount.append(makeText('small',label));link.append(amount);
  }
  link.insertAdjacentHTML('beforeend','<svg aria-hidden="true"><use href="#arrow"/></svg>');
  list.append(link);
 }
 $('emptyStock').hidden=!!list.children.length;
 refreshPhotos(list,true);
}
for(const [k,label] of Object.entries(filters)){
 const button=makeText('button',label);
 button.dataset.stock=k;button.append(makeText('span',''));
 button.onclick=()=>{stockFilter=k;drawStock()};
 $('stockFilters').append(button);
}
$('stockQuery').oninput=drawStock;
$('resetStock').onclick=()=>{stockFilter='all';$('stockQuery').value='';drawStock()};
$('stockList').onclick=()=>{stockY=window.scrollY};
function drawAssigned(o){
 const box=$('assigned');box.replaceChildren();
 box.hidden=!o.assigned?.length||!!o.cancelled;
 if(box.hidden)return;
 box.append(makeText('b',o.stage>=2&&!o.pickup||o.stage===3?'Articles sortis':'Articles attribués'));
 for(const {group,unit} of o.assigned){
  const a=makeText('a','');
  a.href='#stock/'+group.key+'/'+unit.id;
  a.append(makeText('span',group.name),makeText('b',group.bulk?'1 ×':unit.serial||unit.id));
  box.append(a);
 }
}
function openStock(path){
 const [key,unitId]=path.split('/');
 currentStock=inventory.find(g=>g.key===key);
 $('stockDetail').hidden=!currentStock;
 $('inventory').hidden=!!currentStock;
 $('unitForm').hidden=true;
 if(currentStock)drawUnits('',unitId);else drawStock();
 transitionTo($('stockPage'));
 $(currentStock?'stockName':'stockTitle').focus({preventScroll:true});
 window.scrollTo(0,currentStock?0:stockY);
}
function drawUnits(message='',highlight){
 const g=currentStock,n=countsFor(g),list=$('units');
 $('stockName').textContent=g.name;
 $('stockSummary').textContent=Object.entries(stockLabels).map(([k,label])=>label+' '+n[k]).join(' · ');
 $('stockNotice').textContent=message;
 $('newUnit').textContent=g.bulk?'Ajouter une quantité':'Ajouter un exemplaire';
 list.replaceChildren();
 const query=normalizeSearch($('stockQuery').value);
 const match=u=>highlight?u.id===highlight:query&&unitMatches(u,query);
 const rank=u=>match(u)?-1:({reserved:1,hold:0,free:2,gone:3})[unitState(u)];
 if(g.bulk){
  const row=makeText('div','','unit');
  row.append(makeText('b','Stock disponible'),makeText('strong',n.free,'free'));
  const adjust=makeText('button','Ajuster la quantité');
  adjust.onclick=()=>openUnitForm(true);row.append(adjust);list.append(row);
 }
 for(const u of [...g.units].sort((a,b)=>rank(a)-rank(b))){
  const state=unitState(u);
  if(g.bulk&&state==='free')continue;
  const row=makeText('div','','unit');
  const name=makeText('b',g.bulk?g.name:u.serial||u.id);
  if(!g.bulk)name.append(makeText('small',u.serial?'N° de série · '+u.id:'Identifiant interne'));
  row.append(name,makeText('span',statusText[state],state));
  if(state==='reserved'||state==='gone'){
   const a=makeText('a',u.ref.ref+' →');a.href='#dossier/'+u.ref.ref;row.append(a);
  }else{
   const button=makeText('button',u.hold?'Remettre en stock':'Mettre de côté');
   button.onclick=()=>{
    if(u.ref&&!u.ref.cancelled)return;
    u.hold=!u.hold;
    drawUnits((u.serial||u.id)+' · '+statusText[unitState(u)],u.id);
    list.querySelector('button')?.focus();
   };
   row.append(button);
  }
  if(match(u))row.style.background='var(--tint)';
  list.append(row);
 }
}
let adjustQuantity=false;
function openUnitForm(adjust=false){
 const g=currentStock;
 adjustQuantity=adjust;
 $('unitForm').reset();
 $('unitForm').hidden=false;
 $('stockNotice').textContent=$('unitError').textContent='';
 $('unitTitle').textContent=adjust?'Ajuster le stock disponible':$('newUnit').textContent;
 $('quantityLabel').firstChild.nodeValue=adjust?'Nouvelle quantité disponible':'Quantité à ajouter';
 $('stockQty').min=adjust?0:1;
 $('stockQty').value=adjust?countsFor(g).free:1;
 $('stockQty').disabled=$('quantityLabel').hidden=!g.bulk;
 $('serialLabel').hidden=$('missingLabel').hidden=$('serialInput').disabled=g.bulk;
 $(g.bulk?'stockQty':'serialInput').focus();
}
$('newUnit').onclick=()=>openUnitForm();
$('missingSerial').onchange=()=>{
 $('serialInput').disabled=$('missingSerial').checked;
 $('unitError').textContent='';
};
$('closeUnit').onclick=()=>{$('unitForm').hidden=true;$('newUnit').focus()};
$('unitForm').onsubmit=e=>{
 e.preventDefault();
 if(!currentStock||$('unitForm').hidden)return;
 const g=currentStock;
 let added;
 if(g.bulk){
  const delta=Number($('stockQty').value)-(adjustQuantity?countsFor(g).free:0);
  for(let i=0;i<delta;i++)addUnit(g);
  for(let i=0;i< -delta;i++)g.units.splice(g.units.findIndex(u=>unitState(u)==='free'),1);
 }else{
  const serial=$('missingSerial').checked?'':$('serialInput').value.trim().toUpperCase();
  if(!serial&&!$('missingSerial').checked){$('unitError').textContent='Indiquez le numéro ou cochez la case si aucun numéro n’est disponible.';return}
  if(serial&&(/^REC-\d+$/.test(serial)||inventory.some(group=>group.units.some(u=>u.serial===serial)))){
   $('unitError').textContent='Numéro déjà utilisé ou réservé aux identifiants internes.';return;
  }
  added=addUnit(g,serial);
 }
 $('unitForm').hidden=true;
 drawUnits(added?'Exemplaire ajouté · '+(added.serial||added.id):'Quantité mise à jour.',added?.id);
 $('newUnit').focus();
};
