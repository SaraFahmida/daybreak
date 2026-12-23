const enc=new TextEncoder(), dec=new TextDecoder();
const bytes=s=>enc.encode(s);
const concat=(...xs)=>{const out=new Uint8Array(xs.reduce((n,x)=>n+x.length,0));let p=0;for(const x of xs){out.set(x,p);p+=x.length}return out};
const b64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));
const b64url=x=>btoa(String.fromCharCode(...new Uint8Array(x))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
const fileCache=new Map();
async function assetFile(path){
 const a=ASSETS[path];if(!a)return null;
 return new Response(new Blob([b64(a[1])]).stream().pipeThrough(new DecompressionStream('gzip')),{headers:{'content-type':a[0],'cache-control':'private, no-cache','x-content-type-options':'nosniff'}});
}
async function data(path){if(!fileCache.has(path)){const r=await assetFile(path);fileCache.set(path,await r.json())}return fileCache.get(path)}
async function hkdf(ikm,salt,info,len){const k=await crypto.subtle.importKey('raw',ikm,'HKDF',false,['deriveBits']);return new Uint8Array(await crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},k,len*8))}
export async function encryptPush(payload,client,auth){
 const ua=b64(client),secret=b64(auth),pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits']);
 const server=new Uint8Array(await crypto.subtle.exportKey('raw',pair.publicKey));
 const peer=await crypto.subtle.importKey('raw',ua,{name:'ECDH',namedCurve:'P-256'},false,[]);
 const shared=new Uint8Array(await crypto.subtle.deriveBits({name:'ECDH',public:peer},pair.privateKey,256));
 const ikm=await hkdf(shared,secret,concat(bytes('WebPush: info\0'),ua,server),32);
 const salt=crypto.getRandomValues(new Uint8Array(16));
 const key=await hkdf(ikm,salt,bytes('Content-Encoding: aes128gcm\0'),16);
 const nonce=await hkdf(ikm,salt,bytes('Content-Encoding: nonce\0'),12);
 const aes=await crypto.subtle.importKey('raw',key,'AES-GCM',false,['encrypt']);
 const plain=concat(bytes(JSON.stringify(payload)),new Uint8Array([2]));
 if(plain.length>3993)throw new Error('Payload too long');
 const cipher=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:nonce},aes,plain));
 return concat(salt,new Uint8Array([0,0,16,0,65]),server,cipher);
}
export function trustedEndpoint(endpoint){
 try{const u=new URL(endpoint);return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&!u.hash&&['web.push.apple.com','fcm.googleapis.com','updates.push.services.mozilla.com','push.services.mozilla.com','wns2-us.gateway.messenger.live.com'].includes(u.hostname)&&u.pathname.length>5&&endpoint.length<2048}catch{return false}
}
async function vapid(db){
 let row=await db.prepare('SELECT private_jwk, public_key FROM push_keys WHERE id=1').first();
 if(row)return row;
 const p=await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},true,['sign','verify']);
 const priv=JSON.stringify(await crypto.subtle.exportKey('jwk',p.privateKey)),pub=b64url(await crypto.subtle.exportKey('raw',p.publicKey));
 await db.prepare('INSERT OR IGNORE INTO push_keys VALUES (1,?,?)').bind(priv,pub).run();
 return await db.prepare('SELECT private_jwk, public_key FROM push_keys WHERE id=1').first();
}
async function push(db,row,payload){
 if(!trustedEndpoint(row.endpoint))return 400;
 const keys=await vapid(db),key=await crypto.subtle.importKey('jwk',JSON.parse(keys.private_jwk),{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
 const token=b64url(bytes(JSON.stringify({typ:'JWT',alg:'ES256'})))+'.'+b64url(bytes(JSON.stringify({aud:new URL(row.endpoint).origin,exp:Math.floor(Date.now()/1000)+3600,sub:'https://daybreak-shara.convivialfoxglove2.chatgpt.site'})));
 const sig=b64url(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},key,bytes(token)));
 const body=await encryptPush(payload,row.p256dh,row.auth);
 const r=await fetch(row.endpoint,{method:'POST',redirect:'error',headers:{Authorization:'vapid t='+token+'.'+sig+', k='+keys.public_key,'Content-Encoding':'aes128gcm','Content-Type':'application/octet-stream','TTL':'1200','Urgency':'normal'},body});
 return r.status;
}
async function schedulerKey(db){
 let row=await db.prepare('SELECT scheduler_key FROM scheduler_config WHERE id=1').first();
 if(!row){
  const k=Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,'0')).join('');
  await db.prepare('INSERT OR IGNORE INTO scheduler_config(id,scheduler_key) VALUES (1,?)').bind(k).run();
  row=await db.prepare('SELECT scheduler_key FROM scheduler_config WHERE id=1').first();
 }
 return row.scheduler_key;
}
async function schedulerAuthorized(req,db){
 const key=await schedulerKey(db), candidate=req.headers.get('x-daybreak-scheduler')||'';
 if(!/^[0-9a-f]{64}$/.test(candidate)||!key)return false;
 let difference=0;for(let i=0;i<64;i++)difference|=candidate.charCodeAt(i)^key.charCodeAt(i);return difference===0;
}
async function digest(value){
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes(value))),x=>x.toString(16).padStart(2,'0')).join('');
}
async function getDeviceHash(req){
 const token=req.headers.get('x-daybreak-device')||'';
 return /^[0-9a-f]{64}$/.test(token)?await digest('daybreak-device-v1:'+token):null;
}
function rowAuthorized(row,hash){return !!row&&!!hash&&row.device_hash===hash}
async function registrationSalt(db){
 let row=await db.prepare('SELECT salt FROM registration_config WHERE id=1').first();
 if(!row){const salt=Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('');await db.prepare('INSERT OR IGNORE INTO registration_config(id,salt) VALUES (1,?)').bind(salt).run();row=await db.prepare('SELECT salt FROM registration_config WHERE id=1').first()}
 return row.salt;
}
async function allowRegistration(req,db,hash){
 const slot=Math.floor(Date.now()/3600000);
 await db.prepare('DELETE FROM registration_limits WHERE slot<?').bind(slot-24).run();
 const buckets=[['device:'+hash+':'+slot,3]];
 const ip=req.headers.get('cf-connecting-ip');
 if(ip&&ip.length<64){const salt=await registrationSalt(db);buckets.push(['network:'+await digest(salt+':'+ip)+':'+slot,8])}
 buckets.push(['global:'+slot,30]);
 for(const [bucket,cap] of buckets){const r=await db.prepare('INSERT INTO registration_limits(bucket,slot,attempt_count) VALUES (?,?,1) ON CONFLICT(bucket) DO UPDATE SET attempt_count=attempt_count+1 WHERE attempt_count<?').bind(bucket,slot,cap).run();if(!r.meta?.changes)return false}
 return true;
}
const headings={en:{morning:'Daybreak · Morning',night:'Daybreak · Evening'},bn:{morning:'Daybreak · সকাল',night:'Daybreak · সন্ধ্যা'},ja:{morning:'Daybreak · 朝',night:'Daybreak · 夜'}};
export function localDate(date,zone){
 const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'}).formatToParts(date).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
 return {day:parts.year+'-'+parts.month+'-'+parts.day,hour:Number(parts.hour)};
}
export function card(day,period,lang){
 const value=Math.floor(Date.parse(day+'T00:00:00Z')/86400000);
 const index=((value%CONTENT.days.length)+CONTENT.days.length)%CONTENT.days.length;
 return CONTENT.days[index][lang][period];
}
function validSettings(p){
 try{new Intl.DateTimeFormat('en',{timeZone:p.zone}).format();return ['en','bn','ja'].includes(p.lang)&&Number.isInteger(p.morning)&&Number.isInteger(p.night)&&p.morning>=0&&p.morning<=23&&p.night>=0&&p.night<=23&&p.morning!==p.night}catch{return false}
}
function validSub(p){try{return trustedEndpoint(p.endpoint)&&b64(p.keys.p256dh).length===65&&b64(p.keys.auth).length===16}catch{return false}}
function readyMessage(lang){return {title:'Daybreak',body:lang==='bn'?'সকাল ও রাতের স্মরণিকা প্রস্তুত।':lang==='ja'?'朝と夜のリマインダーを設定しました。':'Your morning and evening reminders are ready.',url:'/',tag:'daybreak-test'}}
export function duePeriods(row,now){
 const {day,hour}=localDate(now,row.zone),due=[];
 if(hour===row.morning_hour&&row.morning_day!==day)due.push({period:'morning',day});
 if(hour===row.night_hour&&row.night_day!==day)due.push({period:'night',day});
 return due;
}
async function dueList(db,now){
 const rows=(await db.prepare('SELECT * FROM push_devices WHERE enabled=1 LIMIT 100').all()).results;const active=[];
 for(const row of rows){try{for(const x of duePeriods(row,now))active.push({row,...x})}catch{}}
 return active;
}
export async function tick(db,now=new Date()){
 const due=await dueList(db,now);let sent=0,failed=0,skipped=0;const batch=due.slice(0,8);
 for(const {row,day,period} of batch){
  const col=period==='morning'?'morning_day':'night_day';
  const hourCol=period==='morning'?'morning_hour':'night_hour';
  // Claim once per local date and period, including on ambiguous network failure.
  const claim=await db.prepare('UPDATE push_devices SET '+col+'=? WHERE endpoint=? AND enabled=1 AND '+col+'<>? AND '+hourCol+'=? AND zone=?').bind(day,row.endpoint,day,row[hourCol],row.zone).run();
  if(!claim.meta?.changes){skipped++;continue}
  try{
   const c=card(day,period,row.lang);
   const payload={title:headings[row.lang][period],body:c.title+' · '+c.action,tag:'daybreak-'+period+'-'+day,url:'/?period='+period+'&day='+day+'&lang='+row.lang};
   const status=await push(db,row,payload);
   if(status>=200&&status<300)sent++;
   else if(status===404||status===410){await db.prepare('DELETE FROM push_devices WHERE endpoint=?').bind(row.endpoint).run();failed++}
   else failed++;
  }catch{failed++}
 }
 return {processed:batch.length,sent,failed,skipped,pending:Math.max(0,due.length-batch.length)};
}
async function api(req,env,url){
 const db=env.DB;if(!db)return json({error:'Notification storage unavailable'},503);
 if(url.pathname==='/api/tick-status'&&req.method==='GET'){
  if(!(await schedulerAuthorized(req,db)))return json({error:'Service access required'},403);
  const r=await db.prepare('SELECT COUNT(*) AS registered,COALESCE(SUM(enabled),0) AS enabled FROM push_devices').first();
  return json({...r,due:(await dueList(db,new Date())).length});
 }
 if(url.pathname==='/api/tick'&&req.method==='POST'){if(!(await schedulerAuthorized(req,db)))return json({error:'Service access required'},403);return json(await tick(db))}
 if(url.pathname==='/api/push-key'&&req.method==='GET')return json({key:(await vapid(db)).public_key});
 if(req.method!=='POST'||req.headers.get('origin')!==url.origin)return json({error:'Invalid request'},403);
 const hash=await getDeviceHash(req);if(!hash)return json({error:'Device registration required'},401);
 const raw=await req.text();if(raw.length>6000)return json({error:'Request too large'},413);let p;try{p=JSON.parse(raw)}catch{return json({error:'Invalid JSON'},400)}if(!p||typeof p!=='object')return json({error:'Invalid request'},400);
 if(!trustedEndpoint(p.endpoint))return json({error:'Invalid endpoint'},400);
 const row=await db.prepare('SELECT * FROM push_devices WHERE endpoint=?').bind(p.endpoint).first();
 const own=rowAuthorized(row,hash);
 if(url.pathname==='/api/push-status')return json(own?{enabled:!!row.enabled,lang:row.lang,morning:row.morning_hour,night:row.night_hour,zone:row.zone}:{enabled:false,needsReset:!!row});
 if(url.pathname==='/api/push-settings'){
  if(!validSub(p)||!validSettings(p))return json({error:'Invalid subscription or settings'},400);
  if(row&&!own)return json({error:'This subscription belongs to another device registration'},403);
  if(row){await db.prepare('UPDATE push_devices SET p256dh=?,auth=?,lang=?,zone=?,morning_hour=?,night_hour=?,enabled=1 WHERE endpoint=? AND device_hash=?').bind(p.keys.p256dh,p.keys.auth,p.lang,p.zone,p.morning,p.night,p.endpoint,hash).run();return json({enabled:true,verified:false})}
  const owned=await db.prepare('SELECT COUNT(*) AS n FROM push_devices WHERE device_hash=?').bind(hash).first();
  const total=await db.prepare('SELECT COUNT(*) AS n FROM push_devices').first();
  if(owned.n>=3||total.n>=100||!(await allowRegistration(req,db,hash)))return json({error:'Registration temporarily busy'},429);
  let accepted=false;try{const status=await push(db,{endpoint:p.endpoint,p256dh:p.keys.p256dh,auth:p.keys.auth},readyMessage(p.lang));accepted=status>=200&&status<300}catch{}
  if(!accepted)return json({error:'Your notification provider did not accept the confirmation'},502);
  const inserted=await db.prepare('INSERT OR IGNORE INTO push_devices(endpoint,device_hash,p256dh,auth,lang,zone,morning_hour,night_hour) SELECT ?,?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM push_devices)<100 AND (SELECT COUNT(*) FROM push_devices WHERE device_hash=?)<3').bind(p.endpoint,hash,p.keys.p256dh,p.keys.auth,p.lang,p.zone,p.morning,p.night,hash).run();
  if(!inserted.meta?.changes)return json({error:'Registration could not be saved'},409);
  return json({enabled:true,verified:true});
 }
 if(!own)return json({error:'Device registration not found'},403);
 if(url.pathname==='/api/push-stop'){await db.prepare('UPDATE push_devices SET enabled=0 WHERE endpoint=? AND device_hash=?').bind(p.endpoint,hash).run();return json({enabled:false})}
 if(url.pathname==='/api/push-test'&&row.enabled){const now=Date.now();const claim=await db.prepare('UPDATE push_devices SET test_at=? WHERE endpoint=? AND device_hash=? AND test_at<?').bind(now,p.endpoint,hash,now-60000).run();if(!claim.meta?.changes)return json({error:'Please wait one minute before testing again'},429);const status=await push(db,row,readyMessage(row.lang));return json({accepted:status>=200&&status<300},status>=200&&status<300?200:502)}
 return json({error:'Not found'},404);
}
export default {async fetch(req,env){
 const url=new URL(req.url);
 try{if(url.pathname.startsWith('/api/'))return await api(req,env,url);if(req.method!=='GET'&&req.method!=='HEAD')return new Response('Method not allowed',{status:405});return await assetFile(url.pathname==='/'?'/index.html':url.pathname)||new Response('Not found',{status:404})}
 catch(e){console.error('Daybreak request failed:',e?.name||'Error');return json({error:'Request could not be completed'},500)}
}};
