// Elixir Lab offline cache. The version comes from version.js – do not edit it here.
importScripts("version.js");
const VERSION="elixir-lab-v"+self.APP_VERSION;
const IMG="elixir-img"; /* photos: kept across versions, refreshed in the background */
const FILES=["./","index.html","version.js","leaf-terms.js","morph-art.js","toxic-plants.js","manifest.json","icon-192.png","icon-512.png","icon-maskable-512.png","elixir-lab-content.xlsx","xlsx.mini.min.js","elixir-microscope-prototype.html"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(VERSION).then(c=>c.addAll(FILES.map(u=>new Request(u,{cache:"reload"})))));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==VERSION&&x!==IMG).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener("fetch",e=>{if(e.request.method!=="GET")return;const u=new URL(e.request.url);if(u.origin!==location.origin)return;
 if(/\/images\/[^/]+$/.test(u.pathname)){e.respondWith(caches.open(IMG).then(async c=>{const hit=await c.match(e.request,{ignoreSearch:true});
  const net=fetch(e.request,{cache:"no-cache"}).then(r=>{if(r.ok)c.put(e.request,r.clone());else if(r.status===404)c.delete(e.request,{ignoreSearch:true});return r}).catch(()=>null);
  if(hit){e.waitUntil(net);return hit}return (await net)||new Response("",{status:504})}));return}
 const q=e.request.mode==="navigate"?e.request:new Request(e.request,{cache:"no-cache"});
 e.respondWith(fetch(q).then(r=>{if(r.ok){const cp=r.clone();caches.open(VERSION).then(c=>c.put(e.request,cp))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||caches.match("index.html"))))});
