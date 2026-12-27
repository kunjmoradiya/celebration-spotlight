import {attachMemoryRoutes} from './memory-http.mjs'
import {checkFile} from './memory.mjs'
import {marketplace} from './auction.mjs'
import {setup} from './bookings.mjs'
import {authentication,limiter,requireOK as check,securityHeaders} from './security.mjs'
const limit=limiter()
function syncAdmin(db){
 const email=process.env.ADMIN_EMAIL?.trim().toLowerCase()
 const uid=email&&db.prepare('select id from users where email=? and sub is not null').get(email)?.id
 const assigned=db.prepare("select v from booking_settings where k='admin'").get()?.v
 if(uid&&assigned!==String(uid)) db.prepare("insert or replace into booking_settings(k,v) values('admin',?)").run(String(uid))
 else if(!uid&&assigned)db.exec("delete from booking_settings where k='admin'")
}
export async function dispatch(db,origin,readOnly,req,res){
const site=new URL(origin),secure=true,demo=false
db.exec(`
 pragma trusted_schema=OFF; pragma secure_delete=ON; pragma busy_timeout=3000;
 create table if not exists users(id integer primary key,email text unique,password text,sub text unique);
 create table if not exists sessions(token text primary key,uid integer,expires integer);
 create table if not exists posts(id integer primary key,uid integer,title text,event text,day text,msg text,image text,oid text unique,paid integer default 0);
 create table if not exists bids(id integer primary key,uid integer,pid integer,amount integer);
`)
const q=s=>db.prepare(s)
const booking=setup(db,false,false)
const market=marketplace(db)
const memoryRequest=attachMemoryRoutes(db,origin,market.blocked)
const auth=authentication(db,market,origin)
const routes=new Set(['/google/start','/register','/login','/logout','/post','/bid'])
const group=(name,paths)=>paths.split(' ').forEach(p=>routes.add('/'+name+'/'+p))
group('auction','mine register bid profile latest admin report settings category pauseRoom moderate user review prioritize refundReview')
group('booking','mine reserve extend release order verify admin cancelExtension rates special block pause move refund')
group('memories','upload wall view access lock plans mine save delete code regenerate renew report admin package moderate')
const pages=new Set(['/market','/state','/callback'])
const visiblePosts='not exists(select 1 from profiles f where f.uid=posts.uid and f.blocked=1)'
const leading=()=>q('select amount,pid from bids join posts on posts.id=bids.pid where posts.paid=1 and '+visiblePosts+' order by amount desc limit 1').get()
syncAdmin(db)
market.tick()
async function readBody(req,max){
 check(Number(req.headers['content-length']||0)<=max,'Upload too large.',413)
 let size=0
 const parts=[]
 for await(const chunk of req){size+=chunk.length;check(size<=max,'Upload too large.',413);parts.push(chunk)}
 const d=JSON.parse(Buffer.concat(parts).toString())
 check(d&&typeof d==='object'&&!Array.isArray(d))
 return d
}
 securityHeaders(res,secure)
 const send=x=>{res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(x))}
 const redirect=location=>{res.writeHead(303,{location});res.end()}
 try{
  const ip=req.socket.remoteAddress
  limit('all:'+ip,650)
  check(req.headers.host?.toLowerCase()===site.host&&req.url.startsWith('/')&&!req.url.startsWith('//'),'Invalid host.',400)
  const url=new URL(req.url,site),p=url.pathname
  check(url.origin===origin,'Invalid origin.',403)
  const post=routes.has(p)
  const isMedia=/^\/memories\/media\/\d+\/\d+$/.test(p)
  check(post||pages.has(p)||isMedia||/^\/(art|image|history)\/\d+$/.test(p)||/^\/show\/[0-9a-f-]{36}\/\d+$/.test(p),'Not found.',404)
  if(post){
   check(req.method==='POST','Method not allowed.',405)
   check(req.headers.origin===origin&&(!req.headers['sec-fetch-site']||req.headers['sec-fetch-site']==='same-origin'),'Request origin rejected.',403)
   if(p!=='/memories/upload')check(req.headers['content-type']?.split(';')[0]==='application/json','JSON required.',415)
  }else check(req.method==='GET'||(isMedia&&req.method==='HEAD'),'Method not allowed.',405)
  if(readOnly&&p==='/memories/access')check(false,'Invalid access code. Please check your code and try again.')
  if(readOnly)check(['/market','/state','/memories/wall','/memories/plans','/memories/lock','/memories/access'].includes(p)||p.startsWith('/history/'),'Accounts and uploads require private storage. This preview is read-only.',503)
  if(p==='/market')return send(market.publicData())
  if(p.startsWith('/history/'))return send(market.history(+p.slice(9)))
  const ctx=auth.context(req,res),user=ctx.user,uid=user?.id
  if(p.startsWith('/memories/'))return await memoryRequest(p,req,res,uid,send,ctx.read)
  if(p==='/callback'){await ctx.action(p,url.searchParams);return redirect('/')}
  if(p==='/state'){
   const posts=q('select id,title,event,day,msg,paid,uid=? as mine from posts where (paid=1 or uid=?) and '+visiblePosts+' order by id desc').all(uid||0,uid||0)
   return send({readOnly,securityVersion:1,booking:booking.wall(uid),user,demo,google:!readOnly&&auth.oauthEnabled,pay:false,posts,bid:leading()})
  }
  if(!post){
   limit('photo:'+ip,180)
   let data
   if(p.startsWith('/art/'))data=market.photo(+p.slice(5),uid)
   if(p.startsWith('/show/')){
    const [,,ref,n]=p.split('/')
    data=booking.photo(ref,+n,uid)
   }
   if(p.startsWith('/image/')){
    const row=q('select image from posts where id=? and (paid=1 or uid=?) and '+visiblePosts).get(+p.slice(7),uid||0)
    if(row)data=Buffer.from(row.image,'base64')
   }
   check(data,'Not found.',404)
   res.setHeader('Content-Type','image/jpeg');return res.end(data)
  }
  const isAuth=['/register','/login','/logout','/google/start'].includes(p)
  if(!isAuth)check(uid,'Sign in first.',401)
  const large={'/booking/reserve':6800000,'/auction/register':1700000,'/post':3000000}[p]
  limit('write:'+ip+':'+(uid||0),110)
  if(large)limit('files:'+uid,15)
  const d=await readBody(req,large||(isAuth?4096:32768))
  if(isAuth)return send(await ctx.action(p,d))
  check(auth.context(req,res).user?.id===uid,'Sign in again.',401)
  if(p.startsWith('/auction/'))return send(market.route(p.slice(9),d,uid))
  if(p.startsWith('/booking/'))return send(await booking.route(p.slice(9),d,uid))
  if(p==='/post'){
   const {title,event,day,msg,image}=d
   check(d.consent===true,'Please consent to public display.')
   check([title,event,day,msg,image].every(x=>typeof x==='string'&&x.trim())&&title.length<=70&&event.length<=30&&msg.length<=350&&/^\d{4}-\d\d-\d\d$/.test(day)&&image.startsWith('/9j/')&&/^[A-Za-z0-9+/=]+$/.test(image))
   checkFile('image/jpeg',Buffer.from(image,'base64'))
   const id=q('insert into posts(uid,title,event,day,msg,image,paid) values(?,?,?,?,?,?,?)').run(uid,title,event,day,msg,image,+demo).lastInsertRowid
   return send({id})
  }
  if(p==='/bid'){
   const {id,amount}=d
   check(Number.isInteger(amount)&&amount<=100000&&amount>(leading()?.amount||0)&&q('select id from posts where id=? and uid=? and paid=1').get(id,uid),'Choose your published memory and increase the offer')
   q('insert into bids(uid,pid,amount) values(?,?,?)').run(uid,id,amount)
   return send({})
  }
  check(false,'Not found.',404)
 }catch(e){
  if(res.headersSent||res.destroyed){res.end();return}
  const expected=e.constructor===Error&&!e.code&&e.message.length<200
  res.statusCode=e.status||(expected?400:e instanceof SyntaxError?400:500)
  if(res.statusCode===429)res.setHeader('Retry-After','60')
  send({error:expected?e.message:'Request could not be processed.'})
 }
}
