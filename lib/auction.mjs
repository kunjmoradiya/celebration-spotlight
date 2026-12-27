import {randomUUID} from 'node:crypto'
import {ist,hour} from './pricing.mjs'
import {checkFile} from './memory.mjs'
const labels=['Birthday','Anniversary','Education Success','Achievement','Engagement','Special Announcement','Graduation','Job Selection','Business Achievement','Personal Achievement','Festival Greetings']
const initial={open:'00:00',start:'09:00',close:'20:00',increment:10,extra:30,deadline:10,slots:3}
const ensure=(v,m='Invalid request')=>{if(!v)throw Error(m)}
const integer=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max
const date=t=>ist(t).slice(0,10),at=(d,h)=>Date.parse(d+'T'+h+':00+05:30')
const clean=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n
const phase=(s,t)=>s.final?'Settled':t>=s.ends?'Settlement':s.paused?'Paused':t<s.opens?'Scheduled':t<s.starts?'Registration':'Live'
const amountText=n=>'₹'+n.toLocaleString('en-IN')
export function marketplace(db,clock=Date.now){
 db.exec(`
 pragma journal_mode=DELETE;
 create table if not exists categories(id integer primary key,name text unique collate nocase,fee integer,enabled integer default 1,archived integer default 0);
 create table if not exists marketplace_config(id integer primary key,value text);
 create table if not exists profiles(uid integer primary key,nickname text,blocked integer default 0,mail integer default 0,review text,approved integer default 0);
 create table if not exists rooms(id integer primary key,day text,cat integer,name text,fee integer,opens integer,starts integer,ends integer,increment integer,extra integer,deadline integer,paused integer default 0,final integer default 0,unique(day,cat));
 create index if not exists open_rooms on rooms(final,ends);
 create table if not exists ad_packages(hours integer primary key);
 insert or ignore into ad_packages values(6),(24),(168),(720);
 create table if not exists participants(id integer primary key,room integer,uid integer,title text,message text,hours integer,review text default 'Pending',created integer,unique(room,uid));
 create index if not exists registrations on participants(uid,room);
 create table if not exists artwork(pid integer primary key,image blob);
 create table if not exists auction_bids(id integer primary key,room integer,pid integer,amount integer,placed integer,unique(room,amount));
 create index if not exists bid_rank on auction_bids(room,amount desc,id);
 create table if not exists offers(id integer primary key,room integer,pid integer unique,amount integer,due integer,status text);
 create unique index if not exists one_offer on offers(room) where status='Due';
 create table if not exists winners(room integer primary key,pid integer unique,amount integer,won integer);
 create table if not exists auction_payments(ref text primary key,pid integer,kind text,amount integer,provider text unique,status text,created integer,verified integer,unique(pid,kind));
 create table if not exists commitments(pid integer primary key,provider text unique,ceiling integer,expires integer);
 create table if not exists entitlements(pid integer primary key,kind text,duration integer,created integer);
 create table if not exists display_queue(pid integer primary key,position integer unique);
 create table if not exists advertisements(pid integer primary key,lane integer,start integer,finish integer,completed integer);
 create index if not exists active_ad on advertisements(finish,start);
 create table if not exists notifications(id integer primary key,uid integer,body text,created integer,mail text,retry integer default 0);
 create index if not exists note_user on notifications(uid,id);
 create index if not exists mail_queue on notifications(mail,retry);
 create index if not exists auction_user on participants(room,review);
 create index if not exists auction_day on rooms(day,final);
 create index if not exists pending_displays on advertisements(completed,finish);
 create table if not exists auction_log(id integer primary key,actor integer,action text,info text,created integer);
 `)
 const q=s=>db.prepare(s),one=(s,...p)=>q(s).get(...p),all=(s,...p)=>q(s).all(...p),run=(s,...p)=>q(s).run(...p)
 if(!one('select 1 from marketplace_config')){
 labels.forEach((v,i)=>run('insert or ignore into categories(name,fee) values(?,?)',v,i===2?79:i===5?149:99))
 run('insert or ignore into marketplace_config values(1,?)',JSON.stringify(initial))
 }
 const config=()=>JSON.parse(one('select value from marketplace_config').value)
 const admin=u=>!!u&&one("select v from booking_settings where k='admin'")?.v===String(u)
 const blocked=u=>!!u&&!!one('select blocked from profiles where uid=?',u)?.blocked
 const room=id=>one('select * from rooms where id=?',id)
 const member=id=>one('select * from participants where id=?',id)
 const paid=(pid,kind='Entry')=>one("select * from auction_payments where pid=? and kind=? and status='Paid' and verified is not null and provider is not null",pid,kind)
 const streams=new Set()
 let dirty=false
 function publish(){dirty=true}
 function tx(fn){
 db.exec('begin immediate')
 try{const result=fn();db.exec('commit');return result}catch(e){db.exec('rollback');throw e}
 }
 function notice(uid,body,t){
 run("insert into notifications(uid,body,created,mail) values(?,?,?,case when (select mail from profiles where uid=?)=1 then 'Queued' end)",uid,body,t,uid)
 }
 const log=(u,a,data,t)=>{
  const fields=['id','room','winner','allow','enabled','archive','fee','open','start','close','increment','extra','deadline','slots']
  const info=Object.fromEntries(fields.filter(k=>Object.hasOwn(data,k)&&(['boolean','number'].includes(typeof data[k])||(['open','start','close'].includes(k)&&typeof data[k]==='string'&&data[k].length===5))).map(k=>[k,data[k]]))
  run('insert into auction_log(actor,action,info,created) values(?,?,?,?)',u,a,JSON.stringify(info),t)
 }
 const entrySQL=`join rooms r on r.id=p.room join auction_payments a on a.pid=p.id and a.kind='Entry'
   and a.status='Paid' and a.amount=r.fee and a.provider is not null and a.verified between r.opens and r.ends`
 const ranking=`select b.* from auction_bids b join participants p on p.id=b.pid and p.room=b.room
   ${entrySQL}
   join commitments c on c.pid=p.id and c.provider is not null and c.ceiling>=b.amount and c.expires>r.ends
   left join profiles f on f.uid=p.uid
   where b.room=? and p.review='Approved' and coalesce(f.blocked,0)=0
   and not exists(select 1 from booking_settings where k='admin' and v=cast(p.uid as text))`
 const top=r=>one(ranking+' order by b.amount desc,b.id limit 1',r)
 const entrants=r=>all('select p.* from participants p '+entrySQL+' where p.room=? order by p.id',r)
 function provision(t){
 const c=config(),d=date(t)
 const changed=run(`insert or ignore into rooms(day,cat,name,fee,opens,starts,ends,increment,extra,deadline)
 select ?,id,name,fee,?,?,?,?,?,? from categories where enabled=1 and archived=0`,d,at(d,c.open),at(d,c.start),at(d,c.close),c.increment,c.extra,c.deadline).changes
 if(changed)publish()
 }
 function invoice(p,kind,amount,t){
 run("insert into auction_payments values(?,?,?,?,null,'Unpaid',?,null)",randomUUID(),p,kind,amount,t)
 }
 function startAd(p,lane,t,duration){
 run('insert into advertisements(pid,lane,start,finish) values(?,?,?,?)',p.id,lane,t,t+duration)
 notice(p.uid,p.title+' is on display until '+ist(t+duration).replace('T',' ')+' IST.',t)
 publish()
 }
 function settle(s,w,t){
 if(!run('update rooms set final=1 where id=? and final=0',s.id).changes)return
 for(const p of entrants(s.id)){
 const win=w?.pid===p.id
 run('insert into entitlements values(?,?,?,?)',p.id,win?'Premium':'Standard',win?p.hours*hour:300000,t)
 if(win){
 run('insert into winners values(?,?,?,?)',s.id,p.id,w.amount,t)
 notice(p.uid,s.name+' won. Premium placement scheduled for '+p.hours+' hours.',t)
 startAd(p,0,t,p.hours*hour)
 }else{
 run('insert into display_queue select ?,coalesce(max(position),0)+1 from display_queue',p.id)
 notice(p.uid,s.name+' closed. Your guaranteed five-minute display is queued.',t)
 }
 }
 log(null,'settled',{room:s.id,winner:w?.pid||null},t);publish()
 }
 function close(s,t){
 const offer=one("select * from offers where room=? and status='Due'",s.id)
 if(offer){
 const pay=paid(offer.pid,'Winner')
 const eligible=one(ranking+' and b.pid=? and b.amount=?',s.id,offer.pid,offer.amount)
 if(eligible&&pay&&pay.amount===offer.amount&&pay.verified<=offer.due){
 run("update offers set status='Won' where id=?",offer.id)
 notice(member(offer.pid).uid,'Winning bid payment received.',t)
 return settle(s,offer,t)
 }
 if(eligible&&offer.due>t)return
 if(pay){
  run('insert or ignore into refund_requests values(?,null,?)',pay.ref,t)
  log(null,'winnerPaymentReview',{room:s.id,id:offer.pid},t)
 }
 run("update offers set status='Expired' where id=?",offer.id)
 run("update auction_payments set status='Expired' where pid=? and kind='Winner' and status='Unpaid'",offer.pid)
 notice(member(offer.pid).uid,eligible?'Payment deadline passed. The premium offer moves to the next bidder.':'The offer is no longer eligible. Any received payment has been flagged for review.',t)
 }
 const candidate=one(ranking+' and not exists(select 1 from offers o where o.pid=b.pid) order by b.amount desc,b.id limit 1',s.id)
 if(!candidate)return settle(s,null,t)
 const due=t+s.deadline*60000
 run("insert into offers(room,pid,amount,due,status) values(?,?,?,?,'Due')",s.id,candidate.pid,candidate.amount,due)
 invoice(candidate.pid,'Winner',candidate.amount,t)
 notice(member(candidate.pid).uid,s.name+' • highest remaining bid. Pay '+amountText(candidate.amount)+' by '+ist(due).replace('T',' ')+' IST to win.',t)
 publish()
 }
 const waiting=`from display_queue d join participants p on p.id=d.pid left join profiles f on f.uid=p.uid
 where p.review='Approved' and coalesce(f.blocked,0)=0 and not exists(select 1 from advertisements a where a.pid=d.pid)`
 function advance(t){
 run('delete from display_queue where pid in (select pid from advertisements where completed is not null)')
 for(const a of all('select * from advertisements where completed is null and finish<=?',t)){
 run('update advertisements set completed=finish where pid=?',a.pid)
 notice(member(a.pid).uid,'Your display is complete.',t);publish()
 }
 const lanes=new Set(all('select lane from advertisements where finish>? and lane>0',t).map(a=>a.lane))
 const capacity=config().slots
 for(let lane=1;lane<=capacity&&lanes.size<capacity;lane++){
 if(lanes.has(lane))continue
 const next=one('select p.* '+waiting+' order by d.position limit 1')
 if(!next)break
 startAd(next,lane,t,300000);lanes.add(lane)
 }
 }
 function tick(){
 tx(()=>{
 const t=clock()
 provision(t)
 for(const p of all("select a.pid,p.uid,r.name from auction_payments a join participants p on p.id=a.pid join rooms r on r.id=p.room where a.kind='Entry' and a.status='Paid' and a.verified is not null and a.provider is not null and not exists(select 1 from entry_alerts where pid=a.pid)")){
 run('insert into entry_alerts values(?)',p.pid)
 notice(p.uid,p.name+' • Entry fee received. Registration confirmed.',t);publish()
 }
 for(const s of all('select * from rooms where final=0 and ends<=?',t))close(s,t)
 for(const s of all('select * from rooms where final=0 and paused=0 and starts<=? and ends>?',t,t)){
 for(const [event,condition] of [['starting',true],['closing',s.ends-t<=300000]]){
 if(!condition||!run('insert or ignore into room_alerts values(?,?)',s.id,event).changes)continue
 for(const p of entrants(s.id))notice(p.uid,s.name+' auction is '+event+'.',t)
 publish()
 }
 }
 advance(t)
 })
 if(dirty){dirty=false;for(const res of streams)if(!res.destroyed)res.write('data: refresh\n\n')}
 }
 db.exec('create table if not exists entry_alerts(pid integer primary key);create table if not exists room_alerts(room integer,kind text,primary key(room,kind))')
 function register(d,u,t){
 const s=room(d.room)
 ensure(s&&['Registration','Live'].includes(phase(s,t)),'Registration is closed.')
 ensure(!admin(u),'Administrators cannot enter their own auctions.')
 ensure(clean(d.title,70)&&clean(d.message,350)&&[6,24,168,720].includes(d.hours),'Check celebration details.')
 ensure(typeof d.photo==='string'&&d.photo.length<1600000&&/^\/9j\/[a-zA-Z0-9+/]+=*$/.test(d.photo),'Choose a smaller JPEG.')
 const bytes=Buffer.from(d.photo,'base64')
 checkFile('image/jpeg',bytes)
 const old=one('select id from participants where room=? and uid=?',s.id,u)
 let pid=old?.id
 if(old){
 ensure(!paid(pid)&&!one('select 1 from auction_bids where pid=?',pid),'Paid entry cannot be replaced.')
 run("update participants set title=?,message=?,hours=?,review='Pending' where id=?",d.title,d.message,d.hours,pid)
 }else{
 pid=run('insert into participants(room,uid,title,message,hours,created) values(?,?,?,?,?,?)',s.id,u,d.title,d.message,d.hours,t).lastInsertRowid
 invoice(pid,'Entry',s.fee,t)
 }
 run('insert or replace into artwork values(?,?)',pid,bytes)
 notice(u,s.name+' draft saved. Entry payment and approval are required before bidding.',t)
 publish();return {pid}
 }
 function bid(d,u,t){
 const s=room(d.room)
 ensure(s&&phase(s,t)==='Live','Bidding is closed.')
 const p=one('select * from participants where room=? and uid=?',s.id,u)
 const entry=p&&paid(p.id)
 ensure(!admin(u)&&p?.review==='Approved'&&entry?.amount===s.fee&&entry.verified>=s.opens&&entry.verified<=t,'Approved registration and verified entry payment required.')
 const last=top(s.id),min=(last?.amount||0)+s.increment
 ensure(last?.pid!==p.id,'You are already leading.')
 ensure(integer(d.amount,min,10000000),'Minimum bid is '+amountText(min))
 ensure(one('select 1 from commitments where pid=? and ceiling>=? and expires>? and provider is not null',p.id,d.amount,s.ends+s.extra*1000),'Verified bid commitment required.')
 ensure(!one('select 1 from auction_bids where room=? and amount=?',s.id,d.amount),'Duplicate bid.')
 run('insert into auction_bids(room,pid,amount,placed) values(?,?,?,?)',s.id,p.id,d.amount,t)
 if(s.ends-t<=s.extra*1000)run('update rooms set ends=ends+? where id=?',s.extra*1000,s.id)
 notice(u,s.name+' • You lead at '+amountText(d.amount),t)
 run("insert into notifications(uid,body,created,mail) select p.uid,?,?,case when f.mail=1 then 'Queued' end from participants p join auction_payments a on a.pid=p.id and a.kind='Entry' and a.status='Paid' left join profiles f on f.uid=p.uid where p.room=? and p.id not in (?,?)",s.name+' • New bid '+amountText(d.amount),t,s.id,p.id,last?.pid||0)
 if(last)notice(member(last.pid).uid,s.name+' • Outbid at '+amountText(d.amount),t)
 publish();return {leading:d.amount}
 }
 const displaySQL=`select a.*,p.title,p.message,p.room,r.name,r.day from advertisements a join participants p on p.id=a.pid join rooms r on r.id=p.room
 where a.start<=? and a.finish>? and p.review='Approved' and not exists(select 1 from profiles f where f.uid=p.uid and f.blocked=1)`
 function publicData(){
 const t=clock()
 return {now:t,config:config(),rooms:all('select * from rooms where (day=? or final=0) and (cat in (select id from categories where archived=0 and enabled=1) or exists(select 1 from participants where room=rooms.id)) order by day desc,id',date(t)).map(s=>({...s,stage:phase(s,t),highest:top(s.id)?.amount||0,count:one('select count(*) n from auction_bids where room=?',s.id).n,winner:one('select pid,amount from winners where room=?',s.id)})),ads:all(displaySQL+' order by lane,start desc',t,t),reviews:all('select nickname,review from profiles where approved=1 and blocked=0 limit 12')}
 }
 function history(r){
 return all('select b.id,b.pid,b.amount,b.placed from auction_bids b where b.room=? order by b.id desc limit 100',r)
 }
 const entries=`select p.*,r.name,r.day,r.ends,o.due,o.status as offer,w.pid as winner,e.kind,a.start,a.finish
 from participants p join rooms r on r.id=p.room left join offers o on o.pid=p.id left join winners w on w.room=r.id
 left join entitlements e on e.pid=p.id left join advertisements a on a.pid=p.id`
 function queue(t){
 const n=config().slots,free=all('select finish from advertisements where lane>0 and finish>? order by finish',t).map(x=>x.finish)
 while(free.length<n)free.push(t)
 while(free.length>n)free.shift()
 return all('select p.id,p.room,d.position '+waiting+' order by d.position').map((x,i)=>{
 free.sort((a,b)=>a-b)
 const eta=free[0];free[0]+=300000
 return {...x,position:i+1,eta}
 })
 }
 function mine(u){
 const t=clock(),waitingList=new Map(queue(t).map(x=>[x.id,x]))
 return {profile:one('select * from profiles where uid=?',u),notes:all('select * from notifications where uid=? order by id desc limit 100',u),items:all(entries+' where p.uid=? order by p.id desc',u).map(p=>({...p,queue:waitingList.get(p.id),high:top(p.room),bids:all('select amount,placed from auction_bids where pid=? order by id desc',p.id),payments:all('select * from auction_payments where pid=?',p.id),committed:!!one('select 1 from commitments where pid=? and expires>?',p.id,t)}))}
 }
 function report(d){
 ensure(/^\d{4}-\d\d(-\d\d)?$/.test(d),'Select a date.')
 return all(`select r.day,r.name,p.id,p.uid,a.kind,a.amount,a.status,a.verified,e.kind as display,ad.start,ad.finish from participants p join rooms r on r.id=p.room join auction_payments a on a.pid=p.id left join entitlements e on e.pid=p.id left join advertisements ad on ad.pid=p.id where r.day like ? order by p.id`,d+'%')
 }
 function dashboard(t){
 const today=date(t)
 return {cats:all('select * from categories where archived=0'),users:all('select u.id,u.email,f.blocked,f.review,f.approved from users u left join profiles f on u.id=f.uid'),entries:all(entries+' order by p.id desc'),payments:all('select a.*,f.created as flagged from auction_payments a left join refund_requests f on f.ref=a.ref order by a.created desc'),offers:all('select * from offers order by id desc'),queue:queue(t),log:all('select * from auction_log order by id desc limit 40'),today}
 }
 function control(path,d,u,t){
 ensure(admin(u),'Administrator access required.')
 if(path==='admin')return dashboard(t)
 if(path==='report')return report(d.date)
 if(path==='settings'){
 const {open,start,close,increment,extra,deadline,slots}=d
 ensure([open,start,close].every(v=>/^([01]\d|2[0-3]):[0-5]\d$/.test(v))&&open<=start&&start<close,'Check the IST schedule.')
 ensure(integer(increment,1,100000)&&integer(extra,0,300)&&integer(deadline,1,60)&&integer(slots,1,100),'Check the limits.')
 run('update marketplace_config set value=?',JSON.stringify({open,start,close,increment,extra,deadline,slots}))
 run('update rooms set opens=?,starts=?,ends=?,increment=?,extra=?,deadline=? where day=? and final=0 and not exists(select 1 from participants where room=rooms.id)',at(date(t),open),at(date(t),start),at(date(t),close),increment,extra,deadline,date(t))
 }else if(path==='category'){
 ensure(clean(d.name,45)&&integer(d.fee,1,100000),'Check name and fee.')
 const name=d.name.trim()
 ensure(!one('select id from categories where name=? and id<>?',name,d.id||0),'That name already exists.')
 if(d.id){
 ensure(one('select 1 from categories where id=?',d.id))
 run('update categories set name=?,fee=?,enabled=?,archived=? where id=?',name,d.fee,+!!d.enabled,+!!d.archive,d.id)
 run('update rooms set name=?,fee=?,paused=? where cat=? and day=? and final=0 and not exists(select 1 from participants where room=rooms.id)',name,d.fee,+(!d.enabled||!!d.archive),d.id,date(t))
 }else run('insert into categories(name,fee) values(?,?)',name,d.fee)
 provision(t)
 }else if(path==='pauseRoom'){
 const s=room(d.id);ensure(s&&!s.final&&s.ends>t,'Session has closed.')
 run('update rooms set paused=1-paused where id=?',d.id)
 }else if(path==='moderate'){
 const p=member(d.id)
 ensure(p&&!one('select 1 from advertisements where pid=?',d.id)&&!paid(d.id),'Paid or published entries are locked.')
 run('update participants set review=? where id=?',d.allow?'Approved':'Needs changes',d.id)
 notice(p.uid,d.allow?'Celebration approved.':'Please update the photograph or message.',t)
 }else if(path==='user'||path==='review'){
 ensure(integer(d.id,1,Number.MAX_SAFE_INTEGER),'Choose a user account.')
 ensure(d.id!==u||path==='review','Cannot block yourself.')
 ensure(one('select id from users where id=?',d.id))
 run('insert or ignore into profiles(uid) values(?)',d.id)
 if(path==='user'){
 run('update profiles set blocked=1-coalesce(blocked,0) where uid=?',d.id)
 run('delete from sessions where uid=?',d.id)
 }else run('update profiles set approved=1-approved where uid=?',d.id)
 }else if(path==='prioritize'){
 ensure(queue(t).some(x=>x.id===d.id),'Display already assigned.')
 run('update display_queue set position=(select min(position)-1 from display_queue) where pid=?',d.id)
 }else if(path==='refundReview'){
 const row=one("select * from auction_payments where ref=? and status='Paid'",d.ref)
 ensure(row,'Verified payment required.')
 run('insert or ignore into refund_requests values(?,?,?)',d.ref,u,t)
 }else throw Error('Unknown action')
 log(u,path,d,t);publish();return {}
 }
 db.exec('create table if not exists refund_requests(ref text primary key,actor integer,created integer)')
 function route(path,d,u){
 ensure(u&&!blocked(u),'Sign in required.')
 return tx(()=>{
 const t=clock()
 if(path==='latest')return one('select id,body from notifications where uid=? order by id desc limit 1',u)||{}
 if(path==='mine')return mine(u)
 if(path==='register')return register(d,u,t)
 if(path==='bid')return bid(d,u,t)
 if(path==='profile'){
 ensure(!d.mail,'Email delivery is paused in this preview.')
 ensure(clean(d.nickname,40)&&typeof d.review==='string'&&d.review.length<=300)
 if(d.review.trim())ensure(one('select 1 from participants p join advertisements a on a.pid=p.id where p.uid=?',u),'Reviews are available after your first display.')
 run('insert into profiles(uid,nickname,mail,review) values(?,?,?,?) on conflict(uid) do update set nickname=excluded.nickname,mail=excluded.mail,review=excluded.review,approved=0',u,d.nickname,+!!d.mail,d.review.trim()||null)
 publish();return {}
 }
 return control(path,d,u,t)
 })
 }
 function photo(pid,u){
 const t=clock(),p=member(pid)
 ensure(p&&(p.uid===u||admin(u)||one(displaySQL+' and a.pid=?',t,t,pid)),'Photo unavailable')
 return one('select image from artwork where pid=?',pid).image
 }
 return {tick,route,publicData,blocked,history,photo}
}
