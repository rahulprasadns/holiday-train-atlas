"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const actions=require("../dist/stop-actions.js");
const stops=require("../dist/stops.json");
const oshawa=stops.find(s=>s.id==="oshawa");

test("Google Maps gets the official pin when there is no separate public entrance",()=>{
  const stop=stops.find(s=>s.id==="bowmanville");
  const url=new URL(actions.mapURL(stop));
  assert.equal(url.origin,"https://www.google.com");
  assert.equal(url.pathname,"/maps/dir/");
  assert.equal(url.searchParams.get("api"),"1");
  assert.deepEqual(url.searchParams.get("destination").split(",").map(Number),stop.coordinates);
});
test("Oshawa directions use the public viewing entrance instead of the rail-side pin",()=>{
  const address="680 Laval Drive, Oshawa, Ontario";
  assert.equal(new URL(actions.mapURL(oshawa)).searchParams.get("destination"),address);
  assert.equal(actions.copyAddress(oshawa),address);
});
test("iCalendar uses the correct UTC window and viewing address",()=>{
  const asset=actions.ical(oshawa,new Date("2026-11-27T00:00:00Z"));
  assert.match(asset,/DTSTART:20261129T201500Z\r\nDTEND:20261129T204500Z/);
  assert.match(asset,/LOCATION:680 Laval Drive/);
});
test("each stop has a standards-compatible same-origin calendar download",()=>{
  for(const stop of stops) {
    const filename=path.join(__dirname,"../dist/calendar",stop.id+".ics");
    const file=fs.readFileSync(filename,"utf8");
    assert.ok(file.startsWith("BEGIN:VCALENDAR\r\n"));
    assert.ok(file.endsWith("END:VCALENDAR\r\n"));
    assert.ok(file.includes("UID:"+stop.id+"-2026@holiday-train-atlas\r\n"));
    assert.ok(!/[^\r]\n/.test(file));
    assert.ok(file.split("\r\n").every(l=>Buffer.byteLength(l)<=75));
  }
});
test("copy and share never include an old stop or page fragment",()=>{
  assert.equal(
    actions.shareURL("https://example.com/?view=tracking&stop=toronto#atlas",oshawa),
    "https://example.com/?view=tracking&stop=oshawa&details=1"
  );
  assert.match(actions.place(oshawa),/Oshawa, Ontario$/);
});
