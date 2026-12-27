export const events=['Birthday','Anniversary','Education Success','Graduation','Job Selection','Business Achievement','Engagement','Personal Achievement','Special Announcements','Other Celebrations']
export const plans={'6 Hours':6,'24 Hours':24,'7 Days':168,'30 Days':720,'Premium 30 Days':720}
export const defaults={'6 Hours':49,'24 Hours':99,'7 Days':299,'30 Days':799,'Premium 30 Days':1499,Normal:99,Evening:149,Weekend:199,Special:299,Banner:199,Featured:149,Photo:29,Animation:49,Extension:99}
export const hour=3600000,day=24*hour
export const ist=t=>new Date(t+19800000).toISOString().slice(0,16)
export function slot(t,special){
 const local=new Date(t+19800000),h=local.getUTCHours()
 return special.includes(ist(t).slice(0,10))?'Special':[0,6].includes(local.getUTCDay())?'Weekend':h>=18&&h<22?'Evening':'Normal'
}
export function calculate(b,rates,special){
 const duration=plans[b.plan],days=Math.ceil(duration/24),tier=slot(b.start,special)
 const lines={Plan:rates[b.plan],Time:rates[tier]-rates.Normal,Banner:b.banner?rates.Banner*days:0,Featured:b.featured?rates.Featured*days:0,Animation:b.animation?rates.Animation:0,Photos:(b.count-1)*rates.Photo}
 return {lines,tier,total:Object.values(lines).reduce((a,b)=>a+b),end:b.start+duration*hour}
}
export function phase(b,now){
 if(b.status==='Pending'&&b.hold<=now)return 'Hold expired'
 if(b.status!=='Paid')return b.status
 return now>=b.finish?'Expired':b.paused?'Paused':now<b.start?'Upcoming':'Active'
}
export function conflict(rows,start,end,banner,skip=''){
 return rows.some(b=>b.ref!==skip&&(b.start===start||banner&&b.banner&&start<b.finish&&end>b.start))
}
