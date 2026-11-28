"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const source=require("../dist/tracker-state.js");
const stops=require("../dist/stops.json");
const row=(name,day,status)=>({attributes:{Name:name,ArrivalDate:Date.parse(day+"T09:00:00Z"),PerformanceComplete:status}});
const now=Date.parse("2026-11-27T20:00:00Z");
test("joins official status by event name and day, and distinguishes completed from scheduled",()=>{
  const result=source.interpret({features:[
    row("Lac-Megantic, Quebec","2026-11-23","Y"),
    row("Rouses Point Junction, New York","2026-11-26","Y"),
    row("Rouses Point Junction, New York","2026-11-26","N"),
    row("Dorion, Quebec","2026-11-28","N"),
    row("Oshawa, Ontario","2025-11-29","Y")
  ]},stops);
  assert.deepEqual([...result.complete],["lac-megantic","rouses-point-junction"]);
  const state=source.summarize(stops,result,now);
  assert.equal(state.last.id,"rouses-point-junction");
  assert.equal(state.next.id,"dorion");
  assert.equal(state.total,3);
});
test("does not report a completed show from the schedule alone",()=>{
  const state=source.summarize(stops,null,now);
  assert.equal(state.last,null);
  assert.equal(state.next.id,"dorion");
  assert.equal(source.summarize(stops,null,Date.parse("2026-12-22T00:00:00Z")).next,null);
});
test("station board lists future shows chronologically without confirmed or current shows",()=>{
  const updates={matched:stops.length,complete:new Set(["finch"])};
  const time=Date.parse("2026-11-28T16:40:00Z");
  const state=source.summarize([...stops].reverse(),updates,time);
  assert.equal(state.current.id,"dorion");
  assert.deepEqual(state.upcoming.slice(0,3).map(s=>s.id),["merrickville","smiths-falls","perth"]);
  assert.equal(state.next,state.upcoming[0]);
});
test("rejects the upstream error and empty response",()=>{
  assert.throws(()=>source.interpret({error:{code:403}},stops));
  assert.throws(()=>source.interpret({features:[]},stops));
});
test("makes a public show-only request and can retry after a failed HTTP response",async t=>{
  let attempts=0;
  const fetchStub=t.mock.method(globalThis,"fetch",async (url, options)=>{
    const target=new URL(url);
    assert.equal(target.hostname,"gis.cpkcr.com");
    assert.equal(target.searchParams.get("returnGeometry"),"false");
    assert.match(target.searchParams.get("where"),/TrainRoute = 'Canada'/);
    assert.equal(options.credentials,"omit");
    if(++attempts===1)return new Response(null,{status:503});
    return Response.json({features:[row("Rouses Point Junction, New York","2026-11-26","Y")]});
  });
  await assert.rejects(source.request(stops),/503/);
  const state=await source.request(stops);
  assert.equal(state.complete.has("rouses-point-junction"),true);
  assert.equal(fetchStub.mock.callCount(),2);
});
