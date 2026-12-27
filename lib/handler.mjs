import {readFileSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {randomBytes,createCipheriv,createDecipheriv,hkdfSync} from 'node:crypto'
import {dispatch} from './dispatch.mjs'
import {securityHeaders,limiter} from './security.mjs'

const limit=limiter()
const path='spotlight/preview-v1.bin'
const snapshotLimit=32*1024*1024
const requestLimit=4*1024*1024
const pages=new Set(['/','/policies','/policies.html','/private-memory'])
const header=Buffer.from('SPOT1')
const getKey=()=>{
  const value=process.env.MEMORY_KEY
  const bytes=Buffer.from(value,'base64')
  if(bytes.length!==32||bytes.toString('base64')!==value)throw Error('Configuration error')
  return hkdfSync('sha256',bytes,header,Buffer.from(path),32)
}
function seal(bytes,key){
  const iv=randomBytes(12)
  const cipher=createCipheriv('aes-256-gcm',key,iv)
  cipher.setAAD(header)
  const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()])
  return Buffer.concat([header,iv,cipher.getAuthTag(),encrypted])
}
function open(bytes,key){
  if(!bytes.subarray(0,5).equals(header)||bytes.length>snapshotLimit+33)throw Error('Storage error')
  const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(5,17))
  cipher.setAAD(header)
  cipher.setAuthTag(bytes.subarray(17,33))
  return Buffer.concat([cipher.update(bytes.subarray(33)),cipher.final()])
}

// Adapt the original Node router. Hold all headers, including login cookies,
// until the encrypted state has been committed successfully.
function output(){
  const headers=new Headers()
  let payload=null
  return {
    statusCode:200,headersSent:false,
    setHeader(name,value){headers.set(name,String(value))},
    appendHeader(name,value){headers.append(name,String(value))},
    writeHead(status,extra={}){this.statusCode=status;for(const [k,v] of Object.entries(extra))this.setHeader(k,v)},
    end(value){payload=value??null;this.headersSent=true},
    response(){return new Response(payload,{status:this.statusCode,headers})}
  }
}
function fail(status,error){
  const res=output()
  securityHeaders(res,true)
  res.setHeader('Content-Type','application/json; charset=utf-8')
  res.setHeader('X-Robots-Tag','noindex')
  if(status===429)res.setHeader('Retry-After',60)
  res.statusCode=status
  res.end(JSON.stringify({error}))
  return res.response()
}
function page(p,method){
  if(!['GET','HEAD'].includes(method))return fail(405,'Method not allowed.')
  const res=output()
  const nonce=securityHeaders(res,true)
  res.setHeader('X-Robots-Tag','noindex, nofollow, noarchive, nosnippet')
  res.setHeader('Content-Type','text/html; charset=utf-8')
  const file=p.startsWith('/policies')?'policies.html':'index.html'
  const html=readFileSync(join(process.cwd(),'lib',file),'utf8')
  res.end(method==='HEAD'?null:html.replace('<script>','<script nonce="'+nonce+'">'))
  return res.response()
}
async function run(db,req,origin,readOnly){
  const res=output()
  await dispatch(db,origin,readOnly,req,res)
  return res.response()
}

