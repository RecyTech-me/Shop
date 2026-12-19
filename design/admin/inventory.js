const movementLog=[];
const swissDate=new Intl.DateTimeFormat('fr-CH',{dateStyle:'short',timeStyle:'medium',timeZone:'Europe/Zurich'});
function noteMovement(g,u,event,reason,actor='Admin démo'){
 movementLog.unshift({when:swissDate.format(new Date()),actor,event,reason,name:g.name,id:u.id,serial:u.serial,ref:u.ref?.ref||''});
}
for(const g of inventory)for(const u of g.units){
 if(u.hold)u.reason='Contrôle technique';
 noteMovement(g,u,'État initial',u.reason||statusText[unitState(u)],'Simulation');
}
for(const [i,name] of productTypes.entries())$('warehouseCategory').add(new Option(name,i+1));
$('warehouseCategory').onchange=drawStock;
function drawWarehouseStats(data){
 const box=$('warehouseStats');box.replaceChildren();
 const physical=data.reduce((s,{n})=>s+n.free+n.hold+n.reserved,0);
 const available=data.reduce((s,{n})=>s+n.free,0);
 const cents=data.flatMap(d=>d.groups).reduce((s,g)=>s+countsFor(g).free*Math.round(g.v.price*100),0);
 for(const [label,value] of [['En stock',physical],['Disponibles',available],['Valeur disponible',format(cents/100)]]){
  const item=makeText('span',label+' ');item.append(makeText('b',value));box.append(item);
 }
}
function csvFile(name,rows){
 const escape=v=>{
  let value=String(v??'');
  if(/^\s*[=+@-]/.test(value))value="'"+value;
  return '"'+value.replaceAll('"','""')+'"';
 };
 const url=URL.createObjectURL(new Blob(['\uFEFF',rows.map(row=>row.map(escape).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
 const a=document.createElement('a');a.href=url;a.download=name+'-'+todayCH()+'.csv';a.click();
 setTimeout(()=>URL.revokeObjectURL(url),10000);
}
$('exportStock').onclick=()=>csvFile('stock',[['Produit','Configuration','ID','Service Tag','État','Présent','Prix CHF','Commande','Motif'],...inventory.flatMap(g=>g.units.map(u=>[g.p[0],g.v.name,u.id,u.serial,statusText[unitState(u)],unitState(u)==='gone'?'Non':'Oui',g.v.price.toFixed(2),u.ref?.ref,u.reason||u.exit]))]);
const selectedUnits=new Set();
let visibleUnits=[],moving=[];
function resetSelection(){selectedUnits.clear();visibleUnits=[]}
function updateSelection(){
 $('selectionBar').hidden=!visibleUnits.length;
 $('bulkChange').hidden=!selectedUnits.size;
 $('selectVisible').checked=selectedUnits.size===visibleUnits.length;
 $('selectVisible').indeterminate=selectedUnits.size>0&&selectedUnits.size<visibleUnits.length;
 $('selectionCount').textContent=selectedUnits.size?selectedUnits.size+' sélectionné'+(selectedUnits.size>1?'s':''):'Tout sélectionner';
}
$('selectVisible').onchange=e=>{
 for(const {u,input} of visibleUnits){
  input.checked=e.target.checked;
  if(input.checked)selectedUnits.add(u);else selectedUnits.delete(u);
 }
 updateSelection();
};
$('bulkChange').onclick=()=>openMovement([...selectedUnits]);
function decorateUnit(row,name,g,u,state){
 if(u.reason||u.exit)name.append(makeText('small',u.reason||u.exit));
 if(u.exit){row.append(makeText('small','Sortie manuelle'));return}
 if(u.ref){
  const a=makeText('a',u.ref.ref+' →');a.href='#dossier/'+u.ref.ref;row.append(a);
  if(state==='reserved'&&u.ref.expires&&u.ref.payment!=='paid'){
   const timer=makeText('small','');timer.dataset.deadline=u.ref.expires;name.append(timer);showDeadline(timer);
  }
  return;
 }
 if(g.bulk)return;
 const input=document.createElement('input');input.type='checkbox';input.setAttribute('aria-label','Sélectionner '+(u.serial||u.id));
 input.onchange=()=>{if(input.checked)selectedUnits.add(u);else selectedUnits.delete(u);updateSelection()};
 const label=document.createElement('label');label.className='co-check';
 label.append(input);visibleUnits.push({u,input});name.prepend(label);name.classList.add('unit-pick');
 row.append(actionButton('Gérer',()=>openMovement([u])));
}
function openMovement(units){
 if(!units.length)return;
 moving=units;
 $('movementForm').reset();$('moveError').textContent='';
 $('moveTitle').textContent=units.length===1?units[0].serial||units[0].id:units.length+' exemplaires';
 $('moveInfo').textContent=currentStock.name;
 const choices=$('moveType');choices.replaceChildren();
 const targets=variantsOf(currentStock.p).filter(g=>g!==currentStock);
 if(units.length===1)choices.add(new Option('Corriger le numéro de série','serial'));
 if(units.every(u=>!u.hold))choices.add(new Option('Rendre indisponible','hold'));
 if(units.every(u=>u.hold))choices.add(new Option('Remettre en stock','free'));
 if(targets.length)choices.add(new Option('Changer de configuration','transfer'));
 choices.add(new Option('Sortir du stock','exit'));
 $('moveSerial').value=units[0].serial;
 $('moveTarget').replaceChildren(new Option('Choisir une configuration',''));
 for(const g of targets)$('moveTarget').add(new Option(g.v.name,g.key));
 updateMoveForm();$('movementDialog').showModal();
}
function updateMoveForm(){
 const type=$('moveType').value;
 $('moveSerialLabel').hidden=$('moveSerial').disabled=type!=='serial';
 $('moveTargetLabel').hidden=$('moveTarget').disabled=type!=='transfer';
 $('moveTarget').required=type==='transfer';
 $('moveReasonLabel').hidden=$('moveReason').disabled=!['hold','exit'].includes(type);
 $('moveReason').required=!$('moveReason').disabled;
 $('moveReason').replaceChildren(new Option('Choisir un motif',''));
 for(const name of type==='exit'?['Vente physique','Don','Casse','Utilisation interne','Autre']:['Réparation','Incomplet','Contrôle technique','Retrait temporaire','Autre'])$('moveReason').add(new Option(name,name));
 $('saveMove').textContent=type==='exit'?'Confirmer la sortie':'Enregistrer';
 $('moveError').textContent='';
}
$('moveType').onchange=updateMoveForm;
$('abortMove').onclick=()=>$('movementDialog').close();
$('movementForm').onsubmit=e=>{
 e.preventDefault();
 const g=currentStock,kind=$('moveType').value;
 const fail=text=>{$('moveError').textContent=text};
 const notes=$('moveNotes').value.trim(),reason=$('moveReason').value;
 if(moving.some(u=>!g.units.includes(u)||u.ref||u.exit))return fail('La sélection a changé. Fermez cette fenêtre et réessayez.');
 if(['exit','hold'].includes(kind)&&(!reason||reason==='Autre'&&!notes))return fail('Précisez le motif.');
 const serial=$('moveSerial').value.trim().toUpperCase();
 if(kind==='serial'&&(!serial||/^REC-\d+$/.test(serial)||inventory.some(item=>item.units.some(u=>u!==moving[0]&&u.serial===serial))))return fail('Numéro vide, réservé ou déjà utilisé.');
 const target=variantsOf(g.p).find(t=>t.key===$('moveTarget').value);
 if(kind==='transfer'&&(!target||target===g))return fail('Choisissez une autre configuration.');
 for(const u of moving){
  const details=[reason,notes].filter(Boolean).join(' · ');
  if(kind==='serial'){
   const old=u.serial||u.id;u.serial=serial;noteMovement(g,u,'N° de série corrigé',old+' → '+serial+' '+notes);
  }else if(kind==='transfer'){
   g.units.splice(g.units.indexOf(u),1);target.units.push(u);noteMovement(target,u,'Transfert','Depuis '+g.name+' '+notes);
  }else if(kind==='exit'){
   u.exit=details;u.reason='';noteMovement(g,u,'Sortie',details);
  }else{
   u.hold=kind==='hold';u.reason=u.hold?details:'';
   noteMovement(g,u,u.hold?'Indisponible':'Remise en stock',details||'Contrôle terminé');
  }
 }
 $('movementDialog').close();resetUnitView();
 drawUnits('Modification enregistrée · '+moving.length+' exemplaire'+(moving.length>1?'s':''),new Set(moving.map(u=>u.id)));
};
function showDeadline(el){
 const mins=Math.max(0,Math.ceil((Number(el.dataset.deadline)-Date.now())/60000));
 el.textContent='Libération dans '+(mins>=1440?Math.floor(mins/1440)+' j ':'')+Math.floor(mins%1440/60)+' h '+mins%60+' min';
}
for(const o of records){
 if(o.payment==='failed')o.expires=Date.now()+3600000;
 if(o.payment==='due'&&o.method==='transfer')o.expires=Date.now()+7*86400000;
}
function expireReservations(){
 let changed=false;
 for(const o of records){
  if(!o.expires||o.expires>Date.now()||o.cancelled||o.stage!==0||o.payment==='paid')continue;
  o.cancelled=true;o.expired=true;changed=true;
  for(const {unit,group} of o.assigned||[]){
   if(unit.ref===o){noteMovement(group,unit,'Libération','Réservation expirée','Automatique');unit.ref=null}
  }
 }
 document.querySelectorAll('[data-deadline]').forEach(showDeadline);
 if(changed){
  if(!$('inventory').hidden)drawStock();
  if(!$('stockDetail').hidden&&$('unitForm').hidden)drawUnits();
  if(!$('orders').hidden)drawOrders();
  if(!$('tracking').hidden&&order.expired){pending=null;renderOrder();drawOperations()}
 }
}
setInterval(expireReservations,15000);
const seenCodes=new Set(),tallies=new Map();
let cameraStream=null,scanSession=0;
function auditData(){
 const expected=[],bulk=[],found=new Set(),missing=[],unexpected=[];
 for(const g of inventory){
  const present=g.units.filter(u=>unitState(u)!=='gone');
  if(g.bulk){bulk.push({g,expected:present.length,actual:tallies.get(g.key)});continue}
  for(const u of present){
   expected.push(u);
   const keys=[u.id,u.serial].filter(Boolean);
   if(keys.some(key=>seenCodes.has(key)))keys.forEach(key=>found.add(key));
   else missing.push([g.name,u.serial||u.id]);
  }
 }
 for(const code of seenCodes)if(!found.has(code))unexpected.push(code);
 return {expected,missing,unexpected,bulk};
}
function drawAudit(){
 const {expected,missing,unexpected,bulk}=auditData();
 $('auditSummary').textContent=(expected.length-missing.length)+' / '+expected.length+' appareils pointés · '+unexpected.length+' inattendus';
 const rows=$('auditRows');rows.replaceChildren();
 const group=(title,items,open)=>{
  const section=document.createElement('details');section.open=open;
  section.append(makeText('summary',title+' ('+items.length+')'));
  for(const [label,value] of items){
   const line=makeText('div','','audit-line');line.append(makeText('span',label),makeText('b',value));section.append(line);
  }
  rows.append(section);
 };
 if(unexpected.length)group('Inattendus',unexpected.map(code=>['Hors inventaire',code]),true);
 group('À retrouver',missing,false);
 rows.append(makeText('h3','Périphériques à compter'));
 for(const {g,expected,actual} of bulk){
  const label=makeText('label','','audit-line');
  const input=field('Comptés',actual??'','number');input.min=0;input.step=1;input.removeAttribute('max');input.required=false;
  input.setAttribute('aria-label',g.name+' comptés');
  const result=makeText('small','');
  input.oninput=()=>{
   if(input.value===''||!input.validity.valid)tallies.delete(g.key);else tallies.set(g.key,input.valueAsNumber);
   const delta=tallies.get(g.key)-expected;
   result.textContent=Number.isNaN(delta)?'À compter':delta===0?'Conforme':'Écart '+(delta>0?'+':'')+delta;
  };
  input.oninput();label.append(makeText('span',g.name+' · '+expected+' attendus'),input,result);rows.append(label);
 }
}
function registerScan(value){
 const code=value.toUpperCase().trim();
 if(!code)return;
 const unit=inventory.filter(g=>!g.bulk).flatMap(g=>g.units).find(u=>u.id===code||u.serial===code);
 const duplicate=seenCodes.has(code)||unit&&(seenCodes.has(unit.id)||seenCodes.has(unit.serial));
 seenCodes.add(code);
 if(unit&&unitState(unit)!=='gone')seenCodes.add(unit.id);
 $('scanStatus').textContent=code+' · '+(duplicate?'Déjà pointé':!unit||unitState(unit)==='gone'?'Inattendu':'Pointé');
 drawAudit();
}
$('scanForm').onsubmit=e=>{e.preventDefault();registerScan($('scanValue').value);$('scanValue').value='';$('scanValue').focus()};
$('resetAudit').onclick=()=>{
 if(!window.confirm('Effacer les pointages et recommencer cet inventaire ?'))return;
 seenCodes.clear();tallies.clear();$('scanStatus').textContent='';drawAudit();
};
$('auditExport').onclick=()=>{
 const {missing,unexpected,bulk}=auditData();
 csvFile('ecarts',[['Statut','Produit','Identifiant','Attendu','Compté'],...missing.map(([p,id])=>['À retrouver',p,id,1,0]),...unexpected.map(id=>['Inattendu','',id,0,1]),...bulk.filter(b=>b.expected!==b.actual).map(b=>[b.actual===undefined?'À compter':'Écart',b.g.name,'',b.expected,b.actual])]);
};
function stopScanner(){
 scanSession++;
 cameraStream?.getTracks().forEach(t=>t.stop());cameraStream=null;
 for(const video of [$('cameraView'),$('saleVideo')]){video.srcObject=null;video.hidden=true}
 $('saleCamera').querySelector('span').textContent='Scanner';
 $('saleCamera').setAttribute('aria-pressed','false');
 $('cameraButton').textContent='Caméra';
}
$('cameraButton').onclick=()=>startScanner(false);
async function startScanner(sale){
 const status=$(sale?'saleStatus':'scanStatus'),button=$(sale?'saleCamera':'cameraButton');
 if(cameraStream){stopScanner();return}
 if(!window.BarcodeDetector||!navigator.mediaDevices?.getUserMedia){
  status.textContent='Lecture par caméra indisponible sur ce navigateur. Utilisez le champ de saisie ou un lecteur USB.';return;
 }
 const token=++scanSession;
 try{
  const detector=new BarcodeDetector();
  const stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
  if(token!==scanSession){stream.getTracks().forEach(t=>t.stop());return}
  cameraStream=stream;
  const video=$(sale?'saleVideo':'cameraView');video.hidden=false;video.srcObject=stream;
  if(sale){button.querySelector('span').textContent='Arrêter';button.setAttribute('aria-pressed','true')}else button.textContent='Arrêter';
  await video.play();
  let last='';
  while(token===scanSession){
   const [result]=await detector.detect(video);
   if(token!==scanSession)break;
   if(result&&last!==result.rawValue){if(sale){saleScan(result.rawValue);return}registerScan(result.rawValue)}
   last=result?.rawValue||'';
   await new Promise(r=>setTimeout(r,350));
  }
 }catch{
  if(token===scanSession){stopScanner();status.textContent='Caméra inaccessible. Vous pouvez saisir les codes manuellement.'}
 }
};
function drawHistory(){
 const query=normalizeSearch($('historyQuery').value);
 const box=$('historyRows');box.replaceChildren();
 for(const item of movementLog.filter(m=>normalizeSearch(Object.values(m).join(' ')).includes(query))){
  const line=makeText('article','');
  line.append(makeText('b',item.event+' · '+item.name),makeText('p',[item.id,item.serial,item.ref,item.reason].filter(Boolean).join(' · ')),makeText('small',item.when+' · '+item.actor));
  box.append(line);
 }
 if(!box.children.length)box.append(makeText('p','Aucun mouvement trouvé.'));
}
$('historyQuery').oninput=drawHistory;
function openWarehouse(history){
 $('warehouseTitle').textContent=history?'Historique des mouvements':'Inventaire physique';
 $('auditArea').hidden=history;$('historyArea').hidden=!history;
 if(history){$('historyQuery').value='';drawHistory()}else drawAudit();
 $('stockDialog').showModal();
 $(history?'historyQuery':'scanValue').focus();
}
$('auditBtn').onclick=()=>openWarehouse(false);
$('historyBtn').onclick=()=>openWarehouse(true);
$('closeWarehouse').onclick=()=>$('stockDialog').close();
$('stockDialog').onclose=stopScanner;
window.addEventListener('pagehide',stopScanner);
document.addEventListener('visibilitychange',()=>{if(document.hidden)stopScanner()});
