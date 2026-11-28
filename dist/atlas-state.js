"use strict";

const AtlasState=(()=>{
  const aliases={
    QC:"qc quebec",ON:"on ontario",MB:"mb manitoba",SK:"sk saskatchewan",
    AB:"ab alberta",BC:"bc british columbia",ME:"me maine usa united states",NY:"ny new york usa united states"
  };
  const extra={
    oshawa:"durham gta greater toronto area",bowmanville:"durham clarington gta greater toronto area",
    toronto:"gta greater toronto area etobicoke",vaughan:"gta greater toronto area nashville",
    "springwater-midhurst":"barrie",dorion:"vaudreuil montreal west island",
    "port-coquitlam":"poco metro vancouver", "port-moody":"metro vancouver",
    "pitt-meadows":"metro vancouver", "haney-maple-ridge":"metro vancouver",
    "medicine-hat":"med hat","thunder-bay":"tbay"
  };
  const fold=value=>String(value??"").normalize("NFD").replace(/\p{Diacritic}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
  const squash=s=>s.replaceAll(" ","");
  const zone=s=>"-"+String(s.offset).padStart(2,"0")+":00";
  const clock=(s,t)=>`${s.day}T${t}:00${zone(s)}`;
  const eventMs=(s,t)=>Date.parse(clock(s,t));
  const localDay=(s,now)=>new Date(now-s.offset*3600000).toISOString().slice(0,10);
  const upcoming=(s,now=Date.now())=>eventMs(s,s.end)>=now;
  function matchesDate(s,filter,now=Date.now()){
    if(!filter)return true;
    if(filter==="today")return localDay(s,now)===s.day;
    if(filter==="upcoming")return upcoming(s,now);
    return filter===s.day;
  }
  function searchable(s){
    return {...s,
      townKey:fold(s.town), aliases:fold(extra[s.id]||""),
      search:fold([s.town,s.region,aliases[s.code],s.artist,s.address,extra[s.id]].join(" "))
    };
  }
  function rank(s,input){
    const query=fold(input);
    if(!query)return 1;
    const compact=squash(query);
    if(s.townKey===query||squash(s.townKey)===compact)return 100;
    if(s.townKey.startsWith(query))return 85;
    if(s.townKey.includes(query))return 72;
    const words=query.split(" ");
    if(words.every(w=>s.search.includes(w))){
      return s.aliases.split(" ").includes(query)?52:words.every(w=>s.townKey.split(" ").some(t=>t.startsWith(w)))?67:35;
    }
    if(compact.length>=4 && squash(s.townKey).includes(compact))return 65;
    return 0;
  }
  function filterStops(stops,options={}){
    const now=options.now??Date.now();
    return stops.filter(s=>(!options.region||options.region===s.code) &&
      (!options.savedOnly||options.saved?.has(s.id)) && matchesDate(s,options.date,now))
      .map((s,index)=>({s,score:rank(s,options.query),index}))
      .filter(x=>x.score>0).sort((a,b)=>b.score-a.score||a.index-b.index).map(x=>x.s);
  }
  function previewStops(records,now=Date.now(),limit=4){
    const future=records.filter(s=>upcoming(s,now));
    return future.length?{stops:future.slice(0,limit),recent:false}:
      {stops:records.slice(-limit).reverse(),recent:true};
  }
  function groupStops(records,project,radius){
    const groups=[];
    for(const stop of records){
      const p=project(stop);
      if(!Number.isFinite(p.x)||!Number.isFinite(p.y))continue;
      let closest=null,best=radius*radius;
      for(const g of groups){
        const distance=(g.x-p.x)**2+(g.y-p.y)**2;
        if(distance<=best){best=distance;closest=g;}
      }
      if(!closest){
        groups.push({records:[stop],x:p.x,y:p.y});
        continue;
      }
      const n=closest.records.length;
      closest.x=(closest.x*n+p.x)/(n+1);
      closest.y=(closest.y*n+p.y)/(n+1);
      closest.records.push(stop);
    }
    return groups;
  }
  function distance(a,b){
    const rad=x=>x*Math.PI/180;
    const lat=rad(b[0]-a[0]),lon=rad(b[1]-a[1]);
    return 12742*Math.asin(Math.min(1,Math.sqrt(Math.sin(lat/2)**2+
      Math.cos(rad(a[0]))*Math.cos(rad(b[0]))*Math.sin(lon/2)**2)));
  }
  function nearby(stops,coordinates,now=Date.now(),limit=8){
    const future=stops.filter(s=>upcoming(s,now));
    return (future.length?future:stops).map(s=>({s,km:distance(coordinates,s.coordinates)}))
      .sort((a,b)=>a.km-b.km||eventMs(a.s,a.s.start)-eventMs(b.s,b.s.start)).slice(0,limit);
  }
  function readSaved(storage,key,valid){
    try{
      const items=JSON.parse(storage?.getItem(key)||"[]");
      return new Set(Array.isArray(items)?items.filter(id=>valid.has(id)):[]);
    }catch{return new Set();}
  }
  function writeSaved(storage,key,saved){
    try{
      if(!storage)return false;
      storage.setItem(key,JSON.stringify([...saved]));
      return true;
    }catch{return false;}
  }
  return Object.freeze({fold,clock,eventMs,localDay,upcoming,filterStops,searchable,previewStops,groupStops,nearby,distance,readSaved,writeSaved});
})();
if(typeof module!=="undefined")module.exports=AtlasState;
