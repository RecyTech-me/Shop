const checkoutMethods={
 card:['Carte bancaire','Les articles sont réservés pendant 1 heure pour le paiement par carte.'],
 bitcoin:['Bitcoin','Les articles sont réservés pendant 1 heure pour le paiement en bitcoin.'],
 transfer:['Virement bancaire','Les articles sont réservés pendant 7 jours pour le virement.'],
 cash:['Espèces au retrait','Paiement sur place à Boudry.']
};
let simulated=false;
function checkoutFields(){
 const pickup=$('pickup').checked;
 $('deliveryTitle').textContent=pickup?'Retrait à Boudry':'Adresse de livraison';
 $('collectNote').hidden=!pickup;
 $('deliveryAddress').hidden=$('deliveryAddress').disabled=pickup;
 $('differentLabel').hidden=$('differentBilling').disabled=pickup;
 $('billingAddress').hidden=$('billingAddress').disabled=pickup||!$('differentBilling').checked;
 if(!pickup&&$('cashPay').checked)$('cardPay').checked=true;
 $('cashOption').hidden=$('cashPay').disabled=!pickup;
}
function checkoutPrice(){
 const pickup=$('pickup').checked;
 const method=Object.keys(checkoutMethods).find(k=>$(k+'Pay').checked&&!$(k+'Pay').disabled)||'card';
 const subtotal=Math.round(cartSubtotal()*100);
 const saving=['bitcoin','cash'].includes(method)?Math.round(subtotal/10):0;
 const fee=pickup?0:quoteDelivery(cartItems).fee;
 $('coMode').textContent=pickup?'Retrait à Boudry':'Livraison';
 $('coFee').textContent=pickup?'Gratuit':format(fee);
 $('coSubtotal').textContent=format(subtotal/100);
 $('coSavingRow').hidden=!saving;
 $('coSaving').textContent='−'+format(saving/100);
 $('coTotal').textContent=format((subtotal-saving)/100+fee);
 $('verifyPayment').textContent=checkoutMethods[method][0];
 $('paymentInfo').textContent=checkoutMethods[method][1];
}
function checkoutLine(x){
 const p=itemProduct(x);
 const options=[getVariants(p).length>1?x.configuration:'',x.accessory?'Câble vidéo':''].filter(Boolean);
 return '<div class="co-item"><div class="basket-image" aria-hidden="true">'+photo(p)+'</div><div><b>'+x.quantity+' × '+x.name+'</b><small>'+options.join(' · ')+'</small></div><strong>'+format(lineTotal(x))+'</strong></div>';
}
function reviewContact(){
 const val=id=>$(id).value.trim();
 $('verifyContact').textContent=val('firstName')+' '+val('lastName')+'\n'+val('contactEmail');
 $('verifyMode').textContent=$('pickup').checked?'Retrait à Boudry':'Livraison';
 $('verifyAddress').textContent=$('pickup').checked?$('collectNote').textContent:
  val('street')+'\n'+val('postal')+' '+val('town');
 $('verifyBilling').hidden=$('billingAddress').disabled;
 $('verifyBilling').textContent=$('billingAddress').disabled?'':'Facturation\n'+val('billStreet')+'\n'+val('billPostal')+' '+val('billTown');
}
function openCheckout(step){
 const done=step==='simulation'&&simulated&&!cartItems.length;
 if(!done){
  if(!cartItems.length||(!$('pickup').checked&&!quoteDelivery(cartItems)))return false;
  checkoutFields();
 }
 const review=step==='verification'&&$('checkoutForm').checkValidity();
 currentProduct=null;editing=-1;
 $('listing').hidden=$('productPage').hidden=$('cartPage').hidden=true;
 $('checkout').hidden=false;
 $('checkoutDone').hidden=!done;
 $('checkoutLayout').hidden=$('checkoutBack').hidden=done;
 $('checkoutBack').href=review?'#commande':'#panier';
 $('checkoutBackLabel').textContent=review?'Retour aux coordonnées':'Retour au panier';
 $('checkoutTitle').textContent=done?'Commande simulée':review?'Vérifier ma commande':'Finaliser ma commande';
 $('checkoutForm').hidden=$('reviewButton').hidden=review;
 $('reviewPanel').hidden=$('simulateButton').hidden=!review;
 if(!done){
  simulated=false;
  $('checkoutLines').innerHTML=cartItems.map(checkoutLine).join('');
  refreshPhotos($('checkoutLines'),true);
  checkoutPrice();
  if(review)reviewContact();
 }
 transitionTo($('checkout'));
 $('checkoutTitle').focus({preventScroll:true});
 window.scrollTo(0,0);
 return true;
}
$('orderButton').addEventListener('click',()=>{location.hash='commande'});
$('differentBilling').addEventListener('change',checkoutFields);
$('paymentMethods').addEventListener('change',checkoutPrice);
$('checkoutForm').addEventListener('submit',e=>{
 e.preventDefault();
 if(location.hash==='#verification')route();
 else location.hash='verification';
});
$('simulateButton').addEventListener('click',()=>{
 if(!cartItems.length||$('reviewPanel').hidden||!$('checkoutForm').checkValidity())return;
 $('doneSummary').textContent=[$('coMode'),$('verifyPayment'),$('coTotal')].map(el=>el.textContent).join(' · ');
 simulated=true;
 cartItems.length=0;
 $('checkoutForm').reset();
 checkoutFields();
 reviewContact();
 updateCart();
 location.hash='simulation';
});
