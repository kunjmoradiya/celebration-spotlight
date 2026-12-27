import {createMemories,memoryKey} from './memory.mjs'
const maxBytes=4*1048576
const usage=new Map(),counts=new Map(),uploading=new Set()
setInterval(()=>{counts.clear();usage.clear()},60000).unref()
function check(condition,reason='Invalid memory request.'){
 if(!condition)throw Error(reason)
}
async function read(req,limit){
 check(Number(req.headers['content-length']||0)<=limit,'Upload is too large.')
 let bytes=0
 const parts=[]
 for await(const chunk of req){
  bytes+=chunk.length
  check(bytes<=limit,'Upload is too large.')
  parts.push(chunk)
 }
 return Buffer.concat(parts)
}
export function attachMemoryRoutes(db,origin,blocked){
 const m=createMemories(db,{key:memoryKey(),blocked,admin:uid=>db.prepare("select v from booking_settings where k='admin'").get()?.v===String(uid)})
 const secure=origin.startsWith('https:')
 return async function handle(p,req,res,uid,send,readCookie){
  const ip=req.socket.remoteAddress
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive, nosnippet')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Cache-Control','private, no-store, max-age=0')
  const ctx={uid,ip,charge:bytes=>{
    const total=(usage.get(ip)||0)+bytes
    if(total>1024*1048576)throw Object.assign(Error('Media limit reached. Please wait.'),{status:429})
    usage.set(ip,total)
  },grant:readCookie('memory_access'),setGrant:value=>res.setHeader('Set-Cookie','memory_access='+value+'; HttpOnly; SameSite=Strict; Path=/memories/; Max-Age='+(value?1800:0)+(secure?'; Secure':''))}
  const file=p.match(/^\/memories\/media\/(\d+)\/(\d+)$/)
  if(file){
   check(req.method==='GET'||req.method==='HEAD')
   check(!req.headers['sec-fetch-site']||['same-origin','none'].includes(req.headers['sec-fetch-site']))
   try{
    const {data,type}=m.media(+file[1],+file[2],ctx)
    res.setHeader('Content-Type',type)
    res.setHeader('Content-Security-Policy',"default-src 'none'; sandbox")
    res.setHeader('Accept-Ranges','bytes')
    let start=0,end=data.length-1
    if(req.headers.range){
     const match=req.headers.range.match(/^bytes=(\d*)-(\d*)$/)
     if(match&&match[1]){start=Number(match[1]);if(match[2])end=Math.min(+match[2],end)}
     else if(match&&match[2])start=Math.max(0,data.length-Number(match[2]))
     else start=data.length
     if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+data.length});return res.end()}
     res.statusCode=206;res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+data.length)
    }
    res.setHeader('Content-Length',end-start+1)
    return res.end(req.method==='HEAD'?undefined:data.subarray(start,end+1))
   }catch(e){res.writeHead(e.status===429?429:404);return res.end()}
  }
  check(req.method==='POST'&&req.headers.origin===origin)
  const path=p.slice('/memories/'.length)
  const rateKey=ip+'-'+(uid||0)+'-'+(path==='upload'?'upload':'rpc')
  counts.set(rateKey,(counts.get(rateKey)||0)+1)
  check(counts.get(rateKey)<=(path==='upload'?45:150),'Please wait a minute.')
  if(path==='upload'){
   check(uid,'Sign in to upload.')
   check(!uploading.has(uid)&&uploading.size<2,'Another upload is running. Try again shortly.')
   uploading.add(uid)
   try{return send(m.upload(uid,req.headers['content-type'],await read(req,maxBytes)))}
   finally{uploading.delete(uid)}
  }
  check(req.headers['content-type']==='application/json')
  const d=JSON.parse((await read(req,65536)).toString())
  check(d&&typeof d==='object'&&!Array.isArray(d))
  return send(m.route(path,d,ctx))
 }
}
