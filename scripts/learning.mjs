const clamp=x=>Math.max(-1,Math.min(1,x))
const change=(b,a)=>100*(b/a-1)
const label=x=>x>=.12?'涨':x<=-.12?'跌':'平'
const target={涨:1,跌:-1,平:0}
const median=a=>{a.sort((u,v)=>u-v);return (a[Math.floor(a.length/2)]+a[Math.floor((a.length-1)/2)])/2}

// Store observations with the forecast, including candidates with zero weight.
export function observe(series,day,eventFactor){
 const i=series.dates.indexOf(day),prev=series.dates[i-1]
 const result=[]
 function track(key,name,source,a,b,scale){
  if(!(a>0&&b>0))return
  const delta=change(b,a)
  result.push({key,name,source,prev,end:day,from:a,to:b,delta,signal:clamp(delta/scale)})
 }
 const price=(k,d)=>series[k].get(d)?.close
 const ratio=d=>price('GC',d)/price('SI',d)
 if(price('SI',prev)&&price('SI',day))track('ratio','金银比','黄金 / 白银',ratio(prev),ratio(day),1.5)
 track('revert','黄金短线反转','国际金价',price('GC',prev),price('GC',day),-1.2)
 track('sh','上海金动量','上海黄金交易所',price('SH',prev),price('SH',day),1)
 const topics=Map.groupBy(eventFactor.sample,x=>series.index.get(x.id)?.topic)
 for(const [topic,rows] of topics){
  if(!topic||rows.length<3)continue
  const delta=median(rows.map(r=>r.move))
  result.push({key:'topic/'+topic,name:topic+' · 事件反应',source:'同专题历史次日 · '+rows.length+' 次',delta,signal:clamp(delta/.9)})
 }
 return result
}

// Compare a shadow 5% blend against the same prediction without that factor.
export function learn(settled,base,onStep){
 const w=base.slice(),trials=new Map(),extra=new Map()
 let candidates=[]
 for(const r of settled){
  const y=target[r.actual.direction],error=y-r.score/100
  // Transfer budget only between observed factors. Each pair is capped
  // so even the strongest signal can move at most 0.15 points in a step.
  const raw=w.map((v,i)=>r.factors[i]?.signal==null?null:error*r.factors[i].signal)
  for(let i=0;i<w.length;i++)for(let j=0;j<i;j++){
   if(raw[i]==null||raw[j]==null)continue
   const [a,b]=raw[i]>raw[j]?[i,j]:[j,i]
   const gain=Math.min(.15/(w.length-1),Math.abs(raw[i]-raw[j])*.035,
    base[a]*1.4-w[a],w[b]-base[b]*.6)
   w[a]+=gain;w[b]-=gain
  }
  for(const f of r.observed||[]){
   const a=r.factors.find(v=>v.key===f.key)
   const before=(r.score-(a?.points||0))/100/(1-(a?.share||0))
   const after=before*.95+f.signal*.05
   if(!trials.has(f.key))trials.set(f.key,{key:f.key,name:f.name,scores:[]})
   const list=trials.get(f.key).scores
   list.push({gain:(before-y)**2-(after-y)**2,hits:Number(label(after)===r.actual.direction)-Number(label(before)===r.actual.direction)})
   if(list.length>60)list.shift()
  }
  candidates=[...trials.values()].map(({key,name,scores})=>{
   const count=scores.length,half=Math.floor(count/2)
   const gain=list=>list.reduce((n,x)=>n+x.gain,0)/(list.length||1)
   const hits=scores.reduce((n,x)=>n+x.hits,0)
   const eligible=count>=30&&hits>=0&&gain(scores.slice(0,half))>.002&&gain(scores.slice(half))>.002
   return {key,name,count,gain:gain(scores),hits,eligible}
  }).sort((a,b)=>b.gain-a.gain)
  const observed=new Set(r.observed?.map(f=>f.key))
  const winners=candidates.filter(c=>c.eligible&&observed.has(c.key)).slice(0,2)
  let used=[...extra.values()].reduce((a,b)=>a+b,0)
  for(const c of candidates){
   const was=extra.get(c.key)||0
   c.active=winners.includes(c)
   const change=c.active?Math.min(.25,10-used):-.25
   c.weight=Math.max(0,Math.min(5,was+change))
   used+=c.weight-was
   extra.set(c.key,c.weight)
  }
  const budget=100-candidates.reduce((a,c)=>a+c.weight,0)
  onStep?.(r,w.map(v=>v*budget/100),candidates)
 }
 const remaining=100-candidates.reduce((a,c)=>a+c.weight,0)
 return {base:w.map(v=>v*remaining/100),candidates}
}

export function project(s,r,marketFactors){
 const end=s.dates.indexOf(r.date)
 if(end<40)return null
 const at=i=>s.GC.get(s.dates[i]).close
 const vol=i=>Math.sqrt(Array.from({length:15},(_,n)=>change(at(i-n),at(i-n-1))**2).reduce((v,n)=>v+n,0)/15)
 const now=vol(end),pool=[]
 for(let i=15;i<=end-5;i++){
  const past=marketFactors(s,i)
  const shared=past.filter((p,j)=>p.signal!=null&&r.factors[j]?.signal!=null)
  if(shared.length<3)continue
  let distance=0,total=0
  for(const [j,p] of past.entries()){
   const f=r.factors[j]
   if(f?.signal==null)continue
   distance+=f.weight*(p.signal==null?1:(p.signal-f.signal)**2)
   total+=f.weight
  }
  pool.push({i,distance:distance/total+.35*Math.log((vol(i)+.05)/(now+.05))**2})
 }
 const selected=[]
 for(const x of pool.sort((a,b)=>a.distance-b.distance||b.i-a.i)){
  if(selected.every(p=>Math.abs(p.i-x.i)>=5))selected.push(x)
  if(selected.length===80)break
 }
 if(selected.length<25)return null
 const observations=selected.map(({i})=>({date:s.dates[i],moves:Array.from({length:5},(_,n)=>change(at(i+n+1),at(i)))}))
 const aligned=observations.filter(x=>{const m=x.moves[0];return (Math.abs(m)<=.300000001?'平':m>0?'涨':'跌')===r.direction})
 const price=move=>r.base*(1+move/100)
 const path=Array.from({length:5},(_,i)=>{
  const all=observations.map(x=>x.moves[i]).sort((a,b)=>a-b)
  const q=p=>price(all[Math.round((all.length-1)*p)])
  const center=aligned.length>=8?price(median(aligned.map(x=>x.moves[i]))):null
  return {n:i+1,low:q(.1),high:q(.9),center}
 })
 return {count:observations.length,aligned:aligned.length,path,dates:observations.map(x=>x.date)}
}
