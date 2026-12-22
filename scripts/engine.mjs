import {observe,learn,project} from './learning.mjs'
import {classify} from '../catalog.mjs'
const day=86400000
const pct=(a,b)=>100*(a/b-1)
const clamp=x=>Math.max(-1,Math.min(1,x))
const outcome=x=>Math.abs(x)<=0.300000001?'平':x>0?'涨':'跌'
const topics=[
 ['恢复通行',/复航|恢复通行|运输恢复|恢复运输|恢复通航|恢复.*交通/],['停火',/停火|休战|停战/],['谈判',/谈判|磋商|会谈/],['武装打击',/袭击|遇袭|空袭|打击|轰炸|交火|开火|发射|攻击/],
 ['航运',/运输|港口|航运|通航|航道|油轮|船舶/],['制裁',/制裁|禁运/],['军事援助',/军援|援乌|军事援助|武器交付/],
 ['降息',/降息|利率上限下调/],['加息',/加息|利率上限上调/],['维持利率',/利率.*维持|暂停降息|按兵不动/],
 ['增持',/购金|增持|增加.*盎司/],['提保',/上调.*保证金|提保|提高.*保证金/],['关税',/关税/],['能源',/石油|油价|原油|天然气|炼油/]
]
function features(e){
 const indicator=e.title.match(/(?:核心\s*)?(?:CPI|PPI|PCE)|非农|失业率|初请|零售销售|(?:制造业|服务业)\s*PMI|GDP|LPR|外汇储备/i)?.[0].replace(/\s/g,'').toUpperCase()||null
 return {...e,t:Date.parse(e.date),indicator,tags:topics.filter(([,re])=>re.test(e.title)).map(([k])=>k)}
}
export function rank(a,pool){
 const ranked=[]
 for(const b of pool){
  if(a.t-b.t<14*day||a.indicator!==b.indicator||a.indicator&&a.actors.length&&!a.actors.some(x=>b.actors.includes(x)))continue
  const tags=a.tags.filter(x=>b.tags.includes(x))
  const actors=a.actors.filter(x=>b.actors.includes(x))
  const branch=a.thread&&a.thread===b.thread
  const action=a.action===b.action&&a.action!==a.category&&!['变局','市场解读','数据披露','后续进展'].includes(a.action)
  if(!branch&&!action&&!tags.length&&!a.indicator)continue
  if(a.tags.includes('恢复通行')!==b.tags.includes('恢复通行')||a.tags.includes('停火')!==b.tags.includes('停火'))continue
  if(!branch&&!action&&!a.indicator&&tags.every(x=>['航运','能源'].includes(x)))continue
  if(!tags.length&&a.tags.length&&b.tags.length&&!a.indicator)continue
  const why=[a.indicator,branch&&a.thread,action&&a.action,...tags,...actors].filter(Boolean)
  ranked.push({id:b.id,t:b.t,why:[...new Set(why)],points:(branch?12:0)+(action?6:0)+tags.length*9+Math.min(3,actors.length)*3+(a.arc&&a.arc===b.arc?4:0)+(a.recordType===b.recordType?2:0)})
 }
 ranked.sort((a,b)=>b.points-a.points||b.t-a.t||a.id.localeCompare(b.id))
 const result=[]
 for(const r of ranked){
  if(result.every(x=>Math.abs(x.t-r.t)>=14*day))result.push(r)
  if(result.length===6)break
 }
 return result.map(({id,why})=>({id,why}))
}
const inputs=[
 ['GC','黄金动量',5,2,1,23],['DX','美元指数',1,.6,-1,22],['TN','十年美债收益率',1,8,-1,19],
 ['SI','白银走势',1,2,1,13],['FX','美元兑人民币',1,.45,-1,8]
]
const weights=[...inputs.map(v=>v[5]),15]
function marketFactors(series,i){
 return inputs.map(([key,name,lag,scale,sign])=>{
  const prev=series.dates[i-lag],end=series.dates[i],a=series[key].get(prev),b=series[key].get(end)
  const delta=a&&b?(key==='TN'?(b.close-a.close)*100:pct(b.close,a.close)):null
  return {key,name,prev,end,from:a?.close,to:b?.close,source:b?.source,delta,signal:delta==null?null:clamp(delta/scale)*sign}
 })
}
function combine(factors,w){
 const valid=factors.filter(f=>f.signal!=null)
 const sum=factors.reduce((s,f,i)=>s+(f.signal!=null?w[i]:0),0)
 let score=0
 factors.forEach((f,i)=>{
  f.weight=w[i]
  f.share=f.signal==null?0:w[i]/sum
  f.points=(f.signal||0)*f.share*100
  score+=f.points
 })
 return {factors,score,count:valid.length,direction:Math.abs(score)<12?'平':score>0?'涨':'跌'}
}
export function history(series,limit=60){
 const d=series.dates,rows=[]
 for(let i=Math.max(5,d.length-1-limit);i<d.length-1;i++){
  const a=combine(marketFactors(series,i),weights)
  if(a.count<3)continue
  const move=pct(series.GC.get(d[i+1]).close,series.GC.get(d[i]).close)
  rows.push({date:d[i],target:d[i+1],move,actual:outcome(move),direction:a.direction})
 }
 return rows
}
export {marketFactors}
function analogFactor(s,events,matches,asof,now){
 const sample=[],used=new Set(),days=s.dates
 for(const e of events){
  if(e.date>asof||Date.parse(asof)-e.t>3*day||e.weight<60||e.time&&Date.parse(e.time)>now)continue
  for(const r of matches[e.id]||[]){
   const b=s.index.get(r.id),i=days.findIndex(d=>d>=b.date)
   if(i<0||b.date<days[0]||!days[i+1]||days[i+1]>=asof||used.has(days[i]))continue
   used.add(days[i])
   sample.push({id:e.id,title:e.title,source:e.source,url:e.url,past:b.title,ref:b.id,date:days[i],next:days[i+1],move:pct(s.GC.get(days[i+1]).close,s.GC.get(days[i]).close),why:r.why})
   if(sample.length>=9)break
  }
  if(sample.length>=9)break
 }
 const median=sample.map(r=>r.move).sort((a,b)=>a-b)
 const k=Math.floor(median.length/2)
 const delta=k?(median[k]+median[median.length-1-k])/2:null
 return {key:'events',name:'相似事件次日表现',source:'历史事件库 · 国际金价',sample,delta,signal:delta==null?null:clamp(delta/.9)}
}
function explain(row,s,events){
 const end=row.actual.date
 const evidence=events.filter(e=>e.date>=row.date&&e.date<=end&&e.weight>=50)
  .sort((a,b)=>Number(b.date===end)-Number(a.date===end)||b.weight-a.weight).slice(0,8)
  .map(({id,title,date,source,url})=>({id,title,date,source,url}))
 const against=(row.factors||[]).filter(f=>row.actual.direction==='平'?Math.abs(f.points)>2:f.points*(row.actual.direction==='涨'?1:-1)<0).sort((a,b)=>Math.abs(b.points)-Math.abs(a.points))
 const market=inputs.slice(1).map(([key,name])=>{
  const a=s[key].get(row.date),b=s[key].get(end)
  if(a&&b)return name+' '+(key==='TN'?((b.close-a.close)*100).toFixed(1)+' bp':pct(b.close,a.close).toFixed(2)+'%')
 }).filter(Boolean)
 const summary=['预测'+row.direction+'，实际'+row.actual.direction+'，金价变动 '+row.actual.move.toFixed(2)+'%。',
  against.length?(row.actual.direction==='平'?'方向信号偏强的因素包括':'与实际方向相反的因素包括')+against.slice(0,3).map(f=>f.name).join('、')+'。':'',
  market.length?'同期'+market.join('，')+'。':'',evidence.length?'同期记录涉及'+[...new Set(evidence.slice(0,3).map(e=>s.index.get(e.id).topic))].join('、')+'。':'同期事件资料待补充。'].join('')
 return {summary,evidence}
}

