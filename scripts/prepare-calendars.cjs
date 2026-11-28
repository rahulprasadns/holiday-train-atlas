"use strict";
const fs=require("node:fs");
const path=require("node:path");
const actions=require("../dist/stop-actions.js");
const stops=require("../dist/stops.json");
const directory=path.resolve(__dirname,"../dist/calendar");
const emittedAt=new Date();
fs.mkdirSync(directory,{recursive:true});
for(const stop of stops){
  if(!/^[a-z0-9-]+$/.test(stop.id))throw new Error("Invalid stop identifier");
  fs.writeFileSync(path.join(directory,stop.id+".ics"),actions.ical(stop,emittedAt));
}
console.log(`Wrote ${stops.length} calendar files.`);
