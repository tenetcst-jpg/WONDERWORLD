const STATIC='wonder-world-static-v3';
const STORY='wonder-world-stories-v3';
const shell=['/','/index.html','/styles.css','/app.js','/math-lab.js','/manifest.webmanifest'];
self.addEventListener('install',event=>event.waitUntil(caches.open(STATIC).then(cache=>cache.addAll(shell)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(Promise.all([
  caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('wonder-world-')&&!([STATIC,STORY].includes(key))).map(key=>caches.delete(key)))),
  self.clients.claim()
])));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET')return;
  if(url.pathname.includes('/offline-manifest')){
    event.respondWith(fetch(event.request).then(async response=>{
      if(response.ok){const cache=await caches.open(STORY);await cache.put(event.request,response.clone())}
      return response;
    }).catch(async()=>{const cached=await caches.match(event.request);return cached??new Response(JSON.stringify({error:{message:'This story is not saved for offline reading.'}}),{status:503,headers:{'content-type':'application/json'}})}));
    return;
  }
  if(url.origin===location.origin){
    event.respondWith(caches.match(event.request).then(async cached=>{
      if(cached)return cached;
      try{return await fetch(event.request)}catch{return caches.match('/index.html')}
    }));
  }
});
self.addEventListener('message',event=>{
  if(event.data?.type!=='CACHE_STORY'||!event.data.url)return;
  event.waitUntil((async()=>{
    try{
      const request=new Request(event.data.url,{credentials:'include'});
      const response=await fetch(request);
      if(!response.ok)throw new Error('manifest-fetch-failed');
      const payload=await response.clone().json();
      const cache=await caches.open(STORY);
      await cache.put(request,response);
      const media=Array.isArray(payload?.data?.media)?payload.data.media:[];
      for(const item of media){
        if(!item?.url)continue;
        const mediaUrl=new URL(item.url,self.location.origin);
        if(mediaUrl.origin!==self.location.origin)continue;
        try{
          const mediaRequest=new Request(mediaUrl.href,{credentials:'include'});
          const mediaResponse=await fetch(mediaRequest);
          if(mediaResponse.ok)await cache.put(mediaRequest,mediaResponse);
        }catch{}
      }
      event.ports[0]?.postMessage({ok:true,mediaCached:media.filter(item=>item?.url).length});
    }catch{event.ports[0]?.postMessage({ok:false})}
  })());
});
