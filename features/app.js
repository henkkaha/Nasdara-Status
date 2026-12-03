'use strict';
const CELL=625, FRESH_MS=15*60*1000;
const COLORS=['','#e7d34e','#f6a33e','#f26937','#d92b35'];
const STATUS={online:'DAYZ ONLINE',offline:'DAYZ OFFLINE',inactive:'DAYZ EI AKTIIVINEN',unknown:'TILA EI VARMISTUNUT'};
const METRICS=[
 ['player_seconds','Pelaajatunnit',v=>unit(v/3600,'h',1),'Havaitun peliajan summa'],
 ['sessions','Pelisessiot',v=>num(v),'Havaitut kirjautumiset'],
 ['peak_players','Pelaajaennätys',v=>num(v),'Samanaikaiset pelaajat'],
 ['deaths','Pelaajien kuolemat',v=>num(v),'ADM-lokista'],
 ['pvp_kills','PvP-tapot',v=>num(v),'Vahvistetut lokiosumat'],
 ['infected_observed','Zombietapot',v=>num(v),'Havaitut stat-muutokset'],
 ['vehicle_metres','Ajetut kilometrit',v=>unit(v/1000,'km',1),'Otoksiin perustuva arvio'],
 ['recycled','Kierrätetyt ajoneuvot',v=>num(v),'Poistot palvelinskriptillä'],
 ['uptime_ms','Pelipalvelimen käyntiaika',v=>unit(v/3600000,'h',1),'Havaittu prosessiaika'],
 ['availability_pct','Käytettävyys',v=>unit(v,'%',1),'Varmennetut tilahavainnot'],
 ['poll_online','Online-havainnot',v=>num(v),'Mittaushetket'],
 ['poll_inactive','Ei aktiivinen -havainnot',v=>num(v),'Ei lasketa käyttökatkoiksi']
];
function num(v,d=0){return Number.isFinite(v)?new Intl.NumberFormat('fi-FI',{maximumFractionDigits:d}).format(v):'—'}
function unit(v,u,d=0){return Number.isFinite(v)?num(v,d)+' '+u:'—'}
function date(t){return typeof t==='string'&&Number.isFinite(Date.parse(t))?new Intl.DateTimeFormat('fi-FI',{dateStyle:'short',timeStyle:'short'}).format(new Date(t)):'—'}
function sizeOf(d){return Number.isInteger(d?.world_size)&&d.world_size>=16000&&d.world_size<=17000?d.world_size:16384}
function snapshotFresh(d,now=Date.now()){let t=Date.parse(d?.generated_at);return Number.isFinite(t)&&now>=t-30000&&now-t<=FRESH_MS}
function liveBunker(d,now=Date.now()){
 if(!d||d.status!=='online'||!snapshotFresh(d,now))return null;
 const b=d.bunker,t=Date.parse(b?.at),end=Date.parse(b?.visible_until),size=sizeOf(d);
 if(!b||!/^\d{6}$/.test(b.grid)||typeof b.pin!=='string'||!/^\d{4}$/.test(b.pin)||!Number.isInteger(b.x)||!Number.isInteger(b.z)||b.x<0||b.z<0||b.x>=size||b.z>=size||!Number.isFinite(t)||!Number.isFinite(end)||t>now+30000||end<=now||end-t>300000)return null;
 return b;
}
function cellsOf(d,window){
 let size=sizeOf(d),n=Math.ceil(size/CELL),rows=d?.heat?.windows?.[window];
 if(!Array.isArray(rows)||d?.cell_metres!==CELL)return [];
 const seen=new Set(),out=[];
 for(const a of rows){if(!Array.isArray(a)||a.length!==3||!a.every(Number.isInteger))continue;const [x,z,i]=a,k=x+':'+z;if(x<0||z<0||x>=n||z>=n||i<1||i>4||seen.has(k))continue;seen.add(k);out.push(a)}
 return out;
}
function polygon(a,size){const [x,z]=a,x0=x*CELL,z0=z*CELL,x1=Math.min(size,x0+CELL),z1=Math.min(size,z0+CELL);return [[x0,z0],[x1,z0],[x1,z1],[x0,z1]]}
function formatGrid(g){return /^\d{6}$/.test(g)?g.slice(0,3)+' '+g.slice(3):'—'}
if(typeof module!=='undefined')module.exports={liveBunker,cellsOf,polygon,snapshotFresh,formatGrid,sizeOf};
if(typeof document!=='undefined'){
 const $=id=>document.getElementById(id);
 let data=null,map=null,shapes=[],bunkerMarker=null,lastBunkerKey='',windowKey='15',period='all',loading=false,mapFailed=false;
 function text(id,v){$(id).textContent=v}
 function badge(id,v,kind=''){text(id,v);$(id).className='pill'+(kind?' '+kind:'')}
 function initMap(){
  try{
   if(!window.dzmap?.DzMap)throw Error('map SDK not available');
   map=new window.dzmap.DzMap($('real-map'),{map:'nasdara',center:[8192,8192],zoom:2,placeNames:true,controls:{zoom:true,fullscreen:true,placeNames:true,coordinates:true,search:true}});
   fullMap();
  }catch(e){mapFailed=true;$('real-map').hidden=true;$('grid-map').hidden=false}
 }
 function fullMap(){if(map)try{const size=sizeOf(data);map.fitBounds([[0,0],[size,size]],{padding:10,maxZoom:4,animate:false})}catch(e){map.setView([8192,8192],2)}}
 function drawFallback(){
  if(!mapFailed)return;
  const c=$('grid-map'),ctx=c.getContext('2d'),size=sizeOf(data),margin=35,w=c.width-2*margin,h=c.height-2*margin;
  const x=v=>margin+w*v/size,y=v=>margin+h-h*v/size;
  ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle='#212a20';ctx.fillRect(0,0,c.width,c.height);ctx.fillStyle='#333e2e';ctx.fillRect(margin,margin,w,h);ctx.font='12px system-ui';ctx.textAlign='center';
  for(let n=0;n<size;n+=1000){ctx.strokeStyle='#5e6a51';ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(x(n),y(0));ctx.lineTo(x(n),y(size));ctx.moveTo(x(0),y(n));ctx.lineTo(x(size),y(n));ctx.stroke();if(n%2000===0){ctx.fillStyle='#d5dfc9';ctx.fillText(String(n/1000),x(n),c.height-15);ctx.fillText(String(n/1000),16,y(n)+4)}}
  for(const a of cellsOf(data,windowKey)){const p=polygon(a,size);ctx.fillStyle=COLORS[a[2]];ctx.globalAlpha=.72;ctx.fillRect(x(p[0][0]),y(p[2][1]),x(p[2][0])-x(p[0][0]),y(p[0][1])-y(p[2][1]));ctx.globalAlpha=1}
  const b=liveBunker(data);if(b){ctx.fillStyle='#fff5d5';ctx.strokeStyle='#b68735';ctx.lineWidth=3;ctx.beginPath();ctx.arc(x(b.x),y(b.z),8,0,Math.PI*2);ctx.fill();ctx.stroke()}
  ctx.fillStyle='#d9bd81';ctx.fillText('N ↑ · X / Z kilometreinä',c.width/2,20);
 }
 function drawHeat(){
  for(const o of shapes)try{o.remove()}catch(e){}shapes=[];
  const rows=cellsOf(data,windowKey),size=sizeOf(data);
  if(map){try{for(const a of rows)shapes.push(map.addPolygon(polygon(a,size),{fill:COLORS[a[2]],stroke:COLORS[a[2]],fillOpacity:.46,strokeStyle:'none'}))}catch(e){mapFailed=true;try{map.destroy()}catch(e){}map=null;$('real-map').hidden=true;$('grid-map').hidden=false;bunkerMarker=null;lastBunkerKey=''}}
  text('heat-stamp',data?.heat?.at?'Aktiivisuus '+date(data.heat.at):'Ei mittausta');
  const hist=data?.status!=='online'||!snapshotFresh(data)||!data?.heat?.at||Date.now()-Date.parse(data.heat.at)>25*60*1000;
  let note=!data?.heat?.at?'Odotetaan todellista DayZ-mittausdataa.':rows.length?(hist?'Historiallinen aktiivisuus, ei pelaajien tämänhetkinen sijainti.':'Viive vähintään 5 min. Värin voimakkuus perustuu alueen toistuviin havaintoihin.'):'Valitulla ajanjaksolla ei riittävästi havaintoja näytettäväksi.';
  if(mapFailed)note+=' Karttapalvelu ei vastaa; käytössä oikeakoordinaattinen ruudukko.';
  text('heat-note',note);drawFallback();
 }
 function drawBunker(){
  const b=liveBunker(data),key=b?b.grid+':'+b.pin+':'+b.visible_until:'';
  $('bunker-details').hidden=!b;$('bunker-empty').hidden=!!b;
  if(!b){badge('bunker-state','EI TUORETTA HAVAINTOA');for(const id of ['bunker-grid','bunker-pos','bunker-pin','bunker-time','bunker-sampled'])text(id,'—');text('bunker-empty',data?.status==='inactive'?'DayZ-instanssi ei ole aktiivinen. Vanhat koodit piilotetaan.':'Ei tuoretta vahvistettua bunkkerikoodia.');}
  else{
   badge('bunker-state','VIIMEKSI HAVAITTU','good');text('bunker-grid',formatGrid(b.grid));text('bunker-pin',b.pin);text('bunker-pos','X '+b.x+' · Z '+b.z);
   const s=Math.max(0,Math.ceil((Date.parse(b.visible_until)-Date.now())/1000));
   text('bunker-time',Math.floor(s/60)+':'+String(s%60).padStart(2,'0'));text('bunker-sampled','Havaittu '+date(b.at)+' · Pelin kello '+b.game_time);
  }
  if(key!==lastBunkerKey){if(bunkerMarker)try{bunkerMarker.remove()}catch(e){}bunkerMarker=null;lastBunkerKey=key;if(b&&map)try{bunkerMarker=map.addPin([b.x,b.z],{label:'BUNKER '+formatGrid(b.grid),radius:90})}catch(e){}drawFallback()}
 }
 function drawStats(){
  const s=data?.statistics?.[period]||{},frag=document.createDocumentFragment();
  for(const [key,label,fmt,detail] of METRICS){
   const el=document.createElement('div'),small=document.createElement('small'),strong=document.createElement('strong'),sub=document.createElement('span');
   small.textContent=label.toUpperCase();strong.textContent=s[key]==null?'—':fmt(s[key]);sub.textContent=detail;sub.className='sub';
   el.append(small,strong,sub);frag.append(el);
  }
  $('metrics').replaceChildren(frag);
  text('stats-since',data?.statistics_since?'Seuranta '+date(data.statistics_since)+' alkaen':'Ei historiaa');
  text('coverage','Pelisample: '+date(data?.mission_as_of)+' · ADM: '+date(data?.adm_as_of)+' · '+(data?.reads_skipped?data.reads_skipped+' ohitettua/virheellistä lukua viime keruussa. ':'')+'Peliaika, ajokilometrit ja zombietapot ovat otoksiin perustuvia. ADM-tilastot alkavat seurannasta; jaksot UTC-tuntitasolla. Käytettävyys perustuu varmistettuihin mittaushetkiin.');
 }
 function drawVehicle(){
  let v=snapshotFresh(data)&&data?.status==='online'?data.vehicle:null;
  if(v?.mode==='enabled'){badge('vehicle-mode','KIERRÄTYS AKTIIVINEN','good');text('vehicle-note','Ajoneuvot voivat poistua 15 minuutin käyttämättömyyden jälkeen. Käytössä olevia tai pelaajan lähellä olevia ei poisteta. Älä säilytä tavaroita ajoneuvoissa.')}
  else if(v?.mode==='observe'){badge('vehicle-mode','HAVAINTO / EI POISTOJA','warn');text('vehicle-note','Testitila: järjestelmä seuraa kierrätysehtoja, mutta ei poista ajoneuvoja. Asetukset ovat tavoitteita.')}
  else{badge('vehicle-mode','EI TUORETTA MITTAUSTA');text('vehicle-note','Kierrätyksen aktiivisuutta ei ole varmennettu. Yllä olevat ajat ovat tavoiteasetuksia.')}
 }
 function render(){
  const st=data?.status||'unknown';badge('status',snapshotFresh(data)?STATUS[st]||STATUS.unknown:'VANHENTUNUT / EI MITTAUSTA',snapshotFresh(data)&&st==='online'?'good':'warn');
  text('asof',data?.generated_at?'Päivitetty '+date(data.generated_at):'Ei mittausta');
  drawHeat();drawBunker();drawStats();drawVehicle();
 }
 async function load(){
  if(loading)return;loading=true;$('refresh').disabled=true;
  try{const r=await fetch('./data.json?t='+Date.now(),{cache:'no-store'});if(!r.ok)throw Error('HTTP '+r.status);const next=await r.json();if(next?.schema!==2||!next.heat||!next.statistics||!next.vehicle)throw Error('Virheellinen data');data=next;render()}
  catch(e){badge('status','YHTEYSVIRHE','warn');data=data?{...data,status:'unknown',bunker:null}:null;drawHeat();drawBunker();drawStats();drawVehicle()}
  finally{loading=false;$('refresh').disabled=false}
 }
 document.querySelectorAll('[data-window]').forEach(btn=>btn.addEventListener('click',()=>{windowKey=btn.dataset.window;document.querySelectorAll('[data-window]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));drawHeat()}));
 document.querySelectorAll('[data-period]').forEach(btn=>btn.addEventListener('click',()=>{period=btn.dataset.period;document.querySelectorAll('[data-period]').forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));drawStats()}));
 $('refresh').addEventListener('click',load);$('reset-map').addEventListener('click',fullMap);
 $('locate').addEventListener('click',()=>{const b=liveBunker(data);if(!b)return;$('activity').scrollIntoView({behavior:'smooth'});if(map)map.setView([b.x,b.z],5,{animate:true})});
 $('copy').addEventListener('click',async()=>{const b=liveBunker(data);if(!b)return;const str='Nasdara · '+formatGrid(b.grid)+' · PIN '+b.pin+' · X '+b.x+' Z '+b.z;try{await navigator.clipboard.writeText(str);text('copy','Kopioitu');setTimeout(()=>text('copy','Kopioi ruutu ja koodi'),1400)}catch(e){window.prompt('Kopioi',str)}});
 initMap();render();load();setInterval(load,60000);setInterval(()=>{drawBunker();if(!snapshotFresh(data)){badge('status','VANHENTUNUT / EI MITTAUSTA','warn');drawVehicle()}},1000);
}
