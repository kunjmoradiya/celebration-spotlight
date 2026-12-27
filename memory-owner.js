(() => {
 'use strict'
 const categories=['Birthday','Anniversary','Wedding','Graduation','Achievement','Family','Friendship','Special Life Moments']
 const byId=id=>document.getElementById(id)
 const h=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
 const rupees=x=>'₹'+x.toLocaleString('en-IN')
 const fmt=t=>new Date(t).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})+' IST'
 const media=(id,n)=>'/memories/media/'+id+'/'+n
 const base=location.origin+'/private-memory'
 const offline=location.protocol==='file:'
 const fail=e=>{if(byId('box').open)byId('err').textContent=e.message;else alert(e.message)}
 const call=async(path,data={})=>{
  const blob=data instanceof Blob
  const response=await fetch('/memories/'+path,{method:'POST',cache:'no-store',keepalive:path==='lock',headers:{'Content-Type':blob?data.type:'application/json'},body:blob?data:JSON.stringify(data)})
  const json=await response.json()
  if(!response.ok||json.error)throw Error(json.error||'The request could not be completed.')
  return json
 }
 function signedIn(){
  if(!state?.user){profile();return false}
  return true
 }
 const action=(key,label,id=0,style='outline')=>`<button type="button" data-memory="${key}" data-id="${id}" class="${style}">${label}</button>`
 const policy=`<details class="mem-policy"><summary>Privacy and retention</summary>
 <p>Public memories can be viewed or saved by anyone. Switching to private removes the wall listing and revokes public media access. It cannot recall copies already saved by visitors.</p>
 <p>Private drafts and expired memories stay in your account until you delete them. Guest access requires a verified payment and expires at the package end date. Anyone with the current code can view the memory. Share it only with people you trust.</p>
 <p>Deletion immediately removes the story, media, codes and reports from the active database. Paid transaction records remain for accounting. Unattached uploads expire after an hour. Any operator backups are separate, and their copies may remain until the backup is removed.</p></details>`
 function wire(root,actions){
  root.addEventListener('click',async e=>{
   const el=e.target.closest('button[data-memory]')
   if(!el||el.disabled||!root.contains(el))return
   const fn=actions[el.dataset.memory]
   if(!fn)return
   el.disabled=true
   try{await fn(+el.dataset.id,el)}catch(e){fail(e)}finally{el.disabled=false}
  })
 }
 async function photo(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>20*1048576)throw Error('Use JPEG, PNG or WebP photos up to 20 MB each.')
  const im=await createImageBitmap(file)
  try{
   const canvas=document.createElement('canvas'),ratio=Math.min(1,2048/Math.max(im.width,im.height))
   canvas.width=Math.max(1,Math.round(im.width*ratio));canvas.height=Math.max(1,Math.round(im.height*ratio))
   const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(im,0,0,canvas.width,canvas.height)
   const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.88))
   if(!jpeg)throw Error('The photograph could not be converted.')
   return jpeg
  }finally{im.close()}
 }
 async function edit(id=0){
  if(!signedIn())return
  const [{packages,publicLimits},m]=await Promise.all([call('plans'),id?call('view',{id}):{}])
  if(id&&!m.mine)throw Error('Only the owner can edit this memory.')
  const active=m.expires>Date.now()
  if(m.plan){const i=packages.findIndex(x=>x.id===m.plan.id);if(i<0)packages.unshift(m.plan);else packages[i]=m.plan}
  const current=m.media||[]
  sheet(id?'Edit memory':'Preserve a memory',`<form id="memoryEditor" autocomplete="off">
  <div class="pair"><label>Memory title<input name="title" maxlength="100" value="${h(m.title)}" placeholder="The first day of summer" required></label>
  <label>Person’s name<input name="person" maxlength="80" value="${h(m.person)}" required></label>
  <label>Owner display name<input name="owner" maxlength="80" value="${h(m.owner)}" placeholder="Shown as Shared by" required></label>
  <label>Memory date<input type="date" name="day" required value="${h(m.day)}"></label></div>
  <label>Template and category<select name="category">${categories.map(c=>'<option '+(c===m.category?'selected':'')+'>'+c+'</option>').join('')}</select></label>
  <label>Your message or story<textarea rows="4" name="story" maxlength="6000" required>${h(m.story)}</textarea></label>
  <fieldset class="mem-choice"><legend>Who can see this memory?</legend><div class="pair">
  <label><input type="radio" required name="privacy" value="public" ${m.privacy==='public'?'checked':''}> <b>Public</b><br>Everyone on the Memory Wall</label>
  <label><input type="radio" required name="privacy" value="private" ${m.privacy==='private'?'checked':''}> <b>Private</b><br>You and invited code holders</label></div></fieldset>
  <div id="memPackages" hidden><label>Private access package<select name="packageId" ${active?'disabled':''}>${packages.map(p=>`<option value="${p.id}" ${m.plan?.id===p.id?'selected':''}>${h(p.name)} · ${rupees(p.price)} · ${p.days} days</option>`).join('')}</select></label>
  <p>${active?'Access paid until '+fmt(m.expires):'Save a private draft now. Checkout is paused. Only you can see the draft and no code is issued until payment is verified.'}</p></div>
  <div id="memLimits" class="summary"></div>
  ${current.length?'<strong>Keep selected media</strong><div class="tiles">'+current.map(f=>`<label class="panel">${f.type.startsWith('video')?'<video controls preload="metadata" style="width:100%" src="'+media(id,f.n)+'"></video>':'<img src="'+media(id,f.n)+'" alt="Existing photo">'}<input type="checkbox" name="keep" checked value="${f.n}">Keep item ${f.n+1}</label>`).join('')+'</div>':''}
  <label>Add photos or videos<input name="files" type="file" multiple accept="image/png,image/webp,image/jpeg,video/mp4,video/webm"></label>
  <div id="memPreview" class="mem-preview"></div>
  <p class="quiet">Include at least one photo. The first photo is your cover. Use MP4 or WebM for videos. Check videos for personal information before sharing.</p>
  <label><input required type="checkbox">I have permission to share these names, words and media.</label>
  <label id="publicPermission" hidden><br><input name="consent" type="checkbox">I agree to publish this memory, including names and media, for anyone to see.</label>
  ${policy}<p id="memProgress" role="status"></p>
  <button class="primary" type="submit">Save memory</button></form>`,async()=>{
    const limits=selectedLimits()
    const keep=[...form.querySelectorAll('input[name=keep]:checked')].map(el=>+el.value)
    const files=Array.from(f.files.files)
    const retained=keep.map(i=>current.find(x=>x.n===i))
    const images=files.filter(x=>x.type.startsWith('image/')).length+retained.filter(x=>x.type==='image/jpeg').length
    if(!limits||images<1||images>limits.photos||keep.length+files.length-images>limits.videos)throw Error('Include at least one photo and check the package limits.')
    const d={id,version:m.version,privacy:f.privacy.value,packageId:+f.packageId.value,consent:f.consent.checked,media:keep}
    for(const key of ['title','person','owner','day','story','category'])d[key]=f[key].value.trim()
    const progress=byId('memProgress')
    let total=retained.reduce((n,x)=>n+x.bytes,0)
    for(let i=0;i<files.length;i++){
     progress.textContent='Preparing file '+(i+1)+' of '+files.length+'…'
     const file=files[i],data=file.type.startsWith('image/')?await photo(file):file
     total+=data.size
     if(data.size>4*1048576)throw Error("Choose a file of 4 MB or smaller for this preview.")
     if(total>limits.mb*1048576)throw Error('Choose smaller files or a larger package.')
     if(!form.isConnected||!box.open)return
     progress.textContent='Uploading '+(i+1)+' of '+files.length+'…'
     d.media.push((await call('upload',data)).token)
    }
    if(!form.isConnected||!box.open)return
    await call('save',d)
    release();await MemoryWall.refresh(1)
    await mine(d.privacy,d.privacy==='public'?'Memory saved.':active?'Private memory saved.':'Private draft saved. No payment was taken.')
  })
  const form=byId('memoryEditor'),f=form.elements,urls=[]
  function release(){while(urls.length)URL.revokeObjectURL(urls.pop())}
  box.addEventListener('close',release,{once:true})
  function selectedLimits(){return f.privacy.value==='public'?publicLimits:packages.find(p=>p.id===+f.packageId.value)}
  function update(){
   const pub=f.privacy.value==='public',priv=f.privacy.value==='private',limits=selectedLimits()
   byId('memPackages').hidden=!priv;byId('publicPermission').hidden=!pub;f.consent.required=pub
   const button=form.querySelector('button[type=submit]')
   button.disabled=(priv&&!limits)||!f.privacy.value
   button.textContent=pub?'Publish on the wall':active?'Save private memory':priv?'Save private draft':'Choose visibility'
   byId('memLimits').textContent=!f.privacy.value?'Select a privacy option to see media limits.':!limits?'No private packages are currently available.':limits.mb+' MB total · 4 MB per file · Up to '+limits.photos+' photos and '+limits.videos+' video(s)'+(priv?(limits.renewable?' · Renewable':' · No renewal'):' · Free public display')
  }
  form.onchange=e=>{
   if(e.target.name==='privacy')f.consent.checked=false
   update()
  }
  f.files.onchange=()=>{
   release();const preview=byId('memPreview');preview.replaceChildren()
   for(const file of Array.from(f.files.files).slice(0,35)){
    const el=document.createElement(file.type.startsWith('video')?'video':'img')
    el.src=URL.createObjectURL(file);urls.push(el.src);el.title=file.name;el.controls=true;preview.append(el)
   }
  }
  update()
 }
 async function codePanel(id,replaced=false){
  const {code}=await call(replaced?'regenerate':'code',{id})
  modal('Private access code',`<p>Send the page link and code separately. Anyone with the code can view this memory until it expires or you replace the code.</p><label>Access page<input readonly id=memLink></label>${action('link','Copy access page')}<label>Private code<input readonly type=password id=memSecret autocomplete=off></label>
  <div class=market-tools>${action('show','Show code')}${action('copy','Copy code')}${action('rotate','Regenerate access code')}</div><div role=status id=copyState></div>${action('back','My private memories',0,'wide')}`)
  const secret=byId('memSecret'),link=byId('memLink')
  if(navigator.share)content.querySelector('.market-tools').insertAdjacentHTML('beforeend',action('share','Share access page'))
  secret.value=code;link.value=base
  const copy=async input=>{
   try{await navigator.clipboard.writeText(input.value);byId('copyState').textContent='Copied.'}
   catch{input.type='text';input.select();byId('copyState').textContent='Press Ctrl+C to copy the selected text.'}
  }
  box.addEventListener('close',()=>{secret.value=''},{once:true})
  const root=document.createElement('div')
  root.append(...Array.from(content.childNodes));content.append(root)
  wire(root,{share:async()=>{try{await navigator.share({title:'Access a private memory',url:base})}catch(e){if(e.name!=='AbortError')throw e}},back:()=>mine('private'),link:()=>copy(link),copy:()=>copy(secret),show:(_,btn)=>{secret.type=secret.type==='password'?'text':'password';btn.textContent=secret.type==='password'?'Show code':'Hide code'},rotate:()=>{if(confirm('Invalidate the previous code and sign out existing guests immediately?'))return codePanel(id,true)}})
 }
 async function mine(tab='all',message=''){
  if(!signedIn())return
  const {items,payments}=await call('mine')
  const rows=items.filter(m=>tab==='all'||m.privacy===tab)
  sheet('My memories',`<div id=memoryOwner>${message?'<div role=status class=summary>'+h(message)+'</div>':''}
  <div class=market-tools>${action('new','Add a memory',0,'primary')}${action('all','All')}${action('public','My public memories')}${action('private','My private memories')}${state.booking?.admin?action('admin','Memory management'):''}</div>
  ${rows.map(x=>`<div class="panel mem-owned"><img alt="" loading=lazy src="${media(x.id,0)}"><div><small>${x.privacy} · ${x.status}</small><h3>${h(x.title)}</h3><p>${h(x.category)} · ${h(x.day)} · For ${h(x.person)}</p>
  ${x.privacy==='private'?'<p>'+h(x.plan.name)+' · '+(x.expires?'Access ends '+fmt(x.expires):'Owner only · checkout paused')+'</p>':''}
  <div class=market-tools>${action('view','View',x.id)}${action('edit','Edit memory',x.id)}${action('privacy','Change privacy',x.id)}${x.active?action('code','Access code & sharing',x.id,'primary'):''}
  ${x.privacy==='private'&&x.expires&&x.plan.renewable&&!payments.some(p=>p.mid===x.id&&p.status==='Pending')?action('renew','Request renewal',x.id):''}${action('delete','Delete',x.id)}</div></div></div>`).join('')||'<p>No memories in this view yet.</p>'}
  <h3>Payment history</h3>${payments.map(p=>`<div class=panel><strong>${h(items.find(x=>x.id===p.mid)?.title||'Deleted memory')} · ${rupees(p.amount)}</strong>${h(p.kind)} · ${p.status==='Pending'?'Unpaid · checkout paused':h(p.status)} · ${fmt(p.paidAt||p.created)}<br><small>${h(p.reference)}</small></div>`).join('')||'<p>No memory payments.</p>'}${policy}</div>`)
  wire(byId('memoryOwner'),{new:()=>edit(),all:()=>mine(),public:()=>mine('public'),private:()=>mine('private'),admin:()=>memoryAdmin(),view:id=>MemoryWall.view(id),edit,privacy:async id=>{await edit(id);document.querySelector('.mem-choice')?.scrollIntoView({block:'center'})},code:id=>codePanel(id),renew:async id=>{
   if(confirm('Request a renewal? Checkout is paused. Access will not extend until payment is verified.')){await call('renew',{id});await mine('private','Renewal requested. Checkout is paused.')}
  },delete:async id=>{
   if(confirm('Permanently delete this memory, including its photos, videos and access codes? This cannot be undone.')){
    await call('delete',{id});await MemoryWall.refresh();await mine(tab,'Deleted from active storage.')
   }
  }})
 }
 function report(id){
  if(!signedIn())return
  modal('Report memory','<form><label>Why should we review this memory?<textarea required name=reason maxlength=500></textarea></label><button class=primary>Send report</button></form>',async d=>{
   await call('report',{id,...d});modal('Report sent','<p>The moderation team can now review this memory.</p>')
  })
 }
 window.Memory={categories,media,api:call,edit,mine,report,viewDialog:(title,html)=>sheet(title,html)}
 window.MemoryWall.init()
 if(!offline&&byId('mwActions')){
  const privacy=document.createElement('button')
  privacy.type='button';privacy.textContent='Privacy & retention'
  privacy.onclick=()=>modal('Memory Wall',policy.replace('<details ','<details open '))
  byId('mwActions').append(privacy)
 }
})()
