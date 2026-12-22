import {readFileSync} from 'node:fs'
import {strict as assert} from 'node:assert'
import {validateChain} from '../research.mjs'
import {fields} from '../catalog.mjs'
import {isDeepStrictEqual} from 'node:util'
const dot=process.argv.includes('--dot')
const path=process.argv[2],apply=process.argv[3]==='--apply'
assert(path,'用法：node scripts/daily.mjs daily.json [--apply]')
const input=JSON.parse(readFileSync(path,'utf8').replace(/^\uFEFF/,''))
const base='http://127.0.0.1:'+Number(process.env.PORT||4321)+'/api/v1/'
async function call(name,options){
 const r=await fetch(base+name,{...options,signal:AbortSignal.timeout(15000),redirect:'error'})
 const result=await r.json()
 if(!r.ok)throw Error(r.status+' '+result.error)
 return result
}
const snapshot=await call('history')
assert(JSON.stringify(input).length<=500000,'批次超过 500000 字符，请拆分')
const {prices=[],events=[],chains=[],reviews=[]}=input
const total=prices.length+events.length+chains.length+reviews.length
assert(Object.keys(input).every(k=>['prices','events','chains','reviews'].includes(k))&&[prices,events,chains,reviews].every(Array.isArray)&&total>0&&total<=500,'请检查批次数量或字段名称')
const today=new Date(Date.now()+28800000).toISOString().slice(0,10)
const seen=new Set()
function unique(k){assert(!seen.has(k),'批次内重复记录 '+k);seen.add(k)}
function date(d){assert(/^\d{4}-\d\d-\d\d$/.test(d)&&d<=today&&new Date(d).toISOString().slice(0,10)===d,'日期不正确 '+d)}
const valid=(s,n=100)=>typeof s==='string'&&s.trim().length>0&&s.length<=n
const index=new Map(snapshot.events.map(e=>[e.id,e]))
for(let p of prices){
 date(p.date);unique('price:'+p.symbol+'/'+p.date)
 assert(Object.hasOwn(snapshot.series,p.symbol)&&Number.isFinite(p.close)&&p.close>0&&p.close<1e9&&valid(p.source),'检查报价 '+p.symbol)
 const old=snapshot.series[p.symbol].find(r=>r[0]===p.date)
 if(dot&&old)assert.fail('Dot 仅追加缺失日线，已有报价请另报复核 '+p.symbol+' '+p.date)
 if(old)console.log('已有行情',p.symbol,p.date,old[1],'→',p.close)
}
for(const e of events){
 date(e.date);unique('event:'+e.id)
 fields(e,assert.ok)
 if(e.arc!==undefined){
  const ref=snapshot.events.find(v=>v.arc===e.arc)
  assert(ref&&index.get(ref.originId)?.date<=e.date,'检查主线名称和起始日')
  if(e.phase!==undefined)assert(valid(e.phase,48),'检查阶段名')
  if(e.phaseNote!==undefined)assert(valid(e.phaseNote,320),'检查阶段说明')
 }
 if(e.linkNotes!==undefined)assert(e.linkNotes&&typeof e.linkNotes==='object'&&!Array.isArray(e.linkNotes)&&Object.entries(e.linkNotes).every(([id,s])=>e.related?.includes(id)&&valid(s,300)),'检查前序编号和关联说明')
 for(const id of e.related||[])assert(id!==e.id&&index.get(id)?.date<=e.date,'检查前序事件日期或引用顺序 '+id)
 assert(valid(e.id,90)&&/^[\w.-]+$/.test(e.id)&&valid(e.title,140)&&valid(e.summary,1600)&&valid(e.source)&&valid(e.url,1000)&&/^https?:$/.test(new URL(e.url).protocol),'检查事件 '+e.id)
 assert(['国际','国内'].includes(e.region)&&['央行政策','经济数据','地缘局势','资金流向','黄金需求','市场解读'].includes(e.category),'检查事件地区或主题')
 if(e.time!==undefined)assert(valid(e.time,40)&&Number.isFinite(Date.parse(e.time)),'检查事件时间')
 if(dot){
  assert(Number.isInteger(e.weight)&&e.weight>=1&&e.weight<=100,'缺少事件权重或权重无效')
  if(e.time)assert(/T.*(?:Z|[+-]\d\d:\d\d)$/.test(e.time)&&Date.parse(e.time)<=Date.now(),'发布时间需带时区且已发生')
  assert(!index.has(e.id),'事件已存在，请去重。存量事件更正请另报复核 '+e.id)
  assert(![...index.values()].some(x=>x.date===e.date&&x.title===e.title),'当日已有同名事件 '+e.title)
 }
 if(index.has(e.id)){
  assert.equal(index.get(e.id).date,e.date,'修订不能改动日期')
  console.log('修订事件',e.id)
 }
 index.set(e.id,e)
}
for(const c of chains){
 unique('chain:'+c.id)
 let old=snapshot.chains.find(a=>a.id===c.id)
 validateChain({highlights:old?.highlights,paths:old?.paths,...c},index,assert.ok,today)
 assert.equal(c.version??0,old?.version??0,'重读最新链版本 '+c.id)
 if(dot){
  assert(Array.isArray(c.highlights),'提交完整 highlights')
  if(old){
   assert(c.from<=old.from&&c.to>=old.to&&c.symbol===old.symbol,'不得缩小原日期范围或更换市场')
   assert(old.steps.every(s=>c.steps.some(t=>t.eventId===s.eventId)),'不得丢失旧节点')
   assert((old.highlights||[]).every(h=>c.highlights.some(t=>h.date===t.date&&h.eventIds.every(id=>t.eventIds.includes(id)))),'不得丢失旧解读或引用')
   if(c.paths)assert((old.paths||[]).every(p=>c.paths.some(t=>t.name===p.name&&p.eventIds.every(id=>t.eventIds.includes(id)))),'不得丢失旧影响路径或引用')
   assert(['title','topic','summary','from','to','steps','highlights','paths'].some(k=>k in c&&!isDeepStrictEqual(c[k],old[k])),'无变化的链请跳过')
  }
 }
 console.log(c.id,'v'+(c.version??0),'→ v'+((c.version??0)+1),c.title)
}
if(reviews.length){
 const pending=(await call('work')).reviews
 for(const review of reviews){
  unique('review:'+review.id)
  const job=pending.find(r=>r.id===review.id&&r.to===review.target)
  assert(job&&valid(review.summary,1600)&&Array.isArray(review.eventIds)&&review.eventIds.length>0&&review.eventIds.length<=12,'检查预测复盘任务、摘要及引用')
  assert(review.eventIds.every(id=>index.get(id)?.date>=job.from&&index.get(id).date<=job.to),'请引用预测期内的来源事件')
 }
}
console.log('预测复盘',reviews.length)
console.log('检查通过 · 行情',prices.length,'事件',events.length,'传导链',chains.length)
if(apply){
 const key=process.env.GOLD_API_KEY
 assert(key,'写入需要设置 GOLD_API_KEY')
 let result=await call('daily',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(input)})
 console.log('实际写入',result.prices.length,result.events.length,result.chains.length)
 if(dot){
  const db=await call('history')
  for(const p of prices){
   const row=db.series[p.symbol].find(r=>r[0]===p.date)
   assert(row&&row[1]===p.close&&row[2]===p.source,'日线回读不一致 '+p.symbol+' '+p.date)
  }
  for(const e of events){
   const row=db.events.find(r=>r.id===e.id)
   assert(row&&['date','title','summary','source','url','weight','region','category','time'].every(k=>row[k]===e[k]),'事件回读不一致 '+e.id)
   for(const k of [...Object.keys(fields(e,assert.ok)),...['arc','phase','linkNotes'].filter(k=>e[k]!==undefined)])assert.deepEqual(row[k],e[k],'分类或关系回读不一致 '+e.id)
  }
  for(const c of chains){
   const row=db.chains.find(r=>r.id===c.id)
   assert(row&&row.version===(c.version??0)+1&&['from','to','topic','title','summary','symbol','steps','highlights'].every(k=>isDeepStrictEqual(c[k],row[k])),'链回读不一致 '+c.id)
   if(c.paths)assert.deepEqual(row.paths,c.paths,'影响路径回读不一致 '+c.id)
  }
  if(reviews.length){
   const ledger=(await call('predictions')).records
   for(const r of reviews)assert.equal(ledger.find(v=>v.id===r.id)?.review?.summary,r.summary,'复盘回读不一致')
  }
  console.log('已核对本批行情、事件和传导链')
 }
 console.log('待补关键点',(await call('work')).pending.length)
}else console.log('预检结束，尚未写入。')
