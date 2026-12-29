'use strict';
const $=id=>document.getElementById(id);
const norm=n=>n.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toLocaleLowerCase('pt-BR');
const date=()=>new Date().toISOString();
const day=()=>new Date().toLocaleDateString('pt-BR');
const scope=new URL('./',location.href).pathname;
const DB_NAME='GloboDaSorte:'+scope;
let db=null, state={revision:0,history:[],active:null}, ready=false, busy=false, spinning=false;
let people=[], wins=[], balls=[], phase=0;
const status=message=>$('status').textContent=message;
function tick(){const d=new Date();$('headerClock').textContent=d.toLocaleDateString('pt-BR')+' - '+d.toLocaleTimeString('pt-BR');}
tick();setInterval(tick,1000);
function names(){return [...new Map($('names').value.split(/\n/).map(n=>n.trim()).filter(Boolean).map(n=>[norm(n),n])).values()];}
function pool(){const blocked=new Set(wins.map(w=>norm(w.name)));return people.filter(n=>!blocked.has(norm(n)));}
function validRecord(r){return r&&typeof r.id==='string'&&typeof r.store==='string'&&r.store.trim()&&typeof r.started==='string'&&Number.isFinite(Date.parse(r.started))&&Number.isFinite(Date.parse(r.ended))&&Array.isArray(r.people)&&r.people.every(n=>typeof n==='string'&&norm(n))&&Array.isArray(r.wins)&&r.wins.every(w=>w&&typeof w.name==='string'&&typeof w.gift==='string');}
function validActive(r){return validRecord(r)&&r.people.length>0&&new Set(r.people.map(norm)).size===r.people.length&&new Set(r.wins.map(w=>norm(w.name))).size===r.wins.length&&r.wins.every(w=>r.people.some(n=>norm(n)===norm(w.name)));}
function activeFrom(r){return {...r,active:true,step:r.step==='ready'?'ready':'result',day:r.day||new Date(r.started).toLocaleDateString('pt-BR')};}
function decode(records){if(!Array.isArray(records)||!records.every(validRecord))throw Error('Arquivo de backup incompatível.');const active=records.filter(r=>r.active===true);if(active.length>1||active.some(r=>!validActive(r)))throw Error('Sessão em andamento inválida no backup.');return {history:records.filter(r=>r.active!==true),active:active.length?activeFrom(active[0]):null};}
function openDB(){return new Promise((resolve,reject)=>{const req=indexedDB.open(DB_NAME,1);req.onupgradeneeded=()=>{req.result.createObjectStore('app');};req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Feche outras janelas do aplicativo.'));req.onsuccess=()=>resolve(req.result);});}
function load(){return new Promise((resolve,reject)=>{const tx=db.transaction('app','readonly'),req=tx.objectStore('app').get('state');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);});}
// All changes are atomic. A stale browser window cannot alter the current session.
function change(expected, transform){return new Promise((resolve,reject)=>{
 let next, error;const tx=db.transaction('app','readwrite'),store=tx.objectStore('app'),req=store.get('state');
 tx.oncomplete=()=>resolve(next);tx.onabort=()=>reject(error||tx.error||Error('A gravação foi cancelada.'));tx.onerror=()=>{};
 req.onsuccess=()=>{try{
  const old=req.result||{revision:0,history:[],active:null};
  if(expected!==null&&expected!==old.revision)throw Error('A sessão mudou em outra janela. Atualize a página para continuar.');
  next=transform(old);next.revision=old.revision+1;store.put(next,'state');
 }catch(e){error=e;tx.abort();}};
});}
function sync(){
 if(!state.active&&!busy)people=names();
 $('total').textContent=people.length;$('available').textContent=pool().length;$('count').textContent=wins.length;
 const active=state.active,waiting=active?.step==='result';
 $('store').disabled=!!active||busy||!ready;$('names').disabled=!!active||busy||!ready;$('gift').disabled=!!waiting||busy||!ready;
 $('draw').disabled=!ready||busy||!!waiting||!pool().length||!$('store').value.trim()||!$('gift').value.trim();
 $('next').disabled=busy||!pool().length||!ready;$('finish').disabled=busy||!ready;$('finish2').hidden=!active||waiting||busy;
 $('cancel').hidden=!active||busy;$('backup').disabled=!ready||busy;$('restore').disabled=!ready||busy||!!active;
 $('roster').replaceChildren();
 if(active)people.forEach(n=>{const row=document.createElement('div'),a=document.createElement('span'),b=document.createElement('span');row.className='line';a.textContent=n;let w=wins.find(w=>norm(w.name)===norm(n));b.textContent=w?'✓ JÁ PREMIADO — '+w.gift:'Disponível';if(w)b.className='won';row.append(a,b);$('roster').append(row);});
}
function hydrate(message){
 const active=state.active;people=active?[...active.people]:[];wins=active?[...active.wins]:[];
 $('store').value=active?.store||'';$('names').value=people.join('\n');$('gift').value='';
 $('winner').textContent='';$('prize').textContent='';$('result').hidden=true;
 if(active?.step==='result'&&wins.length){const w=wins.at(-1);$('gift').value=w.gift;$('winner').textContent=w.name;$('prize').textContent='Ganhou: '+w.gift;$('result').hidden=false;}
 status(message||(active?'Sessão de '+active.day+' recuperada. Premiados permanecem bloqueados.':'Aguardando participantes'));
 sync();setup();showRecords();
}
function random(n){const a=new Uint32Array(1),limit=Math.floor(4294967296/n)*n;do{crypto.getRandomValues(a)}while(a[0]>=limit);return a[0]%n;}
function id(){return typeof crypto.randomUUID==='function'?crypto.randomUUID():Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');}
async function draw(){
 sync();if($('draw').disabled)return;
 const expected=state.revision,store=$('store').value.trim(),gift=$('gift').value.trim(),list=[...people];
 busy=true;sync();
 try{
  const updated=await change(expected,old=>{
   const a=old.active||{id:id(),store,started:date(),day:day(),people:list,wins:[],active:true,step:'ready'};
   if(a.step!=='ready')throw Error('Continue ou encerre o sorteio anterior.');
   const blocked=new Set(a.wins.map(w=>norm(w.name))),eligible=a.people.filter(n=>!blocked.has(norm(n)));
   if(!eligible.length)throw Error('Todos os participantes já foram premiados.');
   const winner=eligible[random(eligible.length)];
   return {...old,active:{...a,wins:[...a.wins,{name:winner,gift,time:date()}],ended:date(),step:'result'}};
  });
  // Persist the selected winner BEFORE the animation. Closing the app will not undo the draw.
  spinning=true;status('Girando o globo... Boa sorte!');
  await new Promise(resolve=>setTimeout(resolve,4200));
  spinning=false;state=updated;busy=false;hydrate('Temos um ganhador!');
  $('result').scrollIntoView({behavior:'smooth',block:'nearest'});
 }catch(e){spinning=false;busy=false;status('Não foi possível concluir: '+e.message);sync();}
}
async function next(){
 if(!ready||busy||state.active?.step!=='result'||!pool().length)return;
 busy=true;sync();
 try{state=await change(state.revision,old=>({...old,active:{...old.active,step:'ready'}}));busy=false;hydrate('Informe o próximo brinde.');$('gift').focus();}
 catch(e){busy=false;status(e.message);sync();}
}
async function finish(cancelled){
 if(!ready||busy||!state.active)return;
 if(!confirm(cancelled?'Cancelar a sessão? Os ganhadores serão preservados no histórico como cancelados.':'Encerrar, salvar o histórico e limpar a tela?'))return;
 busy=true;sync();
 try{
  state=await change(state.revision,old=>{const {active,step,...record}=old.active;record.ended=date();if(cancelled)record.cancelled=true;return {...old,active:null,history:[record,...old.history]};});
  busy=false;hydrate(cancelled?'Sessão cancelada. Pronto para novo cadastro.':'Sorteio salvo! Pronto para nova visita.');
 }catch(e){busy=false;status('Falha ao salvar. Os dados foram mantidos. '+e.message);sync();}
}
function showRecords(){
 const root=$('records');root.replaceChildren();const q=norm($('search').value);
 const found=state.history.filter(r=>norm(JSON.stringify(r)+' '+new Date(r.ended).toLocaleString('pt-BR')).includes(q));
 if(!found.length)root.textContent='Nenhum sorteio encontrado.';
 for(const r of found){
  const d=document.createElement('details'),summary=document.createElement('summary');summary.textContent=(r.cancelled?'[CANCELADO] ':'')+r.store+' — '+(r.day||new Date(r.started).toLocaleDateString('pt-BR'));d.append(summary);
  const p=document.createElement('p');p.textContent=r.people.length+' participantes • '+r.wins.length+' premiados • Encerrado em '+new Date(r.ended).toLocaleString('pt-BR');d.append(p);
  for(const w of r.wins){const line=document.createElement('div');line.className='line';line.textContent=w.name+' — '+w.gift;d.append(line);}
  const all=document.createElement('p');all.textContent='Todos os participantes: '+r.people.join(', ');d.append(all);root.append(d);
 }
}
$('names').oninput=()=>{sync();setup();};$('store').oninput=$('gift').oninput=sync;
$('draw').onclick=draw;$('next').onclick=next;$('finish').onclick=$('finish2').onclick=()=>finish(false);$('cancel').onclick=()=>finish(true);
$('historyBtn').onclick=()=>{$('history').hidden=!$('history').hidden;showRecords();if(!$('history').hidden)$('history').scrollIntoView({behavior:'smooth'});};
$('search').oninput=showRecords;
$('backup').onclick=async()=>{
 if(!ready||busy)return;
 try{const latest=await load();const records=latest.active?[latest.active,...latest.history]:latest.history;
 const file=new Blob([JSON.stringify(records,null,2)],{type:'application/json'}),url=URL.createObjectURL(file),a=document.createElement('a');a.href=url;a.download='backup-sorteios-'+date().slice(0,10)+'.json';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
 }catch(e){alert('Não foi possível exportar o backup: '+e.message);}
};
$('restore').onclick=()=>{if(!busy&&!state.active)$('file').click();};
$('file').onchange=async()=>{
 const file=$('file').files[0];$('file').value='';if(!file||busy||state.active)return;
 busy=true;sync();
 try{
  const imported=decode(JSON.parse(await file.text()));
  if(imported.active&&!confirm('O backup contém uma sessão em andamento. Recuperá-la?')){busy=false;sync();return;}
  state=await change(state.revision,old=>{
   if(old.active)throw Error('Encerre a sessão em andamento antes de importar.');
   // Existing records win when identical IDs are imported again.
   const merged=[...new Map([...imported.history,...old.history].map(r=>[r.id,r])).values()].sort((a,b)=>Date.parse(b.ended)-Date.parse(a.ended));
   const a=imported.active;
   if(a&&merged.some(r=>r.id===a.id))throw Error('A sessão do backup já foi encerrada neste aparelho.');
   return {...old,history:merged,active:a};
  });busy=false;hydrate('Backup importado com sucesso.');
 }catch(e){busy=false;sync();alert('Não foi possível importar: '+e.message);}
};
$('print').onclick=()=>{document.querySelectorAll('#records details').forEach(d=>d.open=true);window.print();};
async function init(){
 try{
  db=await openDB();let existing=await load();
  if(!existing){
   let legacy={history:[],active:null};
   try{const old=localStorage.getItem('sorteio.brindes.v2');if(old)legacy=decode(JSON.parse(old));}catch(e){alert('Não foi possível recuperar um histórico antigo automaticamente. Importe seu backup.');}
   existing=await change(null,old=>old.revision?old:{...old,...legacy});
  }
  state=existing;ready=true;hydrate();
 }catch(e){ready=false;status('Não foi possível abrir o armazenamento local. Use um navegador normal (não privado) e permita o armazenamento. '+e.message);sync();}
}
let installPrompt;
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event;$('install').hidden=false;});
$('install').onclick=async()=>{if(installPrompt){const p=installPrompt;installPrompt=null;$('install').hidden=true;await p.prompt();}};
window.addEventListener('appinstalled',()=>{$('install').hidden=true;});
async function prepareOffline(){
 if(!('serviceWorker' in navigator)){$('offlineStatus').textContent='Abra pelo endereço HTTPS do GitHub Pages para instalar.';return;}
 try{await navigator.serviceWorker.register('./sw.js',{scope:'./'});await navigator.serviceWorker.ready;$('offlineStatus').textContent='Pronto para uso offline neste aparelho.';}
 catch(e){$('offlineStatus').textContent='Modo offline indisponível. Verifique a publicação HTTPS.';}
}
function setup(){const available=pool();balls=Array.from({length:Math.min(35,available.length)},(_,i)=>({x:Math.sin(i*2.4)*90,y:Math.cos(i*3.7)*90,vx:Math.sin(i*7+1)*6,vy:Math.cos(i*4+2)*6,n:people.indexOf(available[i])+1}))}const c=$('globe').getContext('2d');function animate(){c.setTransform(2,0,0,2,0,0);c.clearRect(0,0,340,280);c.fillStyle='#173451';c.fillRect(85,245,170,20);c.fillStyle='#bd974b';c.fillRect(155,218,30,27);let g=c.createRadialGradient(110,60,5,170,125,112);g.addColorStop(0,'#f5fcff');g.addColorStop(1,'#a8c9dc');c.fillStyle=g;c.beginPath();c.arc(170,125,112,0,7);c.fill();for(let b of balls){if(spinning){b.x+=b.vx;b.y+=b.vy;b.vy+=.1;let d=Math.hypot(b.x,b.y);if(d>95){let x=b.x/d,y=b.y/d,k=b.vx*x+b.vy*y;b.x=x*95;b.y=y*95;b.vx-=2*k*x;b.vy-=2*k*y}}let x=170+b.x,y=125+b.y;let gr=c.createRadialGradient(x-4,y-5,1,x,y,13);gr.addColorStop(0,'white');gr.addColorStop(1,['#d9a73c','#5599ce','#df7777','#76b9a3'][b.n%4]);c.fillStyle=gr;c.beginPath();c.arc(x,y,13,0,7);c.fill();c.fillStyle='#173451';c.font='bold 11px system-ui';c.textAlign='center';c.fillText(b.n,x,y+4)}c.strokeStyle='#b58c42';c.lineWidth=4;c.beginPath();c.arc(170,125,112,0,7);c.stroke();c.lineWidth=2;c.beginPath();c.ellipse(170,125,busy?Math.max(8,Math.abs(Math.cos(phase))*111):55,111,0,0,7);c.stroke();c.beginPath();c.ellipse(170,125,111,38,0,0,7);c.stroke();if(spinning)phase+=.09;requestAnimationFrame(animate)}
setup();animate();init();prepareOffline();
