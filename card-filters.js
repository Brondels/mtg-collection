/* Shared Scryfall card characteristics. No prices or private data. */
(function(){
"use strict";
const STORE='mtg-metadata-cache-v4';
let cache={};
try{const raw=JSON.parse(localStorage.getItem(STORE)||'{}');if(raw&&typeof raw==='object'&&!Array.isArray(raw))cache=raw;}catch(e){}
const id=c=>String(c.s||'').toLowerCase()+'/'+String(c.c||'').toLowerCase();
const hasMeta=m=>m&&Array.isArray(m.colors)&&Array.isArray(m.identity)&&typeof m.type==='string'&&typeof m.rarity==='string'&&typeof m.mv==='number';
const normalise=d=>{
 const faces=Array.isArray(d.card_faces)?d.card_faces:[];
 const faceColors=[...new Set(faces.flatMap(f=>Array.isArray(f.colors)?f.colors:[]))];
 return {colors:Array.isArray(d.colors)?d.colors:faceColors,identity:Array.isArray(d.color_identity)?d.color_identity:[],
  type:String(d.type_line||faces.map(f=>f.type_line).filter(Boolean).join(' // ')||''),
  rarity:String(d.rarity||''),mv:Number.isFinite(Number(d.cmc))?Number(d.cmc):0};
};
function seed(cards,metadata){
 if(!metadata||typeof metadata!=='object')return;
 let changed=false;
 for(const c of cards){
   const k=id(c), old=metadata[[c.n,c.s,c.c,c.f].join('|')]||metadata[k];
   if(hasMeta(old)&&!hasMeta(cache[k])){cache[k]=old;changed=true;}
 }
 if(changed)save();
}
function save(){try{localStorage.setItem(STORE,JSON.stringify(cache));}catch(e){}}
function get(c,metadata){
 const k=id(c), local=cache[k];
 if(hasMeta(local))return local;
 if(metadata){
   const old=metadata[[c.n,c.s,c.c,c.f].join('|')]||metadata[k];
   if(hasMeta(old))return old;
 }
 return null;
}
function missing(cards,metadata){
 const seen=new Set(),a=[];
 for(const c of cards){
   const k=id(c);
   if(seen.has(k))continue;
   seen.add(k);
   if(!get(c,metadata))a.push(c);
 }
 return a;
}
let task=null;
async function ensure(cards,metadata,onProgress,onLoaded){
 if(task)return task;
 const todo=missing(cards,metadata);
 if(!todo.length){onProgress&&onProgress('Характеристики карт загружены');return;}
 task=(async()=>{
  let done=0,fail=0; const total=todo.length;
  for(let i=0;i<todo.length;i+=65){
   const batch=todo.slice(i,i+65);
   onProgress&&onProgress('Загрузка цветов, типов и мана-стоимости: '+done+' / '+total);
   const ids=batch.map(c=>({set:String(c.s).toLowerCase(),collector_number:String(c.c)}));
   try{
    let response,attempts=0;
    do{
     response=await fetch('https://api.scryfall.com/cards/collection',{method:'POST',
       headers:{'Content-Type':'application/json','Accept':'application/json'},body:JSON.stringify({identifiers:ids})});
     if(response.ok)break;
     attempts++;if(attempts<3)await new Promise(r=>setTimeout(r,1100*attempts));
    }while(attempts<3);
    if(!response.ok)throw Error('Scryfall HTTP '+response.status);
    const data=await response.json();
    const found=new Map((data.data||[]).map(d=>[String(d.set).toLowerCase()+'/'+String(d.collector_number).toLowerCase(),d]));
    for(const c of batch){
     const d=found.get(id(c));
     if(d){const m=normalise(d);cache[id(c)]=m;if(metadata)metadata[[c.n,c.s,c.c,c.f].join('|')]=m;}
     else fail++;
    }
    save();
    onLoaded&&onLoaded();
   }catch(e){fail+=batch.length;onProgress&&onProgress('Не удалось получить часть данных: '+e.message);}
   done+=batch.length;
   await new Promise(r=>setTimeout(r,650));
  }
  onProgress&&onProgress(fail?'Характеристики загружены частично: '+(total-fail)+' / '+total:'Характеристики карт загружены');
 })().finally(()=>{task=null;});
 return task;
}
function matching(c,m,opts){
 if(!opts)return true;
 const {color='all',identity='all',type='all',rarity='all',mv='all'}=opts;
 if([color,identity,type,rarity,mv].every(v=>v==='all'))return true;
 if(!hasMeta(m))return false;
 const colorTest=(arr,v)=>v==='all'||(v==='C'?arr.length===0:v==='M'?arr.length>=2:arr.includes(v));
 if(!colorTest(m.colors,color)||!colorTest(m.identity,identity))return false;
 if(type!=='all'&&!m.type.toLowerCase().includes(type.toLowerCase()))return false;
 if(rarity!=='all'&&m.rarity!==rarity)return false;
 if(mv!=='all'&&(mv==='7+'?m.mv<7:m.mv!==Number(mv)))return false;
 return true;
}
window.MTG_FILTER_META={id,normalise,get,seed,missing,ensure,matching};
})();