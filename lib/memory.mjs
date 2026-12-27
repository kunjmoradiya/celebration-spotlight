import {randomBytes,randomUUID,createHash,createCipheriv,createDecipheriv} from 'node:crypto'

const DAY=86400000,MB=1048576,grantTTL=30*60000
const categories=['Birthday','Anniversary','Wedding','Graduation','Achievement','Family','Friendship','Special Life Moments']
const badCode='Invalid access code. Please check your code and try again.'
const unavailable='This memory is unavailable.'
const ok=(v,m='Check the information and try again.')=>{if(!v)throw Error(m)}
const int=(x,min,max)=>Number.isSafeInteger(x)&&x>=min&&x<=max
const nonce=()=>randomBytes(24).toString('base64url')
const hash=s=>createHash('sha256').update(s).digest('hex')
const txt=(s,n)=>typeof s==='string'&&s.trim().length>0&&s.length<=n
const publicLimits={photos:8,videos:1,mb:12}
export function memoryKey(){
 const key=process.env.MEMORY_KEY?Buffer.from(process.env.MEMORY_KEY,'base64'):randomBytes(32)
 ok(key.length===32,'Invalid memory encryption key.')
 return key
}
export function checkFile(type,b){
 ok(Buffer.isBuffer(b)&&b.length>=32&&b.length<=100*MB,'File size is outside the supported range.')
 if(type==='image/jpeg'){
  ok(b.readUInt16BE()===0xffd8&&b.readUInt16BE(b.length-2)===0xffd9,'Invalid JPEG.')
  let i=2,frame=false
  while(i+4<b.length){
   ok(b[i++]===255,'Invalid JPEG segment.')
   const tag=b[i++],length=b.readUInt16BE(i)
   ok(length>=2&&i+length<=b.length,'Invalid JPEG length.')
   if([192,193,194].includes(tag)){
    ok(length>=8&&int(b.readUInt16BE(i+3),1,8192)&&int(b.readUInt16BE(i+5),1,8192),'Image dimensions are too large.')
    frame=true
   }
   if(tag===218&&frame)return
   i+=length
  }
  throw Error('Unsupported JPEG.')
 }
 if(type==='video/mp4'){
  let video=false,media=false,i=0
  while(i+8<=b.length){
   const tag=b.toString('latin1',i+4,i+8)
   if(!i)ok(tag==='ftyp','Invalid MP4.')
   let size=b.readUInt32BE(i)
   if(size===0)size=b.length-i
   if(size===1){ok(i+16<=b.length);size=Number(b.readBigUInt64BE(i+8))}
   ok(size>=8&&i+size<=b.length,'Invalid MP4 length.')
   if(tag==='moov'&&b.subarray(i,i+size).includes('vide'))video=true
   if(tag==='mdat')media=true
   i+=size
  }
  ok(media&&video&&i===b.length,'Upload an MP4 containing a video track.');return
 }
 ok(type==='video/webm'&&b.readUInt32BE()===0x1a45dfa3&&b.subarray(0,128).includes('webm')&&b.includes(Buffer.from([0x18,0x53,0x80,0x67]))&&/V_(VP8|VP9|AV1)/.test(b.subarray(0,MB).toString('latin1')),'Use JPEG, MP4 or WebM media.')
}
export function createMemories(db,{key,clock=Date.now,admin=()=>false,blocked=()=>false}){
 ok(key?.length===32)
 const one=(s,...p)=>db.prepare(s).get(...p),all=(s,...p)=>db.prepare(s).all(...p),run=(s,...p)=>db.prepare(s).run(...p)
 function tx(fn){
  db.exec('begin immediate')
  try{const v=fn();db.exec('commit');return v}catch(e){db.exec('rollback');throw e}
 }
 function seal(data,label){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(Buffer.from(label))
  const payload=Buffer.concat([cipher.update(data),cipher.final()])
  return Buffer.concat([iv,cipher.getAuthTag(),payload])
 }
 function open(bytes,label){
  const b=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  const d=createDecipheriv('aes-256-gcm',key,b.subarray(0,12))
  d.setAAD(Buffer.from(label));d.setAuthTag(b.subarray(12,28))
  return Buffer.concat([d.update(b.subarray(28)),d.final()])
 }
 db.exec(`
 pragma secure_delete=ON;
 create table if not exists memory_meta(checkval blob);
 create table if not exists memory_packages(id integer primary key,name text,price integer,days integer,mb integer,photos integer,videos integer,renewable integer,enabled integer);
 insert or ignore into memory_packages values(1,'Keepsake',149,365,10,8,1,1,1),(2,'Family album',399,1095,16,30,5,1,1);
 create table if not exists memories(id integer primary key autoincrement,uid integer not null,privacy text not null,details blob,created integer,updated integer,consented integer,hidden integer default 0,plan text,expires integer,code_hash text unique,code_box blob,version integer default 1);
 create index if not exists memory_uid on memories(uid,id);
 create table if not exists public_memory_index(id integer primary key,category text,searchable text);
 create index if not exists memory_filter on public_memory_index(category,id);
 create table if not exists memory_files(token text primary key,uid integer,mid integer,n integer,type text,bytes integer,created integer,data blob,unique(mid,n));
 create index if not exists staged_media on memory_files(uid,mid,created);
 create table if not exists memory_grants(digest text primary key,mid integer,expires integer);
 create index if not exists grant_memory on memory_grants(mid);
 create table if not exists memory_payments(reference text primary key,uid integer,mid integer,amount integer,plan text,kind text,created integer,status text,paymentId text unique,paidAt integer);
 create index if not exists memory_orders on memory_payments(mid,status);
 create table if not exists memory_reports(mid integer,uid integer,reason text,created integer,primary key(mid,uid));
 create table if not exists memory_attempts(source text primary key,hits integer,untilTime integer);
 `)
 const meta=one('select checkval from memory_meta')
 if(!meta)run('insert into memory_meta values(?)',seal('spotlight','memory-key'))
 else ok(open(meta.checkval,'memory-key').toString()==='spotlight','Incorrect memory key.')
 const packages=()=>all('select * from memory_packages order by price')
 const get=id=>one('select * from memories where id=?',id)
 const owned=(id,uid)=>{const m=get(id);ok(uid&&m?.uid===uid,unavailable);return m}
 const active=m=>m.privacy==='private'&&m.expires>clock()&&!!m.code_hash
 const info=m=>JSON.parse(open(m.details,'story:'+m.id).toString())
 const notice=(u,text)=>run('insert into notifications(uid,body,created) values(?,?,?)',u,text,clock())
 function invalidate(id){
  run('delete from memory_grants where mid=?',id)
  run('update memories set code_hash=null,code_box=null where id=?',id)
 }
 function rotate(id){
  const code=nonce()
  invalidate(id)
  run('update memories set code_hash=?,code_box=? where id=?',hash(code),seal(code,'code:'+id),id)
  return code
 }
 function viewable(id,ctx){
  const m=get(id)
  if(m&&!blocked(m.uid)&&(m.uid===ctx.uid||(m.privacy==='public'&&!m.hidden)||(active(m)&&ctx.grant&&one('select 1 from memory_grants where digest=? and mid=? and expires>?',hash(ctx.grant),id,clock()))))return m
  throw Error(unavailable)
 }
 const item=(m,uid)=>({
  id:m.id,...info(m),privacy:m.privacy,mine:m.uid===uid,
  media:all('select n,type,bytes from memory_files where mid=? order by n',m.id),
  ...(m.uid===uid?{version:m.version,expires:m.expires,plan:JSON.parse(m.plan),active:active(m),hidden:!!m.hidden,status:m.privacy==='public'?(m.hidden?'Hidden':'Published'):active(m)?'Active':m.expires&&m.expires<=clock()?'Expired':'Awaiting payment'}:{})
 })
 function clean(){
  run('delete from memory_files where mid is null and created<?',clock()-hour)
  run('delete from memory_grants where expires<=?',clock())
  run('delete from memory_attempts where untilTime<=?',clock())
  run('update memories set code_hash=null,code_box=null where expires<=? and code_hash is not null',clock())
 }
 const hour=3600000
 clean()
 function upload(uid,type,data){
  ok(uid,'Sign in to add media.');checkFile(type,data)
  ok((one('select sum(bytes) b from memory_files where uid=? and mid is null',uid).b||0)+data.length<=120*MB,'Temporary storage is full. Try again in an hour.')
  ok((one('select sum(bytes) b from memory_files where uid=?',uid).b||0)+data.length<=1024*MB,'Account storage limit reached.')
  const token=nonce()
  run('insert into memory_files(token,uid,type,bytes,created,data) values(?,?,?,?,?,?)',token,uid,type,data.length,clock(),seal(data,'file:'+token))
  return {token}
 }
 function media(id,n,ctx){
  viewable(id,ctx)
  if(ctx.charge){
   const size=one('select bytes from memory_files where mid=? and n=?',id,n)
   ok(size,unavailable);ctx.charge(size.bytes)
  }
  const file=one('select token,type,data from memory_files where mid=? and n=?',id,n)
  ok(file,unavailable)
  return {type:file.type,data:open(file.data,'file:'+file.token)}
 }
 function wall(d,uid){
  const search=String(d.search||'').trim().slice(0,120).toLowerCase(),category=categories.includes(d.category)?d.category:''
  const verifiedIndex=one("select 1 from sqlite_master where type='table' and name='profiles'") ? " and not exists(select 1 from profiles p join memories m on p.uid=m.uid where m.id=public_memory_index.id and p.blocked=1)" : ""
  const clause=" from public_memory_index where (?='' or category=?) and instr(searchable,?)>0"+verifiedIndex
  const args=[category,category,search],total=one('select count(*) n'+clause,...args).n
  const pages=Math.max(1,Math.ceil(total/9)),page=Math.min(pages,int(d.page,1,1e7)?d.page:1)
  const rows=all("select * from memories where privacy='public' and hidden=0 and id in (select id"+clause+' order by id desc limit 9 offset ?) order by id desc',...args,(page-1)*9)
  return {items:rows.map(m=>item(m,uid)),page,pages,total}
 }
 function order(m,plan,kind){
  const reference=randomUUID()
  run("insert into memory_payments(reference,uid,mid,amount,plan,kind,created,status) values(?,?,?,?,?,?,?,'Pending')",reference,m.uid,m.id,plan.price,JSON.stringify(plan),kind,clock())
  return {reference,amount:plan.price}
 }
 // Only a trusted server-side payment verifier may call this. No client route maps to it.
 function settle({reference,amountPaise,currency,paymentId}){
  return tx(()=>{
   const p=one('select * from memory_payments where reference=?',reference)
   ok(p&&currency==='INR'&&p.amount*100===amountPaise&&txt(paymentId,200),'Receipt mismatch.')
   if(p.status==='Paid'&&p.paymentId===paymentId)return {id:p.mid}
   ok(p.status==='Pending'&&!one('select 1 from memory_payments where paymentId=?',paymentId),'Duplicate or closed order.')
   const m=owned(p.mid,p.uid),plan=JSON.parse(p.plan)
   ok(m.privacy==='private'&&m.plan===p.plan,'Package changed.')
   const now=clock(),expires=Math.max(now,m.expires||0)+plan.days*DAY
   run("update memory_payments set status='Paid',paymentId=?,paidAt=? where reference=?",paymentId,now,reference)
   run('update memories set expires=?,version=version+1 where id=?',expires,p.mid)
   if(!active(m))rotate(m.id)
   notice(m.uid,'Private memory payment verified. Your code is in My memories.')
   return {id:m.id}
  })
 }
 function save(d,uid){
  const old=d.id?owned(d.id,uid):null,now=clock()
  if(old&&d.version!=null)ok(old.version===d.version,'This memory has changed. Please reopen it.')
  const {privacy,title,person,owner,day,story,category}=d
  ok(privacy==='private'||privacy==='public','Choose public or private.')
  ok(privacy!=='public'||d.consent===true,'Explicit consent is required to publish.')
  ok(txt(title,100)&&txt(person,80)&&txt(owner,80)&&txt(story,6000)&&categories.includes(category),'Complete all memory details.')
  ok(typeof day==='string'&&/^\d{4}-\d\d-\d\d$/.test(day)&&Number.isFinite(Date.parse(day))&&new Date(day).toISOString().slice(0,10)===day,'Choose a valid date.')
  const prior=old&&JSON.parse(old.plan)
  let plan=null
  if(privacy==='private'){
   plan=prior?.id===d.packageId?prior:one('select * from memory_packages where id=? and enabled=1',d.packageId)
   ok(plan,'Choose an available private package.')
   if(old?.expires>now)ok(plan.id===prior?.id,'Keep the paid package until it expires.')
  }
  const limits=plan||publicLimits
  let files
  if(d.media!==undefined){
   ok(Array.isArray(d.media)&&d.media.length>=1&&d.media.length<=35,'Select at least one photo.')
   files=d.media.map(v=>{
    const row=Number.isInteger(v)&&old?one('select token,type,bytes from memory_files where mid=? and n=?',old.id,v):
      typeof v==='string'&&one('select token,type,bytes from memory_files where token=? and uid=? and mid is null and created>?',v,uid,now-hour)
    ok(row,'Upload unavailable. Choose the file again.');return row
   })
  }else files=old?all('select token,type,bytes from memory_files where mid=? order by n',old.id):[]
  const pictures=files.filter(f=>f.type==='image/jpeg').length
  ok(new Set(files.map(f=>f.token)).size===files.length&&pictures>=1&&pictures<=limits.photos&&files.length-pictures<=limits.videos,'Check photo and video limits. Include at least one photo.')
  ok(files.reduce((n,f)=>n+f.bytes,0)<=limits.mb*MB,'Media exceeds the package storage limit.')
  const id=old?.id||run('insert into memories(uid,privacy,created) values(?,?,?)',uid,privacy,now).lastInsertRowid
  const details={title,person,owner,day,story,category}
  run('delete from public_memory_index where id=?',id)
  if(privacy==='public'&&!old?.hidden)run('insert into public_memory_index values(?,?,?)',id,category,Object.values(details).join(' ').toLowerCase())
  if(privacy==='private')run('delete from memory_reports where mid=?',id)
  const changed=old?.privacy!==privacy||prior?.id!==plan?.id
  if(changed){
   invalidate(id)
   run("update memory_payments set status='Cancelled' where mid=? and status='Pending'",id)
  }
  run('update memories set details=?,privacy=?,consented=?,plan=?,updated=?,version=version+1 where id=?',seal(JSON.stringify(details),'story:'+id),privacy,privacy==='public'?now:null,JSON.stringify(plan||((old?.expires>now)?prior:null)),now,id)
  if(d.media!==undefined){
   run('update memory_files set n=-n-1 where mid=?',id)
   files.sort((a,b)=>Number(b.type==='image/jpeg')-Number(a.type==='image/jpeg')).forEach((f,n)=>run('update memory_files set mid=?,n=? where token=?',id,n,f.token))
   run('delete from memory_files where mid=? and n<0',id)
  }
  const current=get(id)
  if(privacy==='private'&&changed){
   if(current.expires>now)rotate(id)
   else order(current,plan,'Creation')
  }
  notice(uid,privacy==='public'?'Memory saved. Manage visibility in My memories.':active(get(id))?'Private memory updated.':'Private draft saved. No code is active.')
  return {id}
 }
 function access(code,ctx){
  const source=hash(ctx.ip||'local'),now=clock()
  run('insert into memory_attempts values(?,1,?) on conflict(source) do update set hits=case when untilTime<=? then 1 else hits+1 end,untilTime=case when untilTime<=? then excluded.untilTime else untilTime end',source,now+60000,now,now)
  ok(one('select hits from memory_attempts where source=?',source).hits<=8,'Too many attempts. Try again in one minute.')
  ok(typeof code==='string'&&code.length<=100,badCode)
  const m=one("select * from memories where privacy='private' and code_hash=? and expires>?",hash(code.trim()),now)
  ok(m&&!blocked(m.uid),badCode)
  const secret=nonce(),grantExpires=Math.min(now+grantTTL,m.expires)
  if(ctx.grant)run('delete from memory_grants where digest=?',hash(ctx.grant))
  run('insert into memory_grants values(?,?,?)',hash(secret),m.id,grantExpires)
  ctx.setGrant(secret)
  return {...item(m,ctx.uid),grantExpires}
 }
 function management(){
  const stats=one(`select count(*) filter(where privacy='public') as public,count(*) filter(where privacy='private') as private,
   count(*) filter(where privacy='private' and expires>? and code_hash is not null) as active,
   count(*) filter(where privacy='private' and expires<=?) as expired from memories`,clock(),clock())
  Object.assign(stats,one("select count(distinct mid) paid,coalesce(sum(amount),0) revenue from memory_payments where status='Paid'"))
  stats.bytes=one('select coalesce(sum(bytes),0) n from memory_files where mid is not null').n
  const reports=all(`select m.id,m.details,m.hidden,count(r.uid) as count,group_concat(r.reason,' · ') reason
    from memories m left join memory_reports r on m.id=r.mid where m.privacy='public' and (r.mid is not null or m.hidden=1) group by m.id`)
    .map(m=>({id:m.id,title:info(m).title,reason:m.reason||'Hidden by moderator',hidden:!!m.hidden,count:m.count}))
  stats.reported=reports.filter(r=>r.count>0).length
  return {stats,reports,packages:packages()}
 }
 function route(path,d,ctx){
  const {uid}=ctx
  if(path==='wall')return wall(d,uid)
  if(path==='view')return item(viewable(d.id,ctx),uid)
  if(path==='access')return access(d.code,ctx)
  if(path==='lock'){
   if(ctx.grant)run('delete from memory_grants where digest=?',hash(ctx.grant))
   ctx.setGrant('');return {}
  }
  if(path==='plans')return {packages:packages().filter(x=>x.enabled),publicLimits}
  ok(uid,'Sign in first.')
  return tx(()=>{
   if(path==='save')return save(d,uid)
   if(path==='mine')return {items:all('select * from memories where uid=? order by updated desc',uid).map(m=>item(m,uid)),payments:all('select reference,amount,kind,mid,status,created,paidAt from memory_payments where uid=? order by created desc',uid)}
   if(path==='delete'){
    const m=owned(d.id,uid)
    invalidate(m.id)
    run('delete from public_memory_index where id=?',m.id)
    run('delete from memory_reports where mid=?',m.id)
    run('delete from memory_files where mid=?',m.id)
    run("delete from memory_payments where mid=? and status<>'Paid'",m.id)
    run('delete from memories where id=?',m.id)
    notice(uid,'Memory deleted from active storage.')
    return {}
   }
   if(path==='code'||path==='regenerate'){
    const m=owned(d.id,uid)
    ok(active(m),'An active paid memory is required.')
    if(path==='code')return {code:open(m.code_box,'code:'+m.id).toString()}
    notice(uid,'Private access code replaced. Previous guest access has been revoked.')
    return {code:rotate(m.id)}
   }
   if(path==='renew'){
    const m=owned(d.id,uid),plan=JSON.parse(m.plan)
    ok(m.privacy==='private'&&m.expires&&plan?.renewable,'Renewal is unavailable.')
    ok(!one("select 1 from memory_payments where mid=? and status='Pending'",m.id),'Renewal is already pending.')
    return order(m,plan,'Renewal')
   }
   if(path==='report'){
    const m=get(d.id)
    ok(m?.privacy==='public'&&!m.hidden&&m.uid!==uid&&txt(d.reason,500),'Select a public memory and add a reason.')
    run('insert or replace into memory_reports values(?,?,?,?)',m.id,uid,d.reason,clock())
    return {}
   }
   ok(admin(uid),'Administrator access required.')
   if(path==='admin')return management()
   if(path==='package'){
    const {id,name,price,days,mb,photos,videos,renewable,enabled}=d
    ok(txt(name,50)&&int(price,1,100000)&&int(days,1,3650)&&int(mb,1,16)&&int(photos,1,30)&&int(videos,0,5),'Check the package limits.')
    const data=[name.trim(),price,days,mb,photos,videos,+!!renewable,+!!enabled]
    if(id)ok(run('update memory_packages set name=?,price=?,days=?,mb=?,photos=?,videos=?,renewable=?,enabled=? where id=?',...data,id).changes)
    else run('insert into memory_packages(name,price,days,mb,photos,videos,renewable,enabled) values(?,?,?,?,?,?,?,?)',...data)
    return {}
   }
   if(path==='moderate'){
    const m=get(d.id)
    ok(m?.privacy==='public'&&['hide','restore','dismiss'].includes(d.action)&&
      (m.hidden||one('select 1 from memory_reports where mid=?',d.id)),unavailable)
    if(d.action==='hide'){
     run('delete from public_memory_index where id=?',m.id)
     run('update memories set hidden=1 where id=?',m.id)
     notice(m.uid,'A reported public memory was hidden from the wall.')
    }else{
     if(d.action==='restore'){
      const details=info(m)
      run('update memories set hidden=0 where id=?',m.id)
      run('insert or replace into public_memory_index values(?,?,?)',m.id,details.category,Object.values(details).join(' ').toLowerCase())
      notice(m.uid,'Your public memory is visible on the wall again.')
     }
     run('delete from memory_reports where mid=?',m.id)
    }
    return {}
   }
   throw Error('Unknown memory operation.')
  })
 }
 return {upload,route,media,settle,clean}
}
