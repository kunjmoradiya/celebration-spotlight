import {randomUUID} from 'node:crypto'
import {events,plans,defaults,hour,day,ist,calculate,phase,conflict} from './pricing.mjs'
import {checkFile} from './memory.mjs'
const id=()=>randomUUID(),ok=(v,m='Invalid booking')=>{if(!v)throw Error(m)}
const valid=t=>Number.isSafeInteger(t)&&t>Date.now()&&t<=Date.now()+90*day&&(t+19800000)%hour===0
export function setup(db,demo,live){
 const enabled=false // Scheduled checkout is paused until the Dodo integration.
 const q=s=>db.prepare(s)
 db.exec(`pragma busy_timeout=5000;
 create table if not exists booking_settings(k text primary key,v text);
 create table if not exists bookings(ref text primary key,code text unique,uid integer,payload text,start integer,finish integer,hold integer,status text,banner integer,paused integer default 0);
 create table if not exists photos(ref text,n integer,data text,primary key(ref,n));
 create table if not exists charges(cid text primary key,ref text,amount integer,created integer,days integer,oid text unique,payment text unique,paidat integer,refund text,state text,applied integer default 0,checked integer default 0);
 create index if not exists slots_idx on bookings(start,finish);
 create index if not exists charge_idx on charges(ref);`)
 const setting=(k,f)=>JSON.parse(q('select v from booking_settings where k=?').get(k)?.v||JSON.stringify(f))
 const save=(k,v)=>q('insert or replace into booking_settings values(?,?)').run(k,JSON.stringify(v))
 const config=()=>({rates:setting('rates',defaults),special:setting('special',[]),blocked:setting('blocked',[])})
 const admin=uid=>!!uid&&setting('admin',null)===uid
 const blocked=uid=>!!uid&&!!q('select 1 from profiles where uid=? and blocked=1').get(uid)
 const tx=fn=>{db.exec('begin immediate');try{let out=fn();db.exec('commit');return out}catch(e){db.exec('rollback');throw e}}
 const busy=()=>q("select ref,start,finish,banner from bookings where (status='Paid' and finish>?) or (status='Pending' and hold>?)").all(Date.now(),Date.now())
 const get=ref=>q('select * from bookings where ref=?').get(ref)
 const charge=cid=>q('select * from charges where cid=?').get(cid)
 const view=b=>({...JSON.parse(b.payload),photosAvailable:!!q('select 1 from photos where ref=? limit 1').get(b.ref),ref:b.ref,code:b.code,start:b.start,finish:b.finish,hold:b.hold,paused:b.paused,status:phase(b,Date.now()),charges:q('select cid,amount,created,days,payment,paidat,refund,state from charges where ref=? order by created').all(b.ref)})
 function wall(uid){
 const now=Date.now()
 const items=q("select * from bookings b where status='Paid' and paused=0 and finish>? and not exists(select 1 from profiles f where f.uid=b.uid and f.blocked=1) order by start").all(now)
 return {now,admin:admin(uid),enabled,events,plans,...config(),busy:busy().map(({start,finish,banner})=>({start,finish,banner})),upcoming:items.filter(b=>b.start>now).map(b=>({start:b.start,event:JSON.parse(b.payload).event})),shows:items.filter(b=>b.start<=now).map(b=>({...JSON.parse(b.payload),ref:b.ref,start:b.start,finish:b.finish}))}
 }
 function photo(ref,n,uid){
 const b=get(ref)
 ok(b&&!blocked(uid)&&((phase(b,Date.now())==='Active'&&!blocked(b.uid))||b.uid===uid||admin(uid)),'Photo unavailable')
 const row=q('select data from photos where ref=? and n=?').get(ref,n)
 ok(row);return Buffer.from(row.data,'base64')
 }
 function addCharge(ref,amount,days=0){
 const cid=id()
 q("insert into charges(cid,ref,amount,created,days,state) values(?,?,?,?,?,'Pending')").run(cid,ref,amount,Date.now(),days)
 return cid
 }
 function available(b,skip){
 ok(valid(b.start),'Choose an hourly start within 90 days.')
 ok(!config().blocked.includes(b.start)&&!conflict(busy(),b.start,b.finish,b.banner,skip),'This start or banner is unavailable.')
 }
 function reserve(uid,d){
 const {title,event,msg,start,plan,photos}=d
 ok(events.includes(event)&&typeof plan==='string'&&Object.hasOwn(plans,plan)&&typeof title==='string'&&title.trim()&&title.length<=70&&typeof msg==='string'&&msg.trim()&&msg.length<=350&&valid(start))
 ok(Array.isArray(photos)&&photos.length>=1&&photos.length<=5&&photos.every(x=>typeof x==='string'&&x.length<=1300000&&/^\/9j\/[a-zA-Z0-9+/]+=*$/.test(x)),'Choose up to five JPEG photos.')
 for(const photo of photos)checkFile('image/jpeg',Buffer.from(photo,'base64'))
 const payload={title,event,msg,plan,count:photos.length,banner:!!d.banner,featured:!!d.featured,animation:!!d.animation}
 const {rates,special}=config(),quote=calculate({...payload,start},rates,special)
 ok(quote.total<=500000,'Total exceeds checkout limit.')
 ok(quote.total===d.total,'Prices changed. Refresh your quote.')
 available({start,finish:quote.end,banner:payload.banner})
 ok(q("select count(*) n from bookings where uid=? and status='Pending' and hold>?").get(uid,Date.now()).n<3,'Complete or release an existing hold first.')
 const ref=id()
 q("insert into bookings(ref,uid,payload,start,finish,hold,status,banner) values(?,?,?,?,?,?,'Pending',?)").run(ref,uid,JSON.stringify({...payload,...quote}),start,quote.end,Math.min(start,Date.now()+900000),+payload.banner)
 photos.forEach((data,i)=>q('insert into photos values(?,?,?)').run(ref,i,data))
 return {ref,cid:addCharge(ref,quote.total)}
 }
 function canExtend(b){
 return !locked.has('refund:'+b.ref)&&['Active','Upcoming'].includes(phase(b,Date.now()))&&q("select state from charges where ref=? and days=0").get(b.ref)?.state==='Paid'
 }
 function extension(b,days){
 ok(canExtend(b)&&Number.isInteger(days)&&days>=1&&days<=30,'Extension unavailable')
 const payload=JSON.parse(b.payload),rates=config().rates
 ok(!conflict(busy(),b.start,b.finish+days*day,b.banner,b.ref),'Banner unavailable during extension')
 return days*(rates.Extension+(b.banner?rates.Banner:0)+(payload.featured?rates.Featured:0))
 }
 const locked=new Set()
 async function route(path,d,uid){
 ok(uid&&!blocked(uid),'Sign in first')
 if(path==='mine')return {items:q('select * from bookings where uid=? order by start desc').all(uid).map(view)}
 if(!demo&&!enabled&&['reserve','extend','order','verify'].includes(path))throw Error('Booking payments are not open yet.')
 if(path==='reserve')return tx(()=>reserve(uid,d))
 if(path==='extend')return tx(()=>{
 const b=get(d.ref);ok(b?.uid===uid)
 const total=extension(b,d.days)
 ok(d.total===total,'Prices changed.')
 ok(!q("select 1 from charges where ref=? and days>0 and state='Pending'").get(b.ref),'An extension is already pending.')
 return {cid:addCharge(b.ref,total,d.days)}
 })
 if(['order','verify','release'].includes(path)){
 const c=charge(d.cid);ok(c&&get(c.ref).uid===uid)
 if(path==='release')return tx(()=>{
 ok(c.state==='Pending'&&!locked.has(c.cid))
 q("update charges set state='Cancelled' where cid=?").run(c.cid)
 if(!c.days)q("update bookings set status='Cancelled' where ref=?").run(c.ref)
 return {}
 })
 throw Error('Checkout is paused until launch.')
 }
 ok(admin(uid),'Administrator access required.')
 if(path==='admin')return {items:q('select * from bookings order by start desc').all().map(view),...config()}
 if(path==='cancelExtension'){
 const c=charge(d.cid)
 ok(c?.days&&c.state==='Pending'&&!locked.has(c.cid))
 q("update charges set state='Cancelled' where cid=?").run(d.cid)
 }else if(path==='rates'){
 const prices={}
 for(const k of Object.keys(defaults)){
 const n=d.rates[k];ok(Number.isInteger(n)&&n>=1&&n<=10000,'Prices must be ₹1–10,000.');prices[k]=n
 }
 ok(['Evening','Weekend','Special'].every(k=>prices[k]>=prices.Normal),'Prime rates must cover the normal rate.')
 save('rates',prices)
 }else if(path==='special'){
 ok(/^\d{4}-\d\d-\d\d$/.test(d.date)&&Number.isFinite(Date.parse(d.date)))
 const list=config().special
 save('special',list.includes(d.date)?list.filter(x=>x!==d.date):[...list,d.date])
 }else if(path==='block'){
 ok(valid(d.start)&&!busy().some(x=>x.start===d.start),'Reserved or invalid start')
 const list=config().blocked
 save('blocked',list.includes(d.start)?list.filter(x=>x!==d.start):[...list,d.start])
 }else if(path==='pause'){
 ok(get(d.ref)?.status==='Paid')
 q('update bookings set paused=1-paused where ref=?').run(d.ref)
 }else if(path==='move'){
 tx(()=>{
 const b=get(d.ref);ok(b?.status==='Paid'&&b.start>Date.now(),'Only upcoming events may move.')
 const finish=d.start+b.finish-b.start
 available({start:d.start,finish,banner:b.banner},b.ref)
 q('update bookings set start=?,finish=? where ref=?').run(d.start,finish,b.ref)
 })
 }else if(path==='refund'){
 throw Error('Refunds are unavailable while checkout is paused.')
 }else throw Error('Unknown operation')
 return {}
 }
 // Unpaid holds never become public. Discard abandoned images after a 48-hour recovery window.
 const purge=()=>q("delete from photos where ref in (select ref from bookings where status in ('Pending','Cancelled') and hold<?)").run(Date.now()-2*day)
 purge()
 return {wall,photo,route}
}
