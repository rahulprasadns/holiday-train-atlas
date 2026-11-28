"use strict";

const $ = (id) => document.getElementById(id);
const icon = (id) => `<svg class="svg-icon" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const html = (str) => String(str ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const simplify=AtlasState.fold;
const dateFormat = new Intl.DateTimeFormat("en-CA", {weekday:"short",month:"short",day:"numeric",timeZone:"UTC"});
const trackingClock = new Intl.DateTimeFormat("en-CA",{hour:"numeric",minute:"2-digit"});
const longerDate = new Intl.DateTimeFormat("en-CA", {weekday:"long",month:"long",day:"numeric",timeZone:"UTC"});
const dayAsDate = (day) => new Date(day+"T12:00:00Z");
const formatTime = (t) => {
  const [hour, min] = t.split(":");
  return (Number(hour)%12 || 12) + ":" + min + (Number(hour)<12 ? " AM" : " PM");
};
const dateTimeAttr=AtlasState.clock;
const scheduleIsUpcoming=AtlasState.upcoming;
const showTime = (s) => `${formatTime(s.start)} – ${formatTime(s.end)}`;
const regionOptions = [
  ["QC","Quebec"],["ON","Ontario"],["MB","Manitoba"],["SK","Saskatchewan"],
  ["AB","Alberta"],["BC","British Columbia"],["ME","Maine, U.S."],["NY","New York, U.S."]
];
const major = new Set(["jackman","sherbrooke","dorion","oshawa","toronto","sudbury","thunder-bay","kenora","winnipeg","regina","moose-jaw","medicine-hat","calgary","edmonton","banff","kamloops","port-coquitlam"]);
const overviewLabels = {
  "port-coquitlam":["Metro Vancouver","below",true], "calgary":["Calgary","below",false],
  "edmonton":["Edmonton","above",true], "regina":["Regina","below",true],
  "winnipeg":["Winnipeg","above",false], "thunder-bay":["Thunder Bay","below",false],
  "toronto":["Toronto","below",true], "sherbrooke":["Sherbrooke","above",true]
};
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const narrow = matchMedia("(max-width: 720px)");
const coarse = matchMedia("(pointer: coarse)");
const savedKey="holiday-train-atlas.saved-stops.v1";
let storage;
try{storage=window.localStorage;}catch{}
let saved=new Set(), savedOnly=false, expanded=false, mapDrag=false, mobileArea="route";
let map, points, clusters, rail, allBounds, lettering, hereMarker, backupMap;
let stops = [], shown = [], selected = null;
let nearest=null, locationRequest=0, mapMarkerKey="", detailOpener=null;
let baseFallback=false, railUnavailable=false;
const track = {active:false, pending:false, data:null, checkedAt:0, failed:false,
  last:null, next:null, timer:null, scheduledNow:false, zoomOnUpdate:false, trackingArea:false};
const motion = () => reduceMotion.matches ? "auto" : "smooth";
const stopMarkers = new Map();
const refreshPeriod=60000;
const getJson = async (file) => {
  const r = await fetch(file);
  if (!r.ok) throw new Error(file+" returned "+r.status);
  return r.json();
};

function decode(str) {
  const output = [];
  let at=0, lat=0, lon=0;
  function read() {
    let n=0, sh=0, b;
    do { b=str.charCodeAt(at++)-63; n|=(b&31)<<sh; sh+=5; } while(b>=32);
    return n&1 ? -(n>>1)-1 : n>>1;
  }
  while(at<str.length) {
    lat+=read(); lon+=read();
    output.push([lat/1e6,lon/1e6]);
  }
  return output;
}

function mapStatus(msg,search=false) {
  $("map-feedback").textContent=msg;
  $("map-message").hidden=!msg;
  $("location-search").hidden=!search;
}
function announceLayers(){
  const status=$("map-layer-status");
  const text=railUnavailable?"Rail alignment unavailable. Stop pins and the itinerary still work.":
    baseFallback?"Street map unavailable. Showing the route, stops and a simplified basemap.":"";
  status.textContent=text;
  status.hidden=!text;
}
function syncGestures(){
  if(!map)return;
  const limited=narrow.matches&&coarse.matches&&!expanded;
  const unlocked=!limited||mapDrag;
  if(unlocked)map.dragging.enable();else map.dragging.disable();
  $("map").classList.toggle("touch-locked",!unlocked);
  const toggle=$("gesture-toggle");
  toggle.hidden=!limited;
  toggle.setAttribute("aria-pressed",String(mapDrag));
  toggle.textContent=mapDrag?"Scroll page":"Pan map";
}
function setExpanded(open){
  if(expanded===open || !map)return;
  expanded=open;
  document.body.classList.toggle("map-expanded",open);
  $("map-card").classList.toggle("expanded",open);
  $("map-card").setAttribute("role",open?"dialog":"region");
  if(open)$("map-card").setAttribute("aria-modal","true");else $("map-card").removeAttribute("aria-modal");
  for(const element of document.querySelectorAll(".skip-link,.site-head,.hero,#tracking,#stops-panel,#mobile-nav,#sources,.site-footer"))element.inert=open;
  const trigger=$("expand-map");
  trigger.setAttribute("aria-expanded",String(open));
  trigger.setAttribute("aria-label",open?"Exit expanded map":"Expand map");
  trigger.innerHTML=icon(open?"minimize":"expand")+`<span>${open?"Exit expanded map":"Expand map"}</span>`;
  syncGestures();
  requestAnimationFrame(()=>map.invalidateSize({pan:false}));
  trigger.focus({preventScroll:true});
}
function startMap() {
  if (!window.L) {
    $("map").innerHTML='<p class="error">The map could not load. You can still use the schedule below.</p>';
    $("expand-map").disabled=true;
    $("overview").disabled=true;
    return;
  }
  map=L.map("map",{
    zoomControl:false,scrollWheelZoom:false,minZoom:2,maxZoom:19,zoomSnap:.25,zoomDelta:1,
    attributionControl:true,maxBounds:[[-84,-200],[84,20]],maxBoundsViscosity:.4
  }).setView([49.7,-95.5],4);
  L.control.zoom({position:"topright",zoomInTitle:"Zoom in",zoomOutTitle:"Zoom out"}).addTo(map);
  syncGestures();
  L.control.scale({position:"bottomleft",imperial:false}).addTo(map);
  map.attributionControl.setPrefix(false);
  map.createPane("backup");
  map.getPane("backup").style.zIndex=190;
  map.getPane("backup").style.pointerEvents="none";
  const backup=getJson("basemap.json").then(fc=>{
    backupMap=L.geoJSON(fc,{pane:"backup",interactive:false}).addTo(map);
    styleRailMap();
  }).catch(()=>{});
  const attribution='© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
  const tiles=L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",{
    maxNativeZoom:19,maxZoom:19,attribution,referrerPolicy:"strict-origin-when-cross-origin",keepBuffer:2
  }).addTo(map);
  let goodTiles=0,badTiles=0;
  tiles.on("loading",()=>{goodTiles=0;badTiles=0;});
  tiles.on("tileload",()=>goodTiles++);
  tiles.on("tileerror",()=>badTiles++);
  tiles.on("load",()=>{
    if(!goodTiles&&!badTiles)return;
    baseFallback=!goodTiles&&Boolean(badTiles);
    if(baseFallback)backup.then(()=>{
      if(baseFallback)map.attributionControl.addAttribution("Natural Earth overview");
    });
    else map.attributionControl.removeAttribution("Natural Earth overview");
    announceLayers();
  });
  const routePane = map.createPane("route");
  routePane.style.zIndex=450;
  const renderer=L.canvas({pane:"route",padding:.35});
  rail=L.layerGroup().addTo(map);
  points=L.layerGroup().addTo(map);
  clusters=L.layerGroup().addTo(map);
  const labelPane=map.createPane("cityLabels");
  labelPane.style.zIndex=480;
  labelPane.style.pointerEvents="none";
  lettering=L.layerGroup().addTo(map);
  map.on("zoomend",()=>{updateMarkers();updateOverviewLabels();});
  map.on("dragstart",()=>{track.zoomOnUpdate=false;});
  if(window.ResizeObserver) new ResizeObserver(()=>map.invalidateSize({pan:false})).observe($("map"));
  getJson("route.json").then(encoded=>{
    const paths=encoded.map(decode);
    const lineOptions={pane:"route",renderer,smoothFactor:.14,interactive:false};
    for(let i=0;i<2;i++)L.polyline(paths,lineOptions).addTo(rail);
    const line=rail.getLayers()[0];
    styleRailMap();
    allBounds=line.getBounds();
    if (!selected && (track.active||!hasFilters()) && !track.trackingArea) fitAll();
  }).catch(()=>{
    railUnavailable=true;
    announceLayers();
  });
  $("map").addEventListener("wheel",(e)=>{
    if(!(e.ctrlKey||e.metaKey))return;
    e.preventDefault();
    if (!map._atlasWheel || performance.now()-map._atlasWheel>140){
      map._atlasWheel=performance.now();
      map.setZoomAround(map.mouseEventToContainerPoint(e),map.getZoom()+(e.deltaY<0?.5:-.5));
    }
  },{passive:false});
}
function styleRailMap() {
  backupMap?.setStyle(track.active?{fillColor:"#203748",fillOpacity:1,color:"#3c576b",opacity:1,weight:1}:
    {fillColor:"#f2f0e5",fillOpacity:1,color:"#aebcb9",opacity:1,weight:1});
  const styles=track.active?[{color:"#184b62",weight:8,opacity:.87},{color:"#59e9ff",weight:2.8,opacity:1}]:
    [{color:"#fff9f3",weight:6,opacity:.95},{color:"#a4293b",weight:3.45,opacity:.94}];
  rail?.getLayers().forEach((layer,i)=>layer.setStyle(styles[i]));
}
function fitAll() {
  if(!map)return;
  map.closePopup();
  const bounds=allBounds || (stops.length ? L.latLngBounds(stops.map(s=>s.coordinates)) : null);
  if(bounds?.isValid()) map.fitBounds(bounds,{padding:narrow.matches?[17,14]:[34,40],animate:false});
}
function goTo(s) {
  if (!map) return;
  map.setView(s.coordinates, Math.max(map.getZoom(),13.5), {animate:!reduceMotion.matches});
}
function fitStops(records) {
  if (!map || !records.length) return;
  if (records.length===1) {
    map.setView(records[0].coordinates,10,{animate:false});
  } else {
    map.fitBounds(L.latLngBounds(records.map(s=>s.coordinates)),{padding:[36,36],maxZoom:11,animate:false});
  }
}
function pinIcon(s,active=false) {
  const kind=trackingKind(s);
  const classes=["map-pin-wrap",major.has(s.id)?"major":"",active?"active":"",kind ? "track-pin "+kind : ""].join(" ");
  const size=kind==="complete"||kind==="next"?36:active?36:26;
  const glyph=kind==="complete"?icon("check"):kind==="next"?icon("calendar"):"";
  const caption=kind==="complete"||kind==="next"?`<span class="signal-caption" aria-hidden="true">${html(s.town)}</span>`:"";
  return L.divIcon({className:classes,html:`<span class="map-pin">${glyph}</span>${caption}`,iconSize:[size,size],iconAnchor:[size/2,size/2]});
}
function updateOverviewLabels() {
  if(!lettering)return;
  lettering.clearLayers();
  if(map.getZoom()>5 || (!track.active&&hasFilters()) || selected)return;
  for(const s of stops){
    const label=overviewLabels[s.id];
    if(!label)continue;
    const [name,side,isPriority]=label;
    const css="city-label "+side+(isPriority?" important":"")+(s.id==="port-coquitlam"?" west-edge":"");
    const marker=L.divIcon({className:css,html:`<span aria-hidden="true">${name}</span>`,iconAnchor:[0,0],iconSize:[0,0]});
    L.marker(s.coordinates,{pane:"cityLabels",icon:marker,interactive:false,keyboard:false}).addTo(lettering);
  }
}
function popupContent(s) {
  const kind=trackingKind(s);
  const title=kind==="complete"?"Last confirmed show":kind==="next"?(track.scheduledNow?"Scheduled now":"Next scheduled show"):kind==="reported"?"Confirmed by CPKC":"";
  const status=title ? `<span class="popup-status ${kind}">${title}</span>` : "";
  return `${status}<strong>${html(s.town)}</strong><p>${html(dateFormat.format(dayAsDate(s.day)))} · ${showTime(s)} local<br>${html(s.address)}</p>
    <div class="popup-actions"><button type="button" class="outline popup-detail">Stop details</button>
    <a class="outline popup-directions" aria-label="Directions to ${html(s.town)}" href="${html(StopActions.mapURL(s))}">Directions</a></div>`;
}
function createMarkers() {
  if(!map)return;
  for(const s of stops){
    const marker=L.marker(s.coordinates,{
      icon:pinIcon(s),title:s.town+", "+s.region,alt:s.town+", "+s.region,
      riseOnHover:true,keyboard:true,zIndexOffset:major.has(s.id)?150:0
    });
    marker.on("add",()=>{
      configureMarker(marker,s);
    });
    marker.bindTooltip(s.town,{direction:"top",offset:[0,-8],opacity:1});
    marker.on("click",()=>selectStop(s,{focusMap:false,popup:true,scrollList:true}));
    stopMarkers.set(s.id,marker);
  }
}
function updateMarkers() {
  if(!points || !clusters)return;
  const singled=[selected,track.active?track.last:null,track.active?track.next:null].filter(Boolean);
  const markerZoom=map.getZoom();
  const clustering=markerZoom<8;
  const visible=track.active?stops:shown;
  $("map").classList.toggle("track-local",markerZoom>=7.25);
  const signature=`${clustering?markerZoom:"individual"}|${track.active}|${visible.map(s=>s.id).join(",")}|${singled.map(s=>s.id).join(",")}`;
  if(signature===mapMarkerKey)return;
  mapMarkerKey=signature;
  const active=new Set(singled.map(s=>s.id));
  const records=visible.filter(s=>!active.has(s.id));
  const groups=clustering?AtlasState.groupStops(records,s=>map.project(s.coordinates,markerZoom),narrow.matches?27:30):
    records.map(s=>({records:[s]}));
  clusters.clearLayers();
  let grouped=0;
  for(const group of groups){
    if(group.records.length===1){active.add(group.records[0].id);continue;}
    grouped++;
    const center=map.unproject([group.x,group.y],markerZoom);
    const size=group.records.length>=10?36:32;
    const label=group.records.length+" nearby stops";
    const cluster=L.marker(center,{
      icon:L.divIcon({className:"atlas-cluster",html:`<span>${group.records.length}</span>`,iconSize:[size,size],iconAnchor:[size/2,size/2]}),
      title:label,keyboard:true,zIndexOffset:250
    });
    cluster.on("add",()=>{
      cluster.getElement()?.setAttribute("role","button");
      cluster.getElement()?.setAttribute("aria-label",label);
    });
    cluster.on("click",()=>{
      track.zoomOnUpdate=false;
      map.closePopup();
      map.fitBounds(L.latLngBounds(group.records.map(s=>s.coordinates)),{
        paddingTopLeft:[30,62],paddingBottomRight:[30,32],maxZoom:11,animate:!reduceMotion.matches
      });
    });
    clusters.addLayer(cluster);
  }
  $("cluster-legend").hidden=!grouped;
  for(const [id,marker] of stopMarkers){
    if(active.has(id)){
      if(!points.hasLayer(marker))points.addLayer(marker);
    }else if(points.hasLayer(marker))points.removeLayer(marker);
  }
}
function openPopup(s) {
  if(!map)return;
  const node=document.createElement("div");
  node.innerHTML=popupContent(s);
  node.querySelector("button").onclick=()=>openDetails(s);
  L.popup({offset:[0,-10],maxWidth:narrow.matches?235:265,minWidth:170,autoPanPaddingTopLeft:[18,62],autoPanPaddingBottomRight:[18,22]})
    .setLatLng(s.coordinates).setContent(node).openOn(map);
}

function hasFilters() {
  return Boolean($("search").value.trim() || $("region").value || $("date").value || savedOnly || nearest);
}
function renderSuggestions() {
  const quick=[["Oshawa","oshawa"],["Toronto","toronto"],["Today","today"],["Upcoming","upcoming"],["Saved","saved"]];
  const bar=$("suggestions");
  if(!bar.children.length)bar.innerHTML=quick.map(([name,val])=>`<button type="button" class="chip" value="${val}">${name}</button>`).join("");
  for(const chip of bar.children){
    const isTime=chip.value==="today"||chip.value==="upcoming";
    const active=chip.value==="saved"?savedOnly:isTime?$("date").value===chip.value:simplify($("search").value)===chip.value;
    chip.setAttribute("aria-pressed",String(active));
    if(chip.value==="saved")chip.textContent=saved.size?`Saved ${saved.size}`:"Saved";
  }
}
function currentStops() {
  if(nearest)return nearest.map(x=>x.s);
  return AtlasState.filterStops(stops,{query:$("search").value,region:$("region").value,date:$("date").value,saved,savedOnly});
}
function emptyStops(){
  if(savedOnly && !saved.size)return '<p class="empty">No saved stops yet. Open any stop and tap Save to keep it here.</p>';
  if($("date").value==="today" && !$("search").value.trim() && !savedOnly){
    const next=AtlasState.filterStops(stops,{region:$("region").value,date:"upcoming"})[0];
    return `<div class="empty empty-state"><p>No shows are scheduled today${$("region").value?" in this region":""}.</p>
      ${next?`<button type="button" class="outline" data-show-date="${next.day}">See ${html(dateFormat.format(dayAsDate(next.day)))}</button>`:""}</div>`;
  }
  return '<p class="empty">No matching stops. Try a different town, performer, region or date.</p>';
}
function render(filtersChanged=false) {
  shown=currentStops();
  if(selected && !shown.includes(selected) && filtersChanged)deselect();
  $("clear").hidden=!hasFilters();
  $("total").textContent=stops.length+" stops";
  const kind=nearest?` closest ${nearest.some(({s})=>scheduleIsUpcoming(s))?"upcoming":""}`:savedOnly?" saved":"";
  $("count").textContent=`${shown.length}${kind.trimEnd()} stop${shown.length!==1?"s":""} · Local times`;
  const results=$("list");
  const query=Boolean($("search").value.trim());
  let markup="", prior="";
  for(const s of shown) {
    if(!nearest && !query && prior!==s.day){
      markup+=`<h3 class="date-group">${html(dateFormat.format(dayAsDate(s.day)))}</h3>`;
      prior=s.day;
    }
    const km=nearest?.find(x=>x.s===s)?.km;
    const eventDay=dateFormat.format(dayAsDate(s.day));
    const secondary=nearest?`${eventDay} · ${km<1?"< 1":Math.round(km)} km`:query?`${s.region} · ${eventDay}`:s.region;
    const checked=track.active && track.data?.complete.has(s.id);
    markup+=`<button type="button" class="stop-button" data-stop="${s.id}" aria-pressed="${selected===s}">
      <span class="stop-dot" aria-hidden="true">${icon(saved.has(s.id)?"save":"train")}</span>
      <span class="stop-copy"><strong>${html(s.town)}${saved.has(s.id)?'<span class="sr-only">, saved</span>':""}</strong><small>${html(secondary)}</small></span>
      <span class="stop-time"><time datetime="${dateTimeAttr(s,s.start)}">${formatTime(s.start)}</time><small class="list-status" ${checked?"":"hidden"}>Confirmed</small></span></button>`;
  }
  results.innerHTML=markup || emptyStops();
  if(filtersChanged)results.scrollTop=0;
  renderSuggestions();
  updateMarkers();
  updateOverviewLabels();
}
function updateListBadges(){
  for(const row of $("list").querySelectorAll("[data-stop]"))
    row.querySelector(".list-status").hidden=!(track.active&&track.data?.complete.has(row.dataset.stop));
}
function toggleSaved(s){
  const next=!saved.has(s.id);
  if(next)saved.add(s.id);else saved.delete(s.id);
  const persisted=AtlasState.writeSaved(storage,savedKey,saved);
  const control=$("save-stop");
  control.setAttribute("aria-pressed",String(next));
  control.innerHTML=icon(next?"check":"save")+(next?" Saved":" Save");
  $("action-feedback").textContent=next?(persisted?"Saved on this device.":"Saved for this visit."):"Removed from saved stops.";
  render();
}
function scrollList(s) {
  const el=$("list").querySelector('[data-stop="'+s.id+'"]');
  if(el) $("list").scrollTop=Math.max(0,el.getBoundingClientRect().top-$("list").getBoundingClientRect().top+$("list").scrollTop-75);
}
function listState() {
  for (const el of $("list").querySelectorAll("[data-stop]")) {
    el.setAttribute("aria-pressed",selected?.id===el.dataset.stop?"true":"false");
  }
}
function configureMarker(m,s) {
  const kind=trackingKind(s);
  const prefix=kind==="complete"?"Last confirmed show: ":kind==="next"?(track.scheduledNow?"Scheduled now: ":"Next scheduled show: "):kind==="reported"?"Confirmed show: ":"";
  const el=m.getElement();
  el?.setAttribute("aria-label",prefix+s.town+", "+s.region+", "+dateFormat.format(dayAsDate(s.day))+" at "+formatTime(s.start));
  el?.setAttribute("role","button");
}
function setMarkerActive(s,active) {
  const m=stopMarkers.get(s?.id);
  if(m){
    const kind=trackingKind(s);
    const key=`${active}|${kind}|${track.scheduledNow}`;
    if(m._atlasStyle!==key){
      m._atlasStyle=key;
      m.setIcon(pinIcon(s,active)).setZIndexOffset(active?1200:kind==="complete"||kind==="next"?1000:major.has(s.id)?150:0);
    }
    configureMarker(m,s);
  }
}
function updateURL(s) {
  const url=new URL(location.href);
  if(s) url.searchParams.set("stop",s.id);
  else {url.searchParams.delete("stop");url.searchParams.delete("details");}
  history.replaceState(null,"",url);
}
function selectStop(s,options={}) {
  if(selected!==s) setMarkerActive(selected,false);
  selected=s;
  setMarkerActive(s,true);
  updateURL(s);
  listState();
  updateOverviewLabels();
  updateMarkers();
  if(options.scrollList) scrollList(s);
  if(options.focusMap) goTo(s);
  if(options.popup) openPopup(s);
}
function deselect(update=true) {
  setMarkerActive(selected,false);
  selected=null;
  if($("details").open)$("details").close();
  map?.closePopup();
  if(update)updateURL(null);
  listState();
  updateOverviewLabels();
  updateMarkers();
}
function openDetails(s) {
  if(selected!==s)selectStop(s);
  const card=$("details");
  if(!card.open)detailOpener=document.activeElement;
  renderDetail(s);
  if(!card.open)card.showModal();
  const url=new URL(location.href);
  url.searchParams.set("details","1");
  history.replaceState(null,"",url);
}
function renderDetail(s) {
  const card=$("details");
  const reported=track.data?.complete.has(s.id);
  const tag=reported?"CPKC marked complete":scheduleIsUpcoming(s)?"Scheduled show":"Past scheduled show";
  card.innerHTML=`<header class="detail-top"><div><p class="kicker">${html(s.region.toUpperCase())}</p><h2 id="detail-title">${html(s.town)}</h2><span class="detail-badge ${reported?"complete":""}">${tag}</span></div><button type="button" class="outline" id="close-detail" aria-label="Close stop details" autofocus>${icon("close")}</button></header>
   <div class="detail-grid">
     <div>${icon("calendar")}<span><strong>${html(longerDate.format(dayAsDate(s.day)))}</strong>${showTime(s)} local</span></div>
     <div>${icon("pin")}<span><strong>Viewing location</strong>${html(s.address)}<button type="button" class="copy-address" id="copy-address">Copy address</button></span></div>
     <div>${icon("music")}<span><strong>Performers</strong>${html(s.artist)}</span></div>
   </div>
   ${s.note?`<p class="attention">${html(s.note)}${s.info?` <a href="${html(s.info)}">Local event information</a>`:""}</p>`:""}
   <div class="detail-actions">
    <a id="directions-stop" href="${html(StopActions.mapURL(s))}" class="outline primary">${icon("pin")} Directions</a>
    <button type="button" class="outline" id="locate-stop">${icon("map")} Show on map</button>
   </div>
   <div class="detail-actions detail-utilities">
    <button type="button" class="outline" id="save-stop" aria-pressed="${saved.has(s.id)}">${icon(saved.has(s.id)?"check":"save")} ${saved.has(s.id)?"Saved":"Save"}</button>
    <a class="outline" id="calendar-stop" href="calendar/${html(s.id)}.ics" download="${html(s.id)}-holiday-train-2026.ics" title="Download the calendar event (.ics)" aria-label="Add to calendar">${icon("calendar")} Calendar</a>
    <button type="button" class="outline" id="share-stop" aria-label="Share stop" aria-controls="copy-options">${icon("share")} Share</button>
   </div>
   <div class="action-options copy-options" id="copy-options" hidden>
    <label for="copy-value" id="copy-label"></label>
    <div class="copy-row"><input id="copy-value" type="text" readonly><button type="button" class="outline" id="copy-value-button">Copy</button></div>
   </div>
   <p id="action-feedback" class="action-feedback" role="status"></p>`;
  $("close-detail").onclick=()=>card.close();
  $("locate-stop").onclick=()=>{
    detailOpener=null;
    card.close();
    selectStop(s,{focusMap:true,popup:true});
    showMap(true);
  };
  $("copy-address").onclick=()=>showCopyOption(card,StopActions.copyAddress(s),"Address",true);
  $("save-stop").onclick=()=>toggleSaved(s);
  $("share-stop").onclick=()=>shareStop(s,card);
}
async function copyValue(card,field,label) {
  const feedback=card.querySelector("#action-feedback");
  try {
    if(!navigator.clipboard?.writeText)throw new Error("Clipboard unavailable");
    await navigator.clipboard.writeText(field.value);
    feedback.textContent=label+" copied.";
  }catch{
    if(!card.open || !field.isConnected)return;
    field.focus({preventScroll:true});
    field.select();
    try{field.setSelectionRange(0,field.value.length);}catch{}
    feedback.textContent="Press and hold the selected text to copy it.";
  }
}
function showCopyOption(card,value,label,copyNow) {
  if(!card.open)return;
  const field=card.querySelector("#copy-value");
  const panel=card.querySelector("#copy-options");
  if(!field || !panel)return;
  panel.hidden=false;
  field.value=value;
  card.querySelector("#copy-label").textContent=label;
  card.querySelector("#action-feedback").textContent="";
  card.querySelector("#copy-value-button").onclick=()=>copyValue(card,field,label);
  if(copyNow)void copyValue(card,field,label);
  panel.scrollIntoView({block:"nearest"});
}
async function shareStop(s,card) {
  const url=StopActions.shareURL(location.href,s);
  if(navigator.share) {
    try {await navigator.share({title:s.town+" · Holiday Train Atlas",url});return;}
    catch(error){if(error.name==="AbortError"){showCopyOption(card,url,"Stop link",false);return;}}
  }
  if(selected===s)showCopyOption(card,url,"Stop link",true);
}
function clearNearby(){
  locationRequest++;
  nearest=null;
  if(hereMarker){hereMarker.remove();hereMarker=null;}
  $("near").disabled=false;
  $("near").removeAttribute("aria-busy");
}
function findNearby(){
  if(!navigator.geolocation){
    mapStatus("Location isn’t available in this browser.",true);
    return;
  }
  const ticket=++locationRequest;
  $("near").disabled=true;
  $("near").setAttribute("aria-busy","true");
  mapStatus("Finding shows near you…");
  const failure=error=>{
    if(ticket!==locationRequest)return;
    $("near").disabled=false;
    $("near").removeAttribute("aria-busy");
    mapStatus(error?.code===1?"Location access wasn’t granted. Search by town instead.":"Couldn’t get your location. Search by town instead.",true);
  };
  try{
    navigator.geolocation.getCurrentPosition(pos=>{
      if(ticket!==locationRequest)return;
      const where=[pos.coords.latitude,pos.coords.longitude];
      if(!where.every(Number.isFinite)){failure();return;}
      clearInputs();
      nearest=AtlasState.nearby(stops,where);
      render(true);
      fitStops(shown);
      if(map){
        hereMarker=L.circleMarker(where,{radius:7,color:"#fff",weight:3,fillColor:"#266eb9",fillOpacity:1,interactive:false}).addTo(map);
      }
      const isFuture=shown.some(s=>scheduleIsUpcoming(s));
      mapStatus(isFuture?"Closest upcoming shows by straight-line distance.":"Closest scheduled stops. No upcoming shows were found.");
      if(narrow.matches && !expanded)showStops();
    },failure,{timeout:8500,maximumAge:180000});
  }catch{failure();}
}
function clearInputs() {
  $("search").value="";
  $("region").value="";
  $("date").value="";
  savedOnly=false;
  clearNearby();
  mapStatus("");
}
function applyFilters({zoom=false}={}) {
  clearNearby();
  mapStatus("");
  render(true);
  if(zoom) {
    if(hasFilters() && shown.length) fitStops(shown);
    else if(!hasFilters()) fitAll();
  }
}
function setMobileArea(area){
  mobileArea=area;
  for(const [id,value] of [["mobile-route","route"],["mobile-track","tracking"],["mobile-stops","stops"]])
    $(id).setAttribute("aria-pressed",String(area===value));
}
function showMap(focus=false) {
  setMobileArea(track.active?"tracking":"route");
  if(!expanded)$("map-tools").scrollIntoView({block:"start",behavior:narrow.matches?"instant":motion()});
  if(focus)$("map-tools").focus({preventScroll:true});
}
function showStops(focus=false) {
  if(expanded)setExpanded(false);
  if(track.active)setTrackingView(false);
  setMobileArea("stops");
  $("stops-panel").scrollIntoView({block:"start",behavior:narrow.matches?"instant":motion()});
  if(focus)$("search").focus({preventScroll:true});
}

function trackingKind(s) {
  if(!track.active || !s) return "";
  return track.last?.id===s.id ? "complete" : track.next?.id===s.id ? "next" : track.data?.complete.has(s.id) ? "reported" : "";
}
function setTrackingCard(id,s,empty) {
  const el=$(id);
  el.disabled=!s;
  el.querySelector("strong").textContent=s?.town || empty;
  const time=el.querySelector("time");
  time.hidden=!s;
  time.textContent=s?`${dateFormat.format(dayAsDate(s.day))} · ${formatTime(s.start)}`:"";
  if(s){time.dateTime=dateTimeAttr(s,s.start);time.title="Scheduled time at this stop";time.setAttribute("aria-label",time.textContent+" local time");}
  else time.removeAttribute("datetime");
}
function drawTracking() {
  const {last,next,current,count,total,upcoming}=AtlasTracking.summarize(stops,track.data);
  track.last=last;
  track.next=current||next;
  track.scheduledNow=Boolean(current);
  for(const s of stops)setMarkerActive(s,selected===s);
  updateMarkers();
  updateListBadges();
  if(!track.active)return;
  const label=track.failed?"Show updates unavailable":
    track.data?(total<stops.length?`${count} confirmed · ${total} stops checked`:`${count} of ${total} shows confirmed`):"Checking CPKC…";
  const summary=$("tracking-summary");
  summary.dataset.state=track.failed?"offline":track.data?"connected":"checking";
  $("tracking-hud").dataset.state=summary.dataset.state;
  $("tracking-map-signal").textContent=track.failed?"Updates unavailable":track.data?"CPKC feed connected":"Checking CPKC";
  if($("tracking-label").textContent!==label)$("tracking-label").textContent=label;
  const time=$("tracking-updated");
  time.hidden=!track.checkedAt;
  if(track.checkedAt){
    const message=(track.failed?"Last checked ":"Checked ")+trackingClock.format(track.checkedAt);
    if(time.textContent!==message)time.textContent=message;
    time.dateTime=new Date(track.checkedAt).toISOString();
  }
  const note=$("tracking-notice");
  note.hidden=!track.failed||Boolean(track.checkedAt);
  note.textContent=note.hidden?"":"Schedule still available";
  const progress=$("tracking-progress");
  progress.hidden=!track.data;
  progress.max=Math.max(1,total);
  progress.value=count;
  progress.classList.toggle("stale",track.failed);
  setTrackingCard("last-stop",last,!track.data&&!track.failed?"Checking…":track.failed?"Not available":"None confirmed yet");
  $("next-stop-label").textContent=current?"Scheduled now":"Up next";
  setTrackingCard("next-stop",track.next,"No more scheduled shows");
  $("fit-tracking").disabled=!map||!(track.last||track.next);
  const later=upcoming.filter(s=>s!==track.next).slice(0,4);
  const upcomingList=$("tracking-upcoming");
  const key=later.map(s=>s.id).join(",");
  if(upcomingList.dataset.stops!==key){
    upcomingList.dataset.stops=key;
    upcomingList.innerHTML=later.length?later.map(s=>`<li><button type="button" data-tracking-stop="${html(s.id)}"><span><strong>${html(s.town)}</strong><small>${html(s.region)}</small></span><time datetime="${dateTimeAttr(s,s.start)}">${html(dateFormat.format(dayAsDate(s.day)))}<b>${formatTime(s.start)}</b></time></button></li>`).join(""):
      '<li class="board-empty">No more shows on the schedule.</li>';
  }
}
function fitTrackingArea(){
  const locations=[track.last,track.next].filter(Boolean);
  if(!map || !locations.length)return;
  map.closePopup();
  map.invalidateSize({pan:false});
  map.fitBounds(L.latLngBounds(locations.map(s=>s.coordinates)),{paddingTopLeft:[36,70],paddingBottomRight:[36,48],maxZoom:8.75,animate:false});
  track.trackingArea=true;
}
function syncTrackingClock(){
  clearInterval(track.timer);
  track.timer=null;
  if(!track.active||document.hidden)return;
  track.timer=setInterval(refreshTracking,refreshPeriod);
}
async function refreshTracking() {
  if(!track.active || track.pending || !stops.length || document.hidden)return;
  track.pending=true;
  $("refresh-tracking").setAttribute("aria-busy","true");
  $("refresh-tracking").disabled=true;
  try {
    track.data=await AtlasTracking.request(stops);
    track.checkedAt=Date.now();
    track.failed=false;
  }catch{
    track.failed=true;
  }finally{
    track.pending=false;
    $("refresh-tracking").removeAttribute("aria-busy");
    $("refresh-tracking").disabled=false;
    $("refresh-tracking").title=track.failed?"Retry CPKC show updates":"Refresh CPKC show status";
    drawTracking();
    if(track.active&&track.zoomOnUpdate&&!selected)fitTrackingArea();
    if(track.active&&!track.failed)track.zoomOnUpdate=false;
  }
}
function setTrackingView(active,writeURL=true) {
  const changed=active!==track.active;
  if(changed&&writeURL&&selected)deselect();
  track.active=active;
  if(changed){
    track.zoomOnUpdate=active&&!selected;
    track.trackingArea=false;
  }
  document.body.classList.toggle("tracking-mode",active);
  $("view-route").setAttribute("aria-pressed",String(!active));
  $("view-tracking").setAttribute("aria-pressed",String(active));
  $("stops-panel").hidden=active;
  $("tracking").hidden=!active;
  $("tracking-hud").hidden=!active;
  $("fit-tracking").hidden=!active;
  $("near").hidden=active;
  $("tracking-legend").hidden=!active;
  $("route-legend").hidden=active;
  $("map-kicker").textContent=active?"TRACK TRAIN":"THE ATLAS";
  $("map-heading").textContent=active?"Tracking map":"Rail route";
  $("map").setAttribute("aria-label",active?"Tracking map of CPKC show venues and official rail route":"Map of the Holiday Train rail route and scheduled stops");
  $("map-card").setAttribute("aria-label",active?"Holiday Train tracking map":"Holiday Train map");
  $("theme-color")?.setAttribute("content",active?"#111e2c":"#142f2f");
  if(mobileArea!=="stops"||active)setMobileArea(active?"tracking":"route");
  if(writeURL) {
    const url=new URL(location.href);
    if(active)url.searchParams.set("view","tracking");else url.searchParams.delete("view");
    history.replaceState(null,"",url);
  }
  map?.closePopup();
  if(changed)mapStatus("");
  styleRailMap();
  drawTracking();
  updateOverviewLabels();
  requestAnimationFrame(()=>{
    map?.invalidateSize({pan:false});
    if(!changed||selected)return;
    if(active){if(!track.pending&&track.zoomOnUpdate&&track.data)fitTrackingArea();}
    else if(hasFilters()&&shown.length)fitStops(shown);
    else fitAll();
  });
  syncTrackingClock();
  if(active)refreshTracking();
}
function focusTrackingStop(s) {
  if(!s)return;
  if(narrow.matches)showMap();
  selectStop(s,{focusMap:true,popup:true,scrollList:false});
}
function mountInteractions() {
  $("view-route").onclick=()=>setTrackingView(false);
  $("view-tracking").onclick=()=>setTrackingView(true);
  $("mobile-route").onclick=()=>{setTrackingView(false);showMap();};
  $("mobile-track").onclick=()=>{setTrackingView(true);showMap();};
  $("mobile-stops").onclick=()=>showStops();
  $("location-search").onclick=()=>showStops(true);
  $("expand-map").onclick=()=>setExpanded(!expanded);
  $("gesture-toggle").onclick=()=>{mapDrag=!mapDrag;syncGestures();};
  $("refresh-tracking").onclick=refreshTracking;
  $("fit-tracking").onclick=()=>{fitTrackingArea();if(narrow.matches)showMap();};
  $("last-stop").onclick=()=>focusTrackingStop(track.last);
  $("next-stop").onclick=()=>focusTrackingStop(track.next);
  $("tracking-all-stops").onclick=()=>showStops(true);
  $("tracking-upcoming").addEventListener("click",event=>{
    const button=event.target.closest("[data-tracking-stop]");
    if(button)focusTrackingStop(stops.find(s=>s.id===button.dataset.trackingStop));
  });
  $("details").addEventListener("click",event=>{if(event.target===$("details"))$("details").close();});
  $("details").addEventListener("close",()=>{
    const url=new URL(location.href);
    if(url.searchParams.has("details")){
      url.searchParams.delete("details");
      history.replaceState(null,"",url);
    }
    if(detailOpener&&!detailOpener.isConnected){
      const id=detailOpener.dataset?.stop;
      const target=id?$("list").querySelector(`[data-stop="${id}"]`):null;
      (target||$("map-tools")).focus({preventScroll:true});
    }
    detailOpener=null;
  });
  document.addEventListener("keydown",event=>{
    if(event.key==="Escape"&&expanded&&!$("details").open){
      event.preventDefault();
      setExpanded(false);
    }
  });
  document.addEventListener("visibilitychange",()=>{
    syncTrackingClock();
    if(!document.hidden&&track.active&&Date.now()-track.checkedAt>=refreshPeriod)refreshTracking();
    else if(!document.hidden&&["today","upcoming"].includes($("date").value))render();
  });
  coarse.addEventListener("change",syncGestures);
  for(const [value,name] of regionOptions)$("region").add(new Option(name,value));
  for(const day of [...new Set(stops.map(s=>s.day))])$("date").add(new Option(dateFormat.format(dayAsDate(day)),day));
  $("search").addEventListener("input",()=>applyFilters());
  $("search").addEventListener("keydown",e=>{
    if(e.key==="Enter"&&shown.length){
      e.preventDefault();
      openDetails(shown[0]);
    }
  });
  for(const id of ["date","region"])$(id).addEventListener("change",()=>applyFilters({zoom:true}));
  $("clear").onclick=()=>{clearInputs();render(true);fitAll();};
  $("overview").onclick=()=>{
    track.zoomOnUpdate=false;
    track.trackingArea=false;
    fitAll();
  };
  $("suggestions").addEventListener("click",e=>{
    const button=e.target.closest("button");
    if(!button)return;
    if(button.value==="saved"){
      const enabled=!savedOnly;
      clearInputs();
      savedOnly=enabled;
      applyFilters({zoom:true});
    }else if(["today","upcoming"].includes(button.value)){
      const date=$("date").value===button.value?"":button.value;
      clearInputs();
      $("date").value=date;
      applyFilters({zoom:true});
    }else{
      clearInputs();
      const stop=stops.find(x=>x.id===button.value);
      if(stop){
        $("search").value=stop.town;
        applyFilters();
        openDetails(stop);
      }
    }
  });
  $("list").addEventListener("click",e=>{
    const date=e.target.closest("[data-show-date]");
    if(date){$("date").value=date.dataset.showDate;applyFilters({zoom:true});return;}
    const row=e.target.closest("[data-stop]");
    const s=row&&stops.find(x=>x.id===row.dataset.stop);
    if(s)openDetails(s);
  });
  $("near").onclick=findNearby;
}
startMap();
getJson("stops.json").then(items=>{
  stops=items.map(AtlasState.searchable);
  saved=AtlasState.readSaved(storage,savedKey,new Set(stops.map(s=>s.id)));
  $("hero-count").textContent=stops.length+" scheduled stops";
  $("hero-count").hidden=false;
  mountInteractions();
  createMarkers();
  render();
  const url=new URL(location.href);
  if(url.searchParams.get("view")==="tracking")setTrackingView(true,false);
  const linked=stops.find(s=>s.id===url.searchParams.get("stop"));
  if(linked){
    selectStop(linked,{focusMap:true,popup:true,scrollList:true});
    if(url.searchParams.get("details")==="1")openDetails(linked);
  }
  else {
    fitAll();
    const next=stops.find(scheduleIsUpcoming);
    if(next) requestAnimationFrame(()=>scrollList(next));
  }
  narrow.addEventListener("change",()=>{
    syncGestures();
    mapMarkerKey="";
    updateMarkers();
    if(!selected&&!hasFilters()&&!track.trackingArea)requestAnimationFrame(fitAll);
  });
}).catch(err=>{
  console.error("Schedule loading",err);
  $("count").textContent="The schedule could not load.";
  $("list").innerHTML='<p class="empty"><a href="https://gis.cpkcr.com/arcgis/rest/directories/arcgisoutput/HolidayTrain/Canada_Holiday_Train_Route.pdf">Open the official CPKC schedule PDF</a></p>';
});
