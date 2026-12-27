import {createHash,randomBytes,scrypt,timingSafeEqual} from 'node:crypto'
import {promisify} from 'node:util'
const derive=promisify(scrypt)
const token=()=>randomBytes(32).toString('hex')
const digest=s=>createHash('sha256').update(s).digest('hex')
const sid=t=>'s2:'+digest(t)
export const termsVersion='1.0'
export function requireOK(v,message='Invalid request.',status=400){
 if(!v)throw Object.assign(new Error(message),{status})
}
export function securityHeaders(res,secure){
 const nonce=randomBytes(18).toString('base64')
 const policy=["default-src 'none'","base-uri 'none'","object-src 'none'","frame-ancestors 'none'","form-action 'self'","connect-src 'self'","font-src 'self'","style-src 'self' 'unsafe-inline'","img-src 'self' blob: data:","media-src 'self' blob:","script-src 'self' 'nonce-"+nonce+"'","script-src-attr 'none'"]
 res.setHeader('Content-Security-Policy',policy.join('; '))
 res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=()')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('Cross-Origin-Opener-Policy','same-origin')
 res.setHeader('Cross-Origin-Resource-Policy','same-origin')
 res.setHeader('Cache-Control','private, no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('X-Frame-Options','DENY')
 if(secure)res.setHeader('Strict-Transport-Security','max-age=31536000')
 return nonce
}
export function limiter(){
 const buckets=new Map()
 setInterval(()=>{for(const [key,v] of buckets)if(v.until<=Date.now())buckets.delete(key)},60000).unref()
 return (key,n,ms=60000)=>{
  let b=buckets.get(key)
  if(!b||Date.now()>=b.until){
   requireOK(b||buckets.size<10000,'Server busy. Try again later.',429)
   b={until:Date.now()+ms,used:0};buckets.set(key,b)
  }
  requireOK(++b.used<=n,'Too many requests. Try again later.',429)
 }
}
const authLimit=limiter()
let pending=0
export function authentication(db,market,origin){
 const secure=origin.startsWith('https:'),sessionName=secure?'__Host-sid':'sid',oauthName=secure?'__Host-oauth':'oauth'
 const g=process.env.GOOGLE_ID,s=process.env.GOOGLE_SECRET
 const redirect_uri=origin+'/callback'
 const q=sql=>db.prepare(sql)
 const limit=authLimit
 db.exec(`
 create table if not exists policy_acceptance(uid integer,version text,first_accepted integer,last_accepted integer,primary key(uid,version));
 create index if not exists session_user on sessions(uid,expires);
 delete from sessions where token not like 's2:%';
 create table if not exists oauth_requests(state text primary key,expires integer);
 `)
  q('delete from sessions where expires<=?').run(Date.now())
  q('delete from oauth_requests where expires<=?').run(Date.now())
 const oauthEnabled=!!(g&&s)
 const googleFetch=async(url,options)=>{
  const response=await fetch(url,{...options,redirect:'error',signal:AbortSignal.timeout(10000)})
  requireOK(response.ok,'Google could not verify your account. Restart sign-in.',401)
  return response.json()
 }
 function context(req,res){
  const read=n=>req.headers.cookie?.split(/;\s*/).find(x=>x.startsWith(n+'='))?.slice(n.length+1)||''
  function cookie(name,value,ttl,path='/',same='Lax'){
   res.appendHeader('Set-Cookie',name+'='+value+'; HttpOnly; SameSite='+same+'; Path='+path+'; Max-Age='+ttl+(secure?'; Secure':''))
  }
  const current=sid(read(sessionName))
  const user=q('select u.id,u.email from users u join sessions a on a.uid=u.id join policy_acceptance t on t.uid=u.id where a.token=? and a.expires>? and t.version=?').get(current,Date.now(),termsVersion)
  if(user&&market.blocked(user.id)){
   q('delete from sessions where uid=?').run(user.id)
   cookie(sessionName,'',0)
   requireOK(false,'Account suspended.',403)
  }
  function revoke(){
   q('delete from sessions where token=?').run(current)
   if(read('memory_access'))q('delete from memory_grants where digest=?').run(digest(read('memory_access')))
   cookie('memory_access','',0,'/memories/','Strict')
  }
  function login(id){
   requireOK(!market.blocked(id),'Account suspended.',403)
   const now=Date.now(),t=token()
   revoke()
   q('insert into policy_acceptance values(?,?,?,?) on conflict(uid,version) do update set last_accepted=excluded.last_accepted').run(id,termsVersion,now,now)
   q('delete from sessions where uid=? and token not in (select token from sessions where uid=? order by expires desc limit 4)').run(id,id)
   q('insert into sessions values(?,?,?)').run(sid(t),id,now+86400000)
   cookie(sessionName,t,86400)
   return {}
  }
  async function action(path,data){
   const ip=req.socket.remoteAddress
   if(path==='/logout'){
    revoke();cookie(sessionName,'',0);cookie(oauthName,'',0)
    return {}
   }
   limit('auth:'+ip,18)
   if(path==='/callback'){
    requireOK(oauthEnabled,'Google sign-in unavailable.',403)
    const state=read(oauthName)
    cookie(oauthName,'',0)
    requireOK(state&&state===data.get('state')&&q('delete from oauth_requests where state=? and expires>?').run(digest(state),Date.now()).changes===1,'Please restart Google sign-in.',401)
    const code=data.get('code')
    requireOK(code&&code.length<4096,'Google sign-in cancelled.')
    const a=await googleFetch('https://oauth2.googleapis.com/token',{method:'POST',body:new URLSearchParams({client_id:g,client_secret:s,redirect_uri,grant_type:'authorization_code',code})})
    requireOK(typeof a.access_token==='string'&&a.access_token.length,'Google sign-in failed.',401)
    const u=await googleFetch('https://openidconnect.googleapis.com/v1/userinfo',{headers:{Authorization:'Bearer '+a.access_token}})
    requireOK(u.email_verified===true&&typeof u.sub==='string'&&u.sub&&typeof u.email==='string'&&u.email.length<=254,'Verified email required.',401)
    q('insert or ignore into users(email,sub) values(?,?)').run(u.email.toLowerCase(),u.sub)
    const account=q('select id from users where sub=?').get(u.sub)
    requireOK(account,'Use the original method for this account.',401)
    return login(account.id)
   }
   requireOK(data.terms==='yes','Please confirm age, terms and privacy before signing in.')
   if(path==='/google/start'){
    requireOK(oauthEnabled,'Google sign-in is not configured.',403)
    const state=token()
    q('insert into oauth_requests values(?,?)').run(digest(state),Date.now()+600000)
    cookie(oauthName,state,600)
    return {url:'https://accounts.google.com/o/oauth2/v2/auth?'+new URLSearchParams({client_id:g,redirect_uri,response_type:'code',scope:'openid email',state})}
   }
   const email=typeof data.email==='string'?data.email.trim().toLowerCase():''
   const {password}=data,register=path==='/register'
   requireOK(email.length<=254&&/^[^@\s]+@[^@\s]+\.\S+$/.test(email)&&typeof password==='string'&&password.length>=(register?15:10)&&password.length<=128,'Check your email or password length.')
   if(register&&email===process.env.ADMIN_EMAIL?.trim().toLowerCase())requireOK(false,'Please use Google sign-in for this address.')
   limit('user:'+digest(email),8,300000)
   requireOK(pending<2,'Sign-in is busy. Please wait a moment.',429)
   const account=q('select * from users where email=?').get(email)
   const old=account?.password?.split(':')||[]
   const modern=old[0]==='v2',salt=register?token():old[modern?1:0]||token()
   const cost=register||modern||!old.length?131072:65536
   pending++
   try{
    const hash=await derive(password,salt,64,{N:cost,maxmem:192*1024*1024})
    if(register){
     requireOK(!account,'Unable to create the account. If already registered, sign in.')
     const result=q('insert or ignore into users(email,password) values(?,?)').run(email,'v2:'+salt+':'+hash.toString('hex'))
     requireOK(result.changes===1,'Unable to create account.')
     return login(result.lastInsertRowid)
    }
    const expected=Buffer.from(old.at(-1)||'','hex')
    requireOK(expected.length===hash.length&&timingSafeEqual(hash,expected),'Incorrect credentials.',401)
    if(!modern){
     const upgraded=await derive(password,salt,64,{N:131072,maxmem:192*1024*1024})
     q('update users set password=? where id=? and password=?').run('v2:'+salt+':'+upgraded.toString('hex'),account.id,account.password)
    }
    return login(account.id)
   }finally{pending--}
  }
  return {action,user,read}
 }
 return {context,oauthEnabled}
}
