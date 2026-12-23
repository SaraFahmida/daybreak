// No chat or offline data caches. Each push is an explicit user-visible reminder.
self.addEventListener('install',e=>e.waitUntil(self.skipWaiting()));
self.addEventListener('activate',e=>e.waitUntil(self.clients.claim()));
self.addEventListener('push',e=>{
 let p={title:'Daybreak',body:'Your daily reflection is ready.',url:'/',tag:'daybreak'};
 try{if(e.data)p={...p,...e.data.json()}}catch{}
 const url=typeof p.url==='string'&&p.url.startsWith('/')&&!p.url.startsWith('//')?p.url:'/';
 e.waitUntil(self.registration.showNotification(String(p.title),{body:String(p.body),icon:'/icon-192.png',tag:String(p.tag),data:{url}}));
});
self.addEventListener('notificationclick',e=>{
 e.notification.close();
 const u=new URL(e.notification.data?.url||'/',self.location.origin);
 if(u.origin!==self.location.origin)return;
 e.waitUntil((async()=>{const cs=await self.clients.matchAll({type:'window',includeUncontrolled:true});for(const c of cs){if('navigate' in c){try{await c.navigate(u.href);return c.focus()}catch{}}}return self.clients.openWindow(u.href)})());
});