async function persisted(store,req,origin,cron){
  const key=getKey()
  const record=await store.get(path,{access:'private',useCache:false})
  if(record!==null&&(record.statusCode!==200||!record.blob?.etag||record.blob.size>snapshotLimit+33))throw Error('Storage unavailable')
  const original=record?open(Buffer.from(await new Response(record.stream).arrayBuffer()),key):null
  const folder=mkdtempSync(join(tmpdir(),'spotlight-'))
  const file=join(folder,'preview.db')
  let db
  try{
    if(original)writeFileSync(file,original,{mode:0o600,flag:'wx'})
    db=new DatabaseSync(file)
    db.exec('PRAGMA temp_store=MEMORY; PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON')
    const response=await run(db,req,origin,false)
    const changed=db.prepare('SELECT total_changes() as n').get().n>0
    db.close()
    db=null
    // Do not create an empty store as a side effect of simultaneous homepage reads.
    const mutating=cron||req.url.startsWith('/callback')||(req.method==='POST'&&!['/memories/wall','/memories/plans'].includes(req.url.split('?')[0]))
    if(changed&&(record||mutating)&&response.status<500){
      const bytes=readFileSync(file)
      if(bytes.length>snapshotLimit)return fail(507,'Preview storage is full. No changes were saved.')
      try{
        await store.put(path,seal(bytes,key),{
          access:'private',contentType:'application/octet-stream',addRandomSuffix:false,
          allowOverwrite:!!record,...(record?{ifMatch:record.blob.etag}:{})
        })
      }catch(error){
        if((store.BlobPreconditionFailedError&&error instanceof store.BlobPreconditionFailedError)||error?.name==='BlobPreconditionFailedError'){
          return fail(409,'A change occurred at the same time. Please refresh and try again.')
        }
        throw error
      }
    }
    return cron&&response.ok?new Response(null,{status:204}):response
  }finally{
    try{db?.close()}finally{rmSync(folder,{recursive:true,force:true})}
  }
}

export async function handle(request,store){
  try{
    const url=new URL(request.url)
    const headers=Object.fromEntries(request.headers)
    if(url.protocol!=='https:'||(headers.host&&headers.host.toLowerCase()!==url.host))return fail(400,'Invalid host.')
    headers.host=url.host
    const params=url.searchParams
    let p=url.pathname
    if(p==='/api/spotlight'&&params.has('spot_path'))p=params.get('spot_path')
    params.delete('spot_path')
    if(!/^\/[a-zA-Z0-9._\/-]*$/.test(p)||p.includes('//')||p.includes('..')||new URL(p,url).pathname!==p)return fail(404,'Not found.')
    if(p==='/private-memory/')return new Response(null,{status:308,headers:{location:'/private-memory'}})
    if(pages.has(p))return page(p,request.method)
    if(p==='/favicon.ico')return new Response(null,{status:204})
    const configured=process.env.ORIGIN?.trim().replace(/\/$/,'')
    const writable=!!(process.env.BLOB_READ_WRITE_TOKEN&&process.env.MEMORY_KEY&&configured===url.origin)
    const cron=p==='/api/spotlight'
    if(cron){
      if(!writable||!process.env.CRON_SECRET)return new Response(null,{status:204})
      if(request.method!=='GET'||headers.authorization!=='Bearer '+process.env.CRON_SECRET)return fail(401,'Unauthorized.')
      p='/market'
    }
    if(request.method==='POST'&&(headers.origin!==url.origin||(headers['sec-fetch-site']&&headers['sec-fetch-site']!=='same-origin')))return fail(403,'Request origin rejected.')
    if(!['GET','POST','HEAD'].includes(request.method))return fail(405,'Method not allowed.')
    const ip=(headers['x-vercel-forwarded-for']||headers['x-real-ip']||'unknown').split(',')[0].trim().slice(0,80)
    limit('ip:'+ip,600)
    if(Number(headers['content-length'])>requestLimit)return fail(413,'The maximum request size is 4 MB.')
    const data=request.body?Buffer.from(await request.arrayBuffer()):Buffer.alloc(0)
    if(data.length>requestLimit)return fail(413,'The maximum request size is 4 MB.')
    const req={method:request.method,url:p+url.search,headers,socket:{remoteAddress:ip},
      async *[Symbol.asyncIterator](){if(data.length)yield data}}
    if(!writable){
      const db=new DatabaseSync(':memory:')
      try{return await run(db,req,url.origin,true)}finally{db.close()}
    }
    return await persisted(store??await import('@vercel/blob'),req,url.origin,cron)
  }catch(error){
    if(error?.status===429)return fail(429,'Too many requests. Please wait a minute.')
    // Avoid returning provider responses, internal errors or credential material.
    return fail(503,'The website could not access its storage. Please retry or ask the owner to check the deployment settings.')
  }
}