export function createEngine(db,need){
 const sql=q=>db.prepare(q)
 db.exec('CREATE TABLE IF NOT EXISTS analogs(event_id TEXT PRIMARY KEY, matches TEXT NOT NULL); CREATE TABLE IF NOT EXISTS decisions(id TEXT PRIMARY KEY, body TEXT NOT NULL); CREATE TABLE IF NOT EXISTS judgment_log(id INTEGER PRIMARY KEY, decision TEXT, stamp TEXT, body TEXT)')
 const put=sql('INSERT OR REPLACE INTO decisions VALUES(?,?)')
 const save=row=>put.run(row.id,JSON.stringify(row))
 const rows=()=>sql('SELECT body FROM decisions ORDER BY body->>\'$.date\' DESC,rowid DESC').all().map(r=>JSON.parse(r.body))
 const loadMatches=()=>Object.fromEntries(sql('SELECT * FROM analogs').all().map(r=>[r.event_id,JSON.parse(r.matches)]))
 function readSeries(){
  const s={dates:[]}
  for(const [k] of [...inputs,["SH"]])s[k]=new Map(sql('SELECT * FROM prices WHERE symbol=? ORDER BY date').all(k).map(v=>[v.date,v]))
  s.dates=[...s.GC.keys()]
  return s
 }
 function refresh(changed=null,now=Date.now()){
  const events=sql('SELECT body FROM events ORDER BY date DESC,id').all().map(x=>{const e=JSON.parse(x.body);return features({...e,...classify(e)})})
  const s=readSeries(),days=s.dates,date=days.at(-1)
  s.index=new Map(events.map(e=>[e.id,e]))
  const matches=loadMatches()
  if(!changed||changed.length){
   const pools=Map.groupBy(events,e=>e.topic)
   const write=sql('INSERT INTO analogs VALUES(?,?) ON CONFLICT(event_id) DO UPDATE SET matches=excluded.matches WHERE matches<>excluded.matches')
   const since=changed?.map(e=>e.date).sort()[0]
   for(const e of events){
    if(since&&e.date<since)break
    matches[e.id]=rank(e,pools.get(e.topic))
    write.run(e.id,JSON.stringify(matches[e.id]))
   }
  }
  const records=rows().reverse()
  const known=new Set(records.map(r=>r.id))
  for(const x of sql('SELECT id,body FROM forecasts ORDER BY id').all()){
   if(known.has('ext-'+x.id))continue
   const {date,model,direction,reason,created}=JSON.parse(x.body)
   const row={id:'ext-'+x.id,external:true,date,model,direction,reason,created,base:s.GC.get(date)?.close}
   records.push(row);save(row)
  }
  const settled=[]
  for(const row of records){
   const old=JSON.stringify(row),target=days.find(d=>d>row.date)
   if(target){
    const price=s.GC.get(target),move=pct(price.close,row.base)
    const actual={date:target,price:price.close,move,direction:outcome(move),source:price.source}
    actual.hit=actual.direction===row.direction
    if(row.actual&&(actual.date!==row.actual.date||actual.price!==row.actual.price)){
     ;(row.corrections??=[]).push({actual:row.actual,review:row.review,at:new Date(now).toISOString()})
     delete row.review;delete row.news
    }
    row.actual=actual
    if(!row.external)settled.push(row)
   }
   if(!row.external&&row.outlook){
    const baseIndex=days.indexOf(row.date)
    row.realized=row.outlook.path.flatMap(p=>{
     const d=days[baseIndex+p.n]
     if(!d)return []
     const close=s.GC.get(d).close
     return [{n:p.n,date:d,close,inside:close>=p.low&&close<=p.high}]
    })
   }
   if((row.actual&&!row.actual.hit)||row.feedback==='不准'){
    row.analysis=explain(row,s,events)
   }else if(!row.review){delete row.analysis;delete row.news}
   if(JSON.stringify(row)!==old)save(row)
  }
  const state=learn(settled,weights,(row,next,candidates)=>{
   const updated=row.factors.map((f,i)=>next[i]??candidates.find(c=>c.key===f.key)?.weight??0)
   if(JSON.stringify(row.nextWeights)!==JSON.stringify(updated)){
    row.nextWeights=updated;save(row)
   }
  })
  if(!date||days.length<6)return
  // Skip late catch-up batches once a possible next session has closed.
  const cutoff=new Date(date+'T17:00:00Z')
  do{cutoff.setUTCDate(cutoff.getUTCDate()+1)}while([6,0].includes(cutoff.getUTCDay()))
  if(now>=cutoff.getTime()||Date.parse(date+'T17:00:00Z')>now)return
  const previous=records.find(r=>r.id==='gc-'+date)
  if(previous){
   if(!Object.hasOwn(previous,'outlook')){
    previous.outlook=project(s,previous,marketFactors)
    previous.observed=observe(s,date,previous.factors[5])
    previous.addedAt=new Date(now).toISOString()
    previous.realized=[]
    save(previous)
   }
   return
  }
  const featuresNow=marketFactors(s,days.length-1)
  featuresNow.push(analogFactor(s,events,matches,date,now))
  const observed=observe(s,date,featuresNow[5])
  const w=state.base.slice()
  for(const c of state.candidates.filter(v=>v.weight>0)){
   const feature=observed.find(f=>f.key===c.key)
   if(feature){featuresNow.push({...feature});w.push(c.weight)}
  }
  const prediction=combine(featuresNow,w)
  if(prediction.count<3)return
  const row={id:'gc-'+date,date,model:'GT 1.'+settled.length,created:new Date(now).toISOString(),base:s.GC.get(date).close,baseSource:s.GC.get(date).source,...prediction,observed,realized:[]}
  row.outlook=project(s,row,marketFactors)
  save(row)
 }
 function queue(){
  return rows().filter(r=>r.analysis&&!r.review&&r.actual).map(r=>({
   id:r.id,from:r.date,to:r.actual.date,direction:r.direction,actual:r.actual.direction,summary:r.analysis.summary,
   eventIds:r.analysis.evidence.map(e=>e.id),leads:r.news?.items||[],search:[r.actual.date+' gold futures dollar treasury yields Reuters',r.actual.date+' 黄金 收盘 美债 避险 原油']
  }))
 }
 function feedback({id,value}){
  need(['准','不准',null].includes(value),'请选择准或不准')
  const r=rows().find(r=>r.id===id)
  need(r,'预测记录不存在',404)
  need(r.actual,'实际报价尚未入库',409)
  if(r.feedback!==value){
   r.feedback=value
   r.feedbackAt=new Date().toISOString()
   sql('INSERT INTO judgment_log(decision,stamp,body) VALUES(?,?,?)').run(id,r.feedbackAt,JSON.stringify({value}))
   save(r)
  }
  refresh([])
  return view(false)
 }
 function review(b,agent){
  const row=rows().find(r=>r.id===b?.id)
  need(row?.actual&&row.analysis&&!row.review&&row.actual.date===b.target,'复盘状态或结算日已变化',409)
  need(typeof b.summary==='string'&&b.summary.trim()&&b.summary.length<=1600&&Array.isArray(b.eventIds)&&b.eventIds.length&&b.eventIds.length<=12,'请提供复盘结论和来源事件')
  const sources=[...new Set(b.eventIds)].map(id=>{
   const hit=typeof id==='string'&&sql('SELECT body FROM events WHERE id=?').get(id)
   need(hit,'复盘引用缺失')
   const {title,date,source,url}=JSON.parse(hit.body)
   need(date>=row.date&&date<=row.actual.date,'复盘来源需处于预测与结算之间')
   return {id,title,date,source,url}
  })
  row.review={summary:b.summary,sources,created:new Date().toISOString()}
  save(row)
  sql('INSERT INTO audit(stamp,agent,kind,body) VALUES(?,?,?,?)').run(row.review.created,agent,'reviews',JSON.stringify(b))
  return {id:b.id,...row.review}
 }
 function view(site){
  const records=rows().filter(r=>!site||!r.external)
  if(site)for(const r of records){delete r.feedback;delete r.feedbackAt}
  const s=readSeries()
  const {candidates}=learn(records.filter(r=>r.actual&&!r.external).reverse(),weights)
  const watch=records.find(r=>!r.external)?.observed||[]
  for(const f of watch)if(!candidates.some(c=>c.key===f.key))candidates.push({key:f.key,name:f.name,count:0,weight:0})
  return {records,history:history(s),latest:s.dates.at(-1),candidates}
 }
 return {refresh,loadMatches,view,queue,feedback,review}
}
