"use strict";

const AtlasTracking = (() => {
  const endpoint = "https://gis.cpkcr.com/arcgisportal/sharing/servers/27299f07d5634fff8bf76a6df1473a4f/rest/services/HolidayTrain/CPKC_Holiday_Train_Stop/MapServer/7/query";
  const query = new URLSearchParams({
    where: "CurrentYear = 'Y' AND PerformanceStop = 'Y' AND TrainRoute = 'Canada'",
    outFields: "Name,ArrivalDate,PerformanceComplete",
    returnGeometry: "false",
    f: "json"
  });

  const fold = (s) => String(s).normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/[^a-z0-9]/g,"");
  const key = (day, name) => day+"-"+fold(name);
  const utc = (s, at) => new Date(s.day+"T"+at+":00-0"+s.offset+":00").getTime();
  function interpret(payload, stops) {
    if (!Array.isArray(payload?.features) || payload.error) throw new Error("Missing CPKC show updates");
    const byName = new Map(stops.map(s=>[key(s.day,s.town+s.region),s]));
    const matched=new Map();
    for(const feature of payload.features) {
      const p=feature?.attributes;
      if(!Number.isFinite(p?.ArrivalDate) || Math.abs(p.ArrivalDate)>8.64e15 || typeof p.Name!=="string")continue;
      const day=new Date(p.ArrivalDate).toISOString().slice(0,10);
      const stop=byName.get(key(day,p.Name));
      if(stop && (p.PerformanceComplete==="Y" || p.PerformanceComplete==="N")){
        matched.set(stop.id,matched.get(stop.id)===true || p.PerformanceComplete==="Y");
      }
    }
    if(!matched.size) throw new Error("CPKC updates did not match any itinerary stops");
    return {matched:matched.size, complete:new Set([...matched.entries()].filter(([,yes])=>yes).map(([id])=>id))};
  }
  function summarize(stops, updates, now=Date.now()){
    const done=updates?.complete || new Set();
    const ordered=[...stops].sort((a,b)=>utc(a,a.start)-utc(b,b.start));
    const last=[...ordered].reverse().find(s=>done.has(s.id)&&utc(s,s.start)<=now)||null;
    const current=ordered.find(s=>!done.has(s.id)&&utc(s,s.start)<=now&&utc(s,s.end)>=now)||null;
    const upcoming=ordered.filter(s=>!done.has(s.id)&&utc(s,s.start)>now);
    const next=upcoming[0]||null;
    return {last,current,next,upcoming,count:done.size,total:updates?.matched||stops.length};
  }
  async function request(stops) {
    const timeout=new AbortController();
    const timer=setTimeout(()=>timeout.abort(),10000);
    try{
      const response=await fetch(endpoint+"?"+query,{
        credentials:"omit",cache:"no-store",signal:timeout.signal
      });
      if(!response.ok)throw new Error("CPKC status returned "+response.status);
      return interpret(await response.json(),stops);
    }finally{
      clearTimeout(timer);
    }
  }
  return Object.freeze({interpret,summarize,request});
})();
if(typeof module !=="undefined")module.exports=AtlasTracking;
