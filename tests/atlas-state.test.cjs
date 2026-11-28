"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const model=require("../dist/atlas-state.js");
const tracking=require("../dist/tracker-state.js");
const data=require("../dist/stops.json").map(model.searchable);
const at=iso=>Date.parse(iso);
const oshawa=data.find(s=>s.id==="oshawa");
const dorion=data.find(s=>s.id==="dorion");

test("planner previews four upcoming stops and falls back to recent shows after the tour",()=>{
  const next=model.previewStops(data,at("2026-11-28T01:30:00Z"));
  assert.equal(next.recent,false);
  assert.deepEqual(next.stops.map(s=>s.id),["dorion","finch","merrickville","smiths-falls"]);
  const past=model.previewStops(data,at("2026-12-22T00:00:00Z"));
  assert.equal(past.recent,true);
  assert.equal(past.stops.length,4);
  assert.equal(past.stops[0].id,"port-coquitlam");
});

test("search handles accents, punctuation and common region aliases",()=>{
  assert.equal(model.filterStops(data,{query:"lac megantic"})[0].id,"lac-megantic");
  assert.equal(model.filterStops(data,{query:"quappelle"})[0].id,"qu-appelle");
  assert.deepEqual(new Set(model.filterStops(data,{query:"gta"}).map(s=>s.id)),new Set(["toronto","vaughan","oshawa","bowmanville"]));
  assert.ok(model.filterStops(data,{query:"american authors"}).length>20);
});
test("Today uses the event time zone, not browser midnight, and stays distinct from Upcoming",()=>{
  assert.equal(model.localDay(dorion,at("2026-11-28T01:30:00Z")),"2026-11-27");
  assert.ok(!model.filterStops(data,{query:"Dorion",date:"today",now:at("2026-11-28T01:30:00Z")}).length);
  assert.equal(model.filterStops(data,{query:"Dorion",date:"today",now:at("2026-11-29T02:30:00Z")})[0].id,"dorion");
  assert.ok(!model.filterStops(data,{query:"Dorion",date:"upcoming",now:at("2026-11-29T02:30:00Z")}).length);
});
test("saved stops are validated, retained and usable when storage fails",()=>{
  const valid=new Set(["oshawa","dorion"]);
  let raw='["oshawa","bad","oshawa"]';
  const storage={getItem:()=>raw,setItem:(key,value)=>{raw=value;}};
  const saved=model.readSaved(storage,"saved",valid);
  assert.deepEqual([...saved],["oshawa"]);
  saved.add("dorion");
  assert.equal(model.writeSaved(storage,"saved",saved),true);
  assert.deepEqual([...model.readSaved(storage,"saved",valid)],["oshawa","dorion"]);
  assert.deepEqual(model.filterStops(data,{savedOnly:true,saved,region:"ON"}).map(s=>s.id),["oshawa"]);
  const denied={getItem(){throw new Error("denied");},setItem(){throw new Error("denied");}};
  assert.equal(model.readSaved(denied,"saved",valid).size,0);
  assert.equal(model.writeSaved(denied,"saved",saved),false);
});
test("cluster grouping keeps every stop and separates distant stops",()=>{
  const items=[{id:1,x:0,y:0},{id:2,x:12,y:2},{id:3,x:75,y:1}];
  const groups=model.groupStops(items,x=>x,24);
  assert.deepEqual(groups.map(g=>g.records.map(s=>s.id)),[[1,2],[3]]);
  assert.equal(groups[0].x,6);
  assert.equal(groups[0].y,1);
});
test("nearby ranks the closest upcoming show without persisting location",()=>{
  const nearby=model.nearby(data,oshawa.coordinates,at("2026-11-27T20:00:00Z"),3);
  assert.equal(nearby[0].s.id,"oshawa");
  assert.equal(nearby[0].km,0);
  assert.ok(nearby[1].km>nearby[0].km);
  assert.ok(!nearby.some((x)=>"userLocation" in x));
});
test("scheduled now is not a live position or a confirmation",()=>{
  const now=at("2026-11-28T16:40:00Z");
  const state=tracking.summarize(data,null,now);
  assert.equal(state.current.id,"dorion");
  assert.equal(state.next.id,"finch");
  assert.equal(state.last,null);
});
