'use strict';
// Change the cache version with each shell release to protect a prior active cache.
const dir=new URL('./',self.location.href);
// CacheStorage is origin-wide: isolate each GitHub project subpath.
const CACHE_PREFIX='nocturne-gh-shell:'+encodeURIComponent(dir.pathname)+':';
const CACHE=CACHE_PREFIX+'v5-playback-recovery';
const files=['./','./index.html','./style.css','./catalog.js','./sources.js','./discovery-plus.js','./regional-chart.js','./app.js','./telegram-bridge.js','./manifest.webmanifest','./icon-192.png','./icon-512.png'];
const types=['text/html','text/html','text/css','javascript','javascript','javascript','javascript','javascript','javascript','json','image/png','image/png'];
const appUrls=files.map(x=>new URL(x,dir).href);
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(CACHE);
 try{
  for(let i=0;i<appUrls.length;i++){
   const url=appUrls[i];const response=await fetch(url,{cache:'reload',credentials:'same-origin'});
   const mime=response.headers.get('content-type')||'';
   if(!response.ok||response.redirected)throw Error('Shell response failed: '+files[i]);
   if(!mime.toLowerCase().includes(types[i])){
    if(files[i]!=='./manifest.webmanifest'||!mime.toLowerCase().includes('octet-stream'))throw Error('Shell MIME failed: '+files[i]);
    const manifest=await response.clone().json();if(manifest.start_url!=='./'||manifest.scope!=='./')throw Error('Unexpected manifest');
   }
   if(i<2&&!(await response.clone().text()).includes('nocturne-shell-marker')&&!(await response.clone().text()).includes('id="miniPlayer"'))throw Error('Unexpected HTML');
   await cache.put(url,response);
  }
  await self.skipWaiting();
 }catch(err){await caches.delete(CACHE);throw err;}
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{for(const key of await caches.keys())if(key.startsWith(CACHE_PREFIX)&&key!==CACHE)await caches.delete(key);await self.clients.claim();})()));
self.addEventListener('fetch',event=>{const req=event.request,u=new URL(req.url);if(req.method!=='GET'||u.origin!==dir.origin)return;
 if(req.mode==='navigate'&&(u.pathname===dir.pathname||u.pathname===new URL('index.html',dir).pathname)){event.respondWith((async()=>{const cache=await caches.open(CACHE);return await cache.match(appUrls[0])||fetch(req);})());return;}
 const canonical=new URL(u.pathname,dir.origin).href;
 if(appUrls.includes(canonical)){event.respondWith((async()=>{const cache=await caches.open(CACHE);return await cache.match(canonical)||fetch(req);})());}
});
self.addEventListener('message',event=>{if(event.data&&event.data.type==='CHECK_SHELL')event.waitUntil((async()=>{const cache=await caches.open(CACHE);const hits=await Promise.all(appUrls.map(u=>cache.match(u)));event.ports[0]?.postMessage({ready:hits.every(Boolean),count:hits.filter(Boolean).length,total:appUrls.length});})());});
