"use strict";

const StopActions = (() => {
  const mapsEndpoint="https://www.google.com/maps/dir/";
  const atlasName="CPKC Holiday Train";
  // The Oshawa rail-side marker snaps to Durham Court in driving directions.
  // Route to the public event address on Laval Drive instead.
  const publicEntrances=Object.freeze({oshawa:"680 Laval Drive, Oshawa, Ontario"});
  const place=s=>[s.address,s.town,s.region].filter(Boolean).join(", ");
  const title=s=>atlasName+" – "+s.town;
  const eventDate=(s,time)=>new Date(`${s.day}T${time}:00-${String(s.offset).padStart(2,"0")}:00`);
  const stamp=d=>d.toISOString().replace(/[-:]|\.\d{3}/g,"");
  const text=s=>"Performers: "+s.artist+(s.note?"\n"+s.note:"")+
    "\nCheck the official schedule before leaving.\nhttps://gis.cpkcr.com/holidaytrain/";
  const escape=s=>String(s).replace(/\\/g,"\\\\").replace(/\r?\n|\r/g,"\\n").replace(/[;,]/g,v=>"\\"+v);
  const encoder=new TextEncoder();

  function mapURL(s) {
    const url=new URL(mapsEndpoint);
    url.searchParams.set("api","1");
    url.searchParams.set("destination",publicEntrances[s.id]||s.coordinates.join(","));
    return url.href;
  }

  // Fold by octets without splitting accented characters.
  function fold(line) {
    let output="", size=0;
    for(const char of line) {
      const length=encoder.encode(char).length;
      if(size+length>75){output+="\r\n ";size=1;}
      output+=char;
      size+=length;
    }
    return output;
  }

  function ical(s,generated=new Date()) {
    return [
      "BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Holiday Train Atlas//2026 Canada//EN",
      "CALSCALE:GREGORIAN","BEGIN:VEVENT",
      "UID:"+s.id+"-2026@holiday-train-atlas",
      "DTSTAMP:"+stamp(generated),
      "DTSTART:"+stamp(eventDate(s,s.start)),
      "DTEND:"+stamp(eventDate(s,s.end)),
      "SUMMARY:"+escape(title(s)),
      "LOCATION:"+escape(place(s)),
      "URL:"+mapURL(s),
      "DESCRIPTION:"+escape(text(s)),
      "END:VEVENT","END:VCALENDAR",""
    ].map(fold).join("\r\n");
  }

  function shareURL(href,s) {
    const url=new URL(href);
    url.hash="";
    url.searchParams.set("stop",s.id);
    url.searchParams.set("details","1");
    return url.href;
  }

  const copyAddress=s=>publicEntrances[s.id]||place(s);
  return Object.freeze({mapURL, ical, place, copyAddress, shareURL});
})();
if(typeof module!=="undefined")module.exports=StopActions;
