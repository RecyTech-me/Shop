let order,action='';
function demoOrder(state){
 const pickup=state==='pickup';
 const refunded=state==='refunded';
 return {ref:'RT-1000',demo:true,cancelled:refunded,dates:['2026-12-15','2026-12-16','2026-12-17','2026-12-18'],stage:Math.max(0,['paid','preparing','sent','delivered'].indexOf(state)),
  payment:refunded?'refunded':state==='failed'?'failed':pickup?'due':'paid',method:pickup?'cash':'card',pickup,
  firstName:'Alex',lastName:'Martin',contactEmail:'alex@example.org',street:'Rue Exemple 12',postal:'2000',town:'Neuchâtel',
  lines:[makeLine(products[2],getVariants(products[2])[1],false,1),makeLine(products[3],getVariants(products[3])[0],true,1)],
  fee:pickup?0:21,requests:[]};
}
function showOrder(){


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
  pickup?'Retrait sur rendez-vous':stage===0?'Vous pouvez modifier vos coordonnées et votre adresse avant la préparation.':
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
 manualOrderLines(order);
 refreshPhotos($('orderLines'),true);
 const {subtotal,saving,total}=orderAmounts(method);
 showPromo('track',order.promo);
 $('manualTracking').hidden=!order.manualCents;
 $('manualValue').textContent=order.manualCents?'−'+format(order.manualCents/100):'';
 $('trackSubtotal').textContent=format(subtotal);
 $('trackDiscount').hidden=!saving;
 $('trackDiscount').firstElementChild.textContent='Remise de '+(order.rate??10).toLocaleString('fr-CH')+' %';
 $('trackSaving').textContent='−'+format(saving);
 $('trackMode').textContent=pickup?'Retrait':'Livraison';
 $('trackFee').textContent=pickup?'Gratuit':format(order.fee);
 $('trackTotal').textContent=format(total);
 if(order.requests.length)$('trackMessage').textContent=order.requests.map(r=>r.kind+' · '+order.lines[r.index].name+' · Demande enregistrée').join('\n');
}
