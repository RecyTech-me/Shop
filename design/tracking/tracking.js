const contactKeys=['firstName','lastName','contactEmail'];
const addressKeys=['street','postal','town','billStreet','billPostal','billTown'];
let order, sequence=1000, action='', opener;
function demoOrder(state){
 const pickup=state==='pickup';
 const refunded=state==='refunded';
 return {ref:'RT-1000',demo:true,cancelled:refunded,dates:['2026-12-15','2026-12-16','2026-12-17','2026-12-18'],stage:Math.max(0,['paid','preparing','sent','delivered'].indexOf(state)),
  payment:refunded?'refunded':state==='failed'?'failed':pickup?'due':'paid',method:pickup?'cash':'card',pickup,
  firstName:'Alex',lastName:'Martin',contactEmail:'alex@example.org',street:'Rue Exemple 12',postal:'2000',town:'Neuchâtel',
  lines:[makeLine(products[2],getVariants(products[2])[1],false,1),makeLine(products[3],getVariants(products[3])[0],true,1)],
  fee:pickup?0:21,requests:[]};
}
order=demoOrder('paid');
function captureOrder(){
 const pickup=$('pickup').checked;
 const method=Object.keys(checkoutMethods).find(key=>$(key+'Pay').checked);
 order={promo:basketCode.current,ref:'RT-'+(++sequence),stage:0,dates:[new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Zurich'}).format(new Date())],pickup,method,payment:['cash','transfer'].includes(method)?'due':'paid',
  lines:cartItems.map(x=>({...x})),fee:pickup?0:quoteDelivery(cartItems).fee,requests:[]};
 for(const key of contactKeys.concat(addressKeys))if(!$(key).matches(':disabled'))order[key]=$(key).value.trim();
}
function orderAmounts(method,record=order){
 return discountTotals(record.lines,method,record.promo,record.fee,record.rate);
}
function showOrder(){
 currentProduct=null;editing=-1;
 for(const id of ['checkout','cartPage','listing','productPage'])$(id).hidden=true;
 $('tracking').hidden=false;
 renderOrder();
 transitionTo($('tracking'));
 $('trackTitle').focus({preventScroll:true});
 window.scrollTo(0,0);
}
function canEdit(){return !order.cancelled&&order.stage===0}
function canPay(){return canEdit()&&order.payment==='failed'}
function renderOrder(message=''){
 action='';
 $('trackForm').hidden=true;
 $('actionFields').replaceChildren();
 $('orderDetails').hidden=false;
 $('cancelOrder').parentElement.hidden=false;
 $('trackMessage').textContent=message;
 $('demoTools').hidden=!order.demo;
 const {stage,payment,pickup,method,cancelled}=order;
 const steps=['Confirmation','Préparation',pickup?'Prête au retrait':'Expédition',pickup?'Retrait':'Livraison'];
 const labels=['Commande confirmée','En préparation',pickup?'Prête au retrait':'Commande expédiée',pickup?'Commande retirée':'Commande livrée'];
 const waiting=payment==='due'&&method==='transfer';
 $('orderRef').textContent='n° '+order.ref;
 $('orderState').textContent=cancelled?'Commande annulée':canPay()?'Paiement échoué':waiting?'En attente du virement':labels[stage];
 $('orderSteps').hidden=cancelled||canPay()||waiting;
 const dateLabel=new Intl.DateTimeFormat('fr-CH',{day:'numeric',month:'short',timeZone:'UTC'});
 $('orderSteps').innerHTML=steps.map((name,i)=>{
  const date=i<=stage&&order.dates[i];
  const stamp=date?'<time datetime="'+date+'">'+dateLabel.format(new Date(date))+'</time>':'';
  return '<li class="'+(i<=stage?'passed':'')+'" '+(i===stage?'aria-current="step"':'')+'><span>'+name+stamp+'</span></li>';
 }).join('');
 $('orderNote').textContent=cancelled?(payment==='refunded'?'RecyTech a confirmé le remboursement.':payment==='paid'?'Votre remboursement reste à traiter par RecyTech.':'Aucun remboursement nécessaire.'):
  canPay()?'Vous pouvez reprendre le paiement sans créer une nouvelle commande.':
  waiting?'La préparation débutera après réception de votre virement.':
  stage===3?'Pour une demande de retour ou de garantie, sélectionnez l’article concerné.':
  pickup?$('collectNote').textContent:stage===0?'Vous pouvez modifier vos coordonnées et votre adresse avant la préparation.':
  stage===1?'Nous préparons vos articles pour l’envoi.':'Votre commande est en route.';
 $('resolvePayment').hidden=!canPay();
 $('editContact').hidden=$('cancelOrder').hidden=!canEdit();
 $('editDelivery').hidden=pickup||!canEdit();
 $('askReturn').hidden=$('askWarranty').hidden=stage!==3||!!cancelled;
 $('orderContact').textContent=order.firstName+' '+order.lastName+'\n'+order.contactEmail;
 $('orderDelivery').textContent=pickup?'Retrait':'Adresse de livraison';
 $('orderAddress').textContent=pickup?'Sur rendez-vous':order.street+'\n'+order.postal+' '+order.town;
 $('orderBilling').hidden=!order.billStreet;
 $('orderBilling').textContent=order.billStreet?'Facturation\n'+order.billStreet+'\n'+order.billPostal+' '+order.billTown:'';
 $('paymentBadge').textContent=cancelled?(payment==='refunded'?'Remboursé':payment==='paid'?'À rembourser':'Annulé'):({failed:'Échoué',paid:'Payé',due:pickup&&method==='cash'?'Au retrait':'En attente'})[payment];
 $('paymentBadge').dataset.state=cancelled&&payment!=='refunded'?(payment==='paid'?'due':'cancelled'):payment;
 $('orderMethod').textContent=checkoutMethods[method];
 $('transferInfo').hidden=!waiting||!!cancelled||$('tracking').classList.contains('admin-view');
 if(!$('transferInfo').hidden){
  $('transferAmount').textContent='À verser à RecyTech · '+format(orderAmounts(method).total);
  $('transferRef').textContent='Indiquez '+order.ref+' comme référence du virement.';
  $('bankRequest').href='mailto:contact@recytech.me?subject='+encodeURIComponent('Coordonnées bancaires pour la commande '+order.ref);
 }
 $('orderLines').innerHTML=order.lines.map(checkoutLine).join('');
 refreshPhotos($('orderLines'),true);
 const {subtotal,saving,total}=orderAmounts(method);
 showPromo('track',order.promo);
 $('trackSubtotal').textContent=format(subtotal);
 $('trackDiscount').hidden=!saving;
 $('trackDiscount').firstElementChild.textContent='Remise de '+(order.rate??10).toLocaleString('fr-CH')+' %';
 $('trackSaving').textContent='−'+format(saving);
 $('trackMode').textContent=pickup?'Retrait':'Livraison';
 $('trackFee').textContent=pickup?'Gratuit':format(order.fee);
 $('trackTotal').textContent=format(total);
 if(order.requests.length)$('trackMessage').textContent=order.requests.map(r=>r.kind+' · '+order.lines[r.index].name+' · Demande enregistrée').join('\n');
}
function editFields(keys){
 const fields=document.createElement('div');
 fields.className='co-fields';
 for(const key of keys){
  const label=$(key).closest('label').cloneNode(true),input=label.querySelector('input');
  input.id='track-'+key;input.value=order[key]||'';
  fields.append(label);
 }
 $('actionFields').append(fields);
}
function paymentPreview(){
 const method=$('actionFields').querySelector(':checked').value;
 $('actionNote').textContent='Total à régler · '+format(orderAmounts(method).total);
 $('saveAction').textContent=method==='transfer'||method==='cash'?'Confirmer le choix':'Simuler le paiement';
}
function beginAction(id){
 if(id==='resolvePayment'&&!canPay())return;
 if(['editContact','editDelivery','cancelOrder'].includes(id)&&!canEdit())return;
 if(id==='editDelivery'&&order.pickup)return;
 if(['askReturn','askWarranty'].includes(id)&&order.stage!==3)return;
 action=id;opener=$(id);
 $('trackMessage').textContent='';
 $('trackForm').hidden=false;
 $('orderDetails').hidden=true;
 $('cancelOrder').parentElement.hidden=true;
 $('resolvePayment').hidden=true;
 $('actionTitle').textContent=({editContact:'Mes coordonnées',editDelivery:'Adresse de livraison',cancelOrder:'Annuler la commande ?',resolvePayment:'Mode de paiement',askReturn:'Demander un retour',askWarranty:'Demande de garantie'})[id];
 const fields=$('actionFields');
 fields.replaceChildren();
 $('actionNote').textContent='';
 $('saveAction').classList.toggle('danger',id==='cancelOrder');
 $('saveAction').textContent='Enregistrer';
 if(id==='editContact')editFields(contactKeys);
 if(id==='editDelivery')editFields(addressKeys.slice(0,3));
 if(id==='cancelOrder'){
  $('actionNote').textContent=order.payment==='paid'?'RecyTech devra traiter le remboursement de '+format(orderAmounts(order.method).total)+' après l’annulation.':'Cette action est définitive.';
  $('saveAction').textContent='Confirmer l’annulation';
 }
 if(id==='resolvePayment'){
  const methods=$('paymentMethods').cloneNode(true);
  methods.removeAttribute('id');
  for(const radio of methods.querySelectorAll('input')){
   radio.removeAttribute('id');radio.name='retry';
   if(radio.value==='cash'){
    radio.parentElement.removeAttribute('id');
    radio.disabled=radio.parentElement.hidden=!order.pickup;
   }
   radio.checked=radio.value===order.method;
  }
  fields.append(methods);
  methods.addEventListener('change',paymentPreview);
  paymentPreview();
 }
 if(id==='askReturn'||id==='askWarranty'){
  fields.innerHTML='<label>Article<select id="supportItem"></select></label><label>Motif<textarea id="supportReason" rows="3" required maxlength="1000"></textarea></label>';
  order.lines.forEach((x,i)=>$('supportItem').add(new Option(x.name+' · '+x.configuration+(x.accessory?' · Câble vidéo':''),i)));
  $('saveAction').textContent='Simuler la demande';
 }
 $('actionTitle').focus();
 $('trackForm').scrollIntoView?.({block:'nearest'});
}
for(const id of ['editContact','editDelivery','cancelOrder','resolvePayment','askReturn','askWarranty'])$(id).addEventListener('click',()=>beginAction(id));
function closeAction(){renderOrder();opener.focus()}
$('closeAction').addEventListener('click',closeAction);
$('trackForm').addEventListener('keydown',e=>{if(e.key==='Escape')closeAction()});
$('trackForm').addEventListener('submit',e=>{
 e.preventDefault();
 if(!action)return;
 if(action==='resolvePayment'&&canPay()){
  order.method=$('actionFields').querySelector(':checked').value;
  order.payment=['transfer','cash'].includes(order.method)?'due':'paid';
 }else if(action==='cancelOrder'&&canEdit())order.cancelled=true;
 else if(['editDelivery','editContact'].includes(action)&&canEdit()){
  for(const input of $('actionFields').querySelectorAll('input'))order[input.id.slice(6)]=input.value.trim();
 }else if(order.stage===3&&['askReturn','askWarranty'].includes(action)){
  const reason=$('supportReason').value.trim(),index=Number($('supportItem').value);
  if(!reason){$('actionNote').textContent='Précisez le motif de votre demande.';return}
  if(order.requests.some(r=>r.index===index&&r.type===action)){$('actionNote').textContent='Une demande existe déjà pour cet article.';return}
  order.requests.push({index,reason,type:action,kind:action==='askReturn'?'Retour':'Garantie'});
 }else return;
 renderOrder(action.startsWith('edit')?'Modifications enregistrées.':'');
 $('trackTitle').focus();
 window.scrollTo(0,0);
});
$('scenario').addEventListener('change',()=>{
 if(!order.demo)return;
 order=demoOrder($('scenario').value);
 renderOrder();
 window.scrollTo(0,0);
});
