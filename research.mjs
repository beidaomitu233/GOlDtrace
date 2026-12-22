// Trading sessions come from the selected instrument, independently of news publication days.
export const stages=['政策发布','按期执行','突发事件','后续进展','预期转向','市场反应','数据披露','风险应对','同期背景']
export function keyPoints(rows,symbol){
 const result=[]
 const last=rows.at(-1)[0]
 const cutoff=(Number(last.slice(0,4))-3)+last.slice(4)
 for(let i=1;i<rows.length;i++){
  let [date,close]=rows[i]
  if(date<=cutoff)continue
  let change=(close/rows[i-1][1]-1)*100,labels=[]
  if(Math.abs(change)>=2)labels.push(change>0?'大涨':'大跌')
  if(i>=10&&i+10<rows.length){
   const w=rows.slice(i-10,i+11).map(x=>x[1])
   if(close===Math.max(...w)&&w.indexOf(close)===10)labels.push('阶段高点')
   if(close===Math.min(...w)&&w.indexOf(close)===10)labels.push('阶段低点')
  }
  if(labels.length)result.push({date,symbol,close,change:+change.toFixed(3),labels})
 }
 return result
}
export function buildResearch(series,chains,events){
 const index=new Map(events.map(e=>[e.id,e]))
 const points=[]
 for(let symbol of ['GC','SH']){
  for(let p of keyPoints(series[symbol],symbol)){
   let active=chains.filter(c=>c.from<=p.date&&c.to>=p.date&&(!c.symbol||c.symbol===symbol))
   let links=active.flatMap(c=>c.steps.map(s=>index.get(s.eventId))).filter(Boolean)
   let distance=links.length?Math.min(...links.map(e=>Math.abs(Date.parse(p.date)-Date.parse(e.date))/86400000)):null
   const annotated=active.some(c=>c.highlights?.some(h=>h.date===p.date))
   points.push({...p,chains:active.map(c=>c.id),distance,annotated})
  }
 }
 return {points,chains}
}
export function inventory(data){
 const latest=Object.fromEntries(Object.entries(data.series).map(([symbol,r])=>[symbol,r.at(-1)?.[0]]))
 const {points,chains}=data
 return {latest,events:data.events.length,chains:chains.length,latestEvent:data.events.reduce((m,e)=>e.date>m?e.date:m,''),recent:chains.slice().sort((a,b)=>b.to.localeCompare(a.to)).slice(0,4).map(({id,from,to,title,version})=>({id,from,to,title,version})),
  coverage:['GC','SH'].map(symbol=>{
   const a=points.filter(p=>p.symbol===symbol)
   return {symbol,total:a.length,linked:a.filter(p=>p.chains.length).length,annotated:a.filter(p=>p.annotated).length,within3Days:a.filter(p=>p.distance!==null&&p.distance<=3).length}
  }),
  pending:points.filter(p=>p.distance===null||p.distance>3||!p.annotated).map(p=>({...p,reason:!p.chains.length?'待编写事件链':p.distance>3?'最近链节点超过3天':'待补关键日解读'}))}
}
export function validateChain(body,index,need,today){
 const {id,from,to,topic,title,summary,steps,symbol}=body||{}
 const text=(v,n)=>typeof v==='string'&&v.trim()&&v.length<=n
 const valid=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
 need(text(id,90)&&/^[\w.-]+$/.test(id)&&text(title,110)&&text(topic,30)&&text(summary,1400),'检查链编号、主题、标题与复盘摘要')
 need(valid(from)&&valid(to)&&from<=to&&to<=today&&(!symbol||['GC','SH'].includes(symbol)),'检查适用日期及市场')
 need(Array.isArray(steps)&&steps.length>=2&&steps.length<=80,'每条链需要 2 至 80 个节点')
 let prev='',seen=new Set(),anchor=false
 const verified=steps.map(s=>{
  const {eventId,stage,track,note}=s||{},e=index.get(eventId)
  need(e&&!seen.has(eventId),'未知或重复事件 '+String(eventId).slice(0,90))
  need(e.date>=prev,'节点请按发生日期排序')
  need(stages.includes(stage)&&['国内','国际'].includes(track)&&text(note,800),'检查节点分类、地区与传导说明')
  seen.add(eventId);prev=e.date
  if(e.date>=from&&e.date<=to)anchor=true
  return {eventId,stage,track,note}
 })
 need(anchor,'适用区间内至少要有一条相关事件')
 const notes=body.highlights===undefined?[]:body.highlights
 const days=new Set()
 need(Array.isArray(notes)&&notes.length<=366,'解读需为最多 366 条的数组')
 const highlights=notes.map(h=>{
  const {date,eventIds,note}=h||{}
  need(valid(date)&&date>=from&&date<=to&&!days.has(date)&&text(note,800),'检查解读日期、重复日期与内容')
  need(Array.isArray(eventIds)&&eventIds.length>0&&new Set(eventIds).size===eventIds.length&&eventIds.every(i=>seen.has(i)),'解读须引用本链节点，且不得重复')
  days.add(date)
  return {date,eventIds,note}
 })
 const paths=body.paths??[]
 need(Array.isArray(paths)&&paths.length<=16,'影响路径最多 16 条')
 const names=new Set()
 const checked=paths.map(p=>{
  need(p&&text(p.name,24)&&!names.has(p.name)&&text(p.note,320),'检查影响路径名称和说明')
  names.add(p.name)
  need(Array.isArray(p.eventIds)&&p.eventIds.length>0&&p.eventIds.length<=80&&new Set(p.eventIds).size===p.eventIds.length&&p.eventIds.some(id=>seen.has(id)),'每条路径至少引用一个复盘节点')
  let prev=''
  for(const id of p.eventIds){
   const e=index.get(id)
   need(e&&e.date>=prev,'影响路径须按时间引用已有资料')
   prev=e.date
  }
  return {name:p.name,note:p.note,eventIds:p.eventIds}
 })
 return {id,from,to,title,topic,summary,steps:verified,highlights,paths:checked,...(symbol?{symbol}:{})}
}
