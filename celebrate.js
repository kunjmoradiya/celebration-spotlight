import {events,plans,ist,slot,calculate,conflict,hour,day} from './pricing.js'
const B=()=>state.booking,call=(p,d={})=>api('booking/'+p,d)
const money=n=>'₹'+n.toLocaleString('en-IN')
const fmt=n=>new Date(n).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Kolkata'})+' IST'
const date=t=>ist(t).slice(0,10),stamp=(d,h=0)=>Date.parse(d+'T'+String(h).padStart(2,'0')+':00:00+05:30')
const btn=act
const large=(...a)=>{modal(...a);box.classList.add('large');box.scrollTop=0}
const options=arr=>arr.map(v=>'<option>'+esc(v)+'</option>').join('')
const panel=s=>'<div class=panel>'+s+'</div>'
const tile=(k,v)=>panel('<small>'+esc(k)+'</small><strong>'+esc(v)+'</strong>')
const wrap=fn=>(...args)=>Promise.resolve().then(()=>fn(...args)).catch(error)
let offset=0,cache=[],adminData,tab='All',adminDate,period='Day'
const clock=()=>Date.now()+offset
function renderShows(){
 const data=B()
 const matches=x=>category==='All'||x.event===category
 const all=data.shows.filter(matches)
 function card(x){
 return '<article tabindex="0" role="button" class="'+(x.animation?'animated':'')+'" '+taskAttrs(['showEvent',x.ref])+' ><img loading=lazy alt="Celebration" src="/show/'+x.ref+'/0"><div><small>'+esc(x.event)+' · '+x.plan+'</small><h3>'+esc(x.title)+'</h3><p>Until '+fmt(x.finish)+'</p></div></article>'
 }
 $('bannerArea').innerHTML=all.filter(x=>x.banner).map(card).join('')
 const upcoming=data.upcoming.filter(matches)
 const groups=[['Today’s Celebrations',all],['Upcoming Celebrations',upcoming],['Featured Celebrations',all.filter(x=>x.featured)],['Premium Spotlight',all.filter(x=>x.plan==='Premium 30 Days')],['Recent Achievements',all.filter(x=>events.slice(2,6).includes(x.event)||x.event==='Personal Achievement').reverse()]]
 $('wallExtra').innerHTML=groups.map(([name,rows],i)=>'<details '+(rows.length||!i?'open':'')+'><summary>'+name+' · '+rows.length+'</summary>'+(rows.length?'<div class=grid>'+rows.map(x=>i===1?tile(x.event,fmt(x.start)):card(x)).join('')+'</div>':'<p>No celebrations here yet.</p>')+'</details>').join('')
}
const photos=x=>x.photosAvailable===false?'<p>Unpaid photos removed after 48 hours.</p>':Array.from({length:x.count},(_,i)=>'<img loading=lazy alt="Photograph '+(i+1)+'" src="/show/'+x.ref+'/'+i+'">').join('')
function showEvent(ref){
 const x=B().shows.find(x=>x.ref===ref)
 if(x){large(x.title,photos(x)+'<p>'+esc(x.msg)+'</p><small>'+fmt(x.finish)+'</small>');content.dataset.show=ref}
}
function showPlans(){
 const r=B().rates
 large('Display plans','<p>One photo, your message and a timed homepage display. All dates use India time.</p><div class=tiles>'+Object.entries(plans).map(([k,h])=>panel('<small>'+k+'</small><h3>'+money(r[k])+'</h3><p>'+h+' hours · '+(k.startsWith('Premium')?'Premium Spotlight':'Celebration wall')+'</p>'+btn('Choose',['book',k],'primary'))).join('')+'</div><div class=summary>'+['Normal','Evening','Weekend','Special'].map(k=>k+' '+money(r[k])).join(' · ')+'<br>Normal time is included. Other slots add the difference above normal. Evening starts run from 6 to 9 pm. Weekends cover Saturday and Sunday. Special dates take priority.</div><p>Top banner '+money(r.Banner)+'/day · Featured '+money(r.Featured)+'/day · Extra photo '+money(r.Photo)+' · Animation '+money(r.Animation)+' · Extension '+money(r.Extension)+'/day plus recurring extras.</p>')
}
async function compress(file){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>12000000)throw Error('Choose a JPG, PNG or WebP under 12 MB.')
 const im=await createImageBitmap(file),c=document.createElement('canvas'),scale=Math.min(1,1100/Math.max(im.width,im.height))
 c.width=im.width*scale;c.height=im.height*scale;c.getContext('2d').drawImage(im,0,0,c.width,c.height);im.close()
 return c.toDataURL('image/jpeg',.8).split(',')[1]
}
async function book(plan='24 Hours'){
 if(!state.user&&(B().enabled||state.demo))return profile()
 await refresh()
 offset=B().now-Date.now()
 const {rates:r,special,blocked,busy}=B()
 const today=date(clock()),last=date(clock()+90*day)
 const paused=!B().enabled&&!state.demo
 large(paused?'Check availability':'Book a celebration',`<form id="builder">${paused?'<p>Explore dates and prices. Booking opens after payment setup. Nothing will be uploaded or reserved.</p>':''}<div class=pair><label>Celebrant’s name<input name=title required maxlength=70></label><label>Occasion<select name=event>${options(events)}</select></label></div>
 <label>Celebration message<textarea required name=msg maxlength=350></textarea></label>
 <label>Photographs · 1–5, first included, ${money(r.Photo)} per extra<input type=file name=photos multiple required accept="image/jpeg,image/png,image/webp"></label>
 <div class=pair><label>Display plan<select name=plan>${Object.keys(plans).map(k=>'<option value="'+k+'">'+k+' · '+money(r[k])+'</option>').join('')}</select></label><label>Start date · IST<input name=day type=date min="${today}" max="${last}" value="${today}" required></label></div>
 <label>Start time · Asia/Kolkata<select name=start required></select></label>
 <p>One launch per hour. Normal pricing is included. Premium slots add the difference. Daily extras round up to full days.</p>
 <label><input type=checkbox name=banner>Homepage top banner · ${money(r.Banner)}/day</label><br>
 <label><input type=checkbox name=featured>Featured celebration · ${money(r.Featured)}/day</label><br>
 <label><input type=checkbox name=animation>Premium animation · ${money(r.Animation)}</label>
 <div class=summary id=estimate></div>
 <label><input type=checkbox required>I have permission to publish these photos and this message.</label>
 ${paused?"":"<p>Payment confirms your booking. Only the occasion and start time appear before launch.</p>"}
 <button class=primary id=reserveBtn>${B().enabled?'Reserve and pay':paused?'Booking opens soon':'Preview a 15-minute hold'}</button>${B().enabled||paused?'':'<p>Local preview only. No payment or publication.</p>'}</form>`,async d=>{
 if(paused)return
 const files=Array.from(f.photos.files)
 if(!quote||!files.length||files.length>5)throw Error('Choose a free slot and 1–5 photos.')
 const data={...d,start:+d.start,total:quote.total,photos:[]}
 for(const file of files)data.photos.push(await compress(file))
 const result=await call('reserve',data)
 await myBookings()
 if(B().enabled)await pay(result.cid)
 })
 const form=$('builder'),f=form.elements
 if(paused){for(const el of [f.title,f.msg,f.photos,form.querySelector('input[type=checkbox][required]')])el.closest('label').hidden=true;form.querySelector('.pair').style.gridTemplateColumns='1fr'}
 let quote
 f.plan.value=plan
 function update(){
 const old=+f.start.value
 f.start.innerHTML=''
 quote=null
 if(Number.isFinite(stamp(f.day.value))){
 for(let h=0;h<24;h++){
 const t=stamp(f.day.value,h),tier=slot(t,special),end=t+plans[f.plan.value]*hour
 const taken=t<=clock()||t>clock()+90*day||blocked.includes(t)||conflict(busy,t,end,f.banner.checked)
 let opt=new Option(ist(t).slice(11)+' · '+tier+' '+money(r[tier])+(taken?' · unavailable':' · available'),String(t))
 opt.disabled=taken;f.start.add(opt)
 }
 let best=[...f.start.options].find(a=>!a.disabled&&+a.value===old)||[...f.start.options].find(a=>!a.disabled)
 f.start.value=best?.value||''
 if(best)quote=calculate({plan:f.plan.value,start:+best.value,banner:f.banner.checked,featured:f.featured.checked,animation:f.animation.checked,count:Math.max(1,f.photos.files.length)},r,special)
 }
 $('reserveBtn').disabled=paused||!quote||f.photos.files.length>5
 $('estimate').innerHTML=f.photos.files.length>5?'Choose up to five photos.':quote?breakdown(quote)+'<br>Expires '+fmt(quote.end)+'<h3>Total '+money(quote.total)+'</h3>':'No free starts. Try another date or remove the banner.'
 }
 form.onchange=update;update()
}
const breakdown=b=>Object.entries(b.lines).filter(([,n])=>n).map(([k,n])=>k+' '+money(n)).join(' · ')
async function pay(){throw Error('Checkout is paused until launch.')}
async function checkCharge(cid,data={}){
 const result=await call('verify',{cid,...data})
 await myBookings()
 if(result.state!=='Paid')err.textContent=result.state
}
function tick(){
 for(const el of document.querySelectorAll('[data-until]')){
 const s=Math.ceil((+el.dataset.until-clock())/1000)
 el.textContent=s<=0?'Updating…':Math.floor(s/86400)+'d '+Math.floor(s/3600)%24+'h '+Math.floor(s/60)%60+'m '+s%60+'s'
 }
}
setInterval(tick,1000)
const action=(label,fn,id)=>btn(label,[fn,id])
function summary(b){
 const t={Upcoming:b.start,Active:b.finish,Pending:b.hold}[b.status]
 return '<small>'+b.status+' · '+esc(b.event)+'</small><h3>'+esc(b.title)+'</h3><p>'+fmt(b.start)+' → '+fmt(b.finish)+'</p>'+(t?'<strong>'+(b.status==='Upcoming'?'Starts in ':b.status==='Active'?'Ends in ':'Hold expires in ')+'<span data-until="'+t+'"></span></strong>':'')
}
function historyRow(c,b,admin=false){
 const pending=c.state==='Pending'&&(c.days?['Active','Upcoming'].includes(b.status):b.status==='Pending')
 let html='<strong>'+(c.days?c.days+' extra days':b.plan)+' · '+money(c.amount)+' · '+(c.state==='Pending'&&!pending?'Expired':c.state)+'</strong>'+fmt(c.paidat||c.created)
 if(c.payment)html+='<p>'+esc(c.payment)+'</p>'+action('Download receipt','receipt',c.cid)
 if(admin&&c.state==='Pending'&&c.days)html+=action('Cancel extension','cancelExtension',c.cid)
 if(!admin&&pending&&!B().enabled)html+='<p>Checkout is temporarily unavailable.</p>'
 if(!admin&&pending)html+=(B().enabled?action('Pay','payBooking',c.cid)+action('Check payment','checkCharge',c.cid):'')+action('Release','releaseHold',c.cid)
 if(admin&&['Paid','Refund due','Refund pending'].includes(c.state))html+=action(c.refund?'Check refund':'Full refund','refundCharge',c.cid)
 return panel(html)
}
async function myBookings(which='All'){
 if(!state.user)return profile()
 tab=which;await refresh()
 cache=(await call('mine')).items
 const rows=cache.filter(b=>which==='All'||which===b.status||which==='Payment history')
 large('My bookings','<div class=filters>'+['All','Active','Upcoming','Expired','Payment history'].map(k=>btn(k,['myBookings',k],k===which?'on':'')).join('')+'</div>'+(rows.map(b=>panel(summary(b)+action('Booking details','detailsOf',b.ref)+(which==='Payment history'?b.charges.map(c=>historyRow(c,b)).join(''):''))).join('')||'<p>No bookings in this view.</p>')+btn('Book a celebration','book','primary'))
 tick()
}
function detailsOf(ref,admin=false){
 const b=cache.find(x=>x.ref===ref)
 large('Booking details',summary(b)+'<p>'+(b.code||'Hold '+ref)+'</p>'+photos(b)+'<p>'+esc(b.msg)+'</p><p>'+b.tier+' · '+breakdown(b)+'</p>'+b.charges.map(c=>historyRow(c,b,admin)).join('')+(!admin&&B().enabled&&['Active','Upcoming'].includes(b.status)?action('Request extension','extendBooking',ref):'')+btn('Back',admin?'adminPanel':'myBookings'))
 tick()
}
function receipt(cid){
 const b=cache.find(x=>x.charges.some(c=>c.cid===cid)),c=b.charges.find(x=>x.cid===cid)
 const a=document.createElement('a')
 a.href=URL.createObjectURL(new Blob([['Keepsake • Payment receipt',b.code||b.ref,b.title,b.event,fmt(b.start),c.days?c.days+' extra days':b.plan,c.payment,fmt(c.paidat),money(c.amount),c.state,c.refund||''].join('\n')],{type:'text/plain'}))
 a.download='Keepsake-'+cid+'.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function extendBooking(ref){
 const b=cache.find(x=>x.ref===ref),r=B().rates,price=r.Extension+(b.banner?r.Banner:0)+(b.featured?r.Featured:0)
 modal('Request extension','<form><label>Extra days<input id=extraDays type=number name=days value=1 min=1 max=30 required></label><p id=extensionTotal></p><button class=primary>Request extension</button></form>',async d=>{
 const {cid}=await call('extend',{ref,days:+d.days,total:price*d.days})
 await myBookings();if(B().enabled)await pay(cid)
 })
 const input=$('extraDays')
 input.oninput=()=>$('extensionTotal').textContent=money(price*input.value)+' · Until '+fmt(b.finish+day*input.value)
 input.oninput()
}
async function manage(path,data){
 await call(path,data);await adminPanel()
}
async function adminPanel(){
 adminData=await call('admin');cache=adminData.items
 const charges=cache.flatMap(b=>b.charges),paid=charges.filter(c=>c.payment&&c.state!=='Refunded')
 const count=s=>cache.filter(b=>b.status===s).length
 const stats={'Total bookings':cache.filter(b=>b.code).length,'Total revenue':money(paid.reduce((n,c)=>n+c.amount,0)),Active:count('Active'),Upcoming:count('Upcoming'),Expired:count('Expired'),'Pending payments':count('Pending')+cache.filter(b=>['Active','Upcoming'].includes(b.status)).flatMap(b=>b.charges.filter(c=>c.days&&c.state==='Pending')).length}
 adminDate??=date(clock())
 large('Admin dashboard',act('Memory management','memoryAdmin','wide')+'<div class=tiles>'+Object.entries(stats).map(([k,v])=>tile(k,v)).join('')+'</div>'+btn('Pricing management','editRates','wide')+
 '<h3>Schedule & slots</h3><div class=pair><input type=date id=calDate value="'+adminDate+'"><select id=period>'+options(['Day','Week','Month'])+'</select></div><div id=calendar></div>'+
 '<h3>Events & refunds</h3><p>Open details for photographs, payments and refunds. Moving an upcoming event keeps its agreed price.</p>'+
 (cache.map(b=>panel(summary(b)+btn('Details & refunds',['adminDetails',b.ref])+(['Active','Upcoming','Paused'].includes(b.status)?action(b.paused?'Resume':'Pause','pauseEvent',b.ref):'')+(b.code&&b.start>clock()&&['Upcoming','Paused'].includes(b.status)?action('Reschedule','moveEvent',b.ref):''))).join('')||'<p>No reservations yet.</p>'))
 $('period').value=period
 $('period').onchange=$('calDate').onchange=calendar
 calendar();tick()
}
function calendar(){
 period=$('period').value;adminDate=$('calDate').value||date(clock())
 let from=stamp(adminDate),n=1
 const local=new Date(from+19800000)
 if(period==='Week'){from-=day*((local.getUTCDay()+6)%7);n=7}
 if(period==='Month'){from=stamp(adminDate.slice(0,8)+'01');n=new Date(Date.UTC(local.getUTCFullYear(),local.getUTCMonth()+1,0)).getUTCDate()}
 let html=''
 for(let i=0;i<n;i++){
 const t=from+i*day,d=date(t)
 const entries=cache.filter(b=>b.start<t+day&&b.finish>t&&['Active','Paused','Upcoming','Expired','Pending'].includes(b.status))
 html+=panel(btn(new Date(t).toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short',timeZone:'Asia/Kolkata'})+(adminData.special.includes(d)?' ★':''),['openDay',d])+'<br>'+entries.map(b=>btn((b.start<t?'Ongoing':ist(b.start).slice(11))+' '+b.title,['adminDetails',b.ref])).join('')+(!entries.length?'No events':''))
 }
 html='<div class=tiles>'+html+'</div>'
 if(n===1){
 html+=btn(adminData.special.includes(adminDate)?'Remove special pricing':'Mark special day','specialDay','wide')+'<p>Select a free hour to block it or a blocked hour to reopen it.</p><div class=tiles>'
 for(let i=0;i<24;i++){
 const t=from+i*hour,taken=cache.some(b=>b.start===t&&['Upcoming','Pending','Paused','Active'].includes(b.status))
 html+='<button class=panel '+(taken||t<=clock()||t>clock()+90*day?'disabled':'')+' '+taskAttrs(['blockHour',t])+' >'+ist(t).slice(11)+' · '+(taken?'Reserved':adminData.blocked.includes(t)?'Blocked':slot(t,adminData.special))+'</button>'
 }
 html+='</div>'
 }
 $('calendar').innerHTML=html
}
function editRates(){
 large('Pricing management','<p>Amounts in INR. Banner, featured and extension rates are per day. Photo is per extra image. Existing orders keep their quoted prices.</p><form><div class=pair>'+Object.entries(adminData.rates).map(([k,v])=>'<label>'+k+'<input name="'+k+'" type=number required min=1 max=10000 value='+v+'></label>').join('')+'</div><button class=primary>Save prices</button></form>',d=>manage('rates',{rates:Object.fromEntries(Object.entries(d).map(([k,v])=>[k,+v]))}))
}
function moveEvent(ref){
 modal('Reschedule','<form><label>New start · IST<input type=datetime-local step=3600 required name=start></label><button class=primary>Move event</button></form>',d=>manage('move',{ref,start:Date.parse(d.start+':00+05:30')}))
}
Object.assign(window,{renderShows,showEvent,showPlans,book:wrap(book),myBookings:wrap(myBookings),detailsOf,receipt,extendBooking,adminPanel:wrap(adminPanel),payBooking:wrap(pay),checkCharge:wrap(checkCharge),
 bookingLinks:()=>btn('My bookings','myBookings','wide')+(B().admin?btn('Admin dashboard','adminPanel','wide'):''),
 releaseHold:wrap(async cid=>{if(confirm('Release this reservation? Only continue if you have not paid.')){await call('release',{cid});await myBookings()}}),
 refundCharge:wrap(cid=>{if(confirm('Submit or check the full refund for this payment?'))return manage('refund',{cid})}),
 cancelExtension:wrap(cid=>manage('cancelExtension',{cid})),editRates,moveEvent,openDay:d=>{$('period').value='Day';$('calDate').value=d;calendar()},
 specialDay:wrap(()=>manage('special',{date:adminDate})),blockHour:wrap(start=>manage('block',{start})),pauseEvent:wrap(ref=>manage('pause',{ref}))})
setInterval(async()=>{
 if(!state?.booking||document.hidden)return
 try{
 const data=await api('state')
 const old=B()
 state=data;offset=B().now-Date.now()
 if(JSON.stringify([old.shows,old.upcoming])!==JSON.stringify([B().shows,B().upcoming]))renderShows()
 if(box.open&&content.dataset.show&&!B().shows.some(x=>x.ref===content.dataset.show)&&heading.textContent===old.shows.find(x=>x.ref===content.dataset.show)?.title)box.close()
 if(box.open&&content.querySelector('[data-until]')&&[...content.querySelectorAll('[data-until]')].some(el=>+el.dataset.until<=clock())){
 if(heading.textContent==='My bookings')await myBookings(tab)
 else if(heading.textContent==='Admin dashboard')await adminPanel()
 else if(heading.textContent==='Booking details')await myBookings()
 }
 }catch{}
},30000)


window.compressPhoto=compress
