import {spawn,execFileSync} from 'node:child_process'
import {readFileSync} from 'node:fs'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {investigate} from '../public/impact.js'
import {align,book} from '../public/compare.js'
execFileSync(process.execPath,['--input-type=module','--check'],{input:readFileSync('public/app.js')})
const port=48327,origin='http://127.0.0.1:'+port
const proc=spawn(process.execPath,['server.mjs'],{env:{...process.env,PORT:String(port),GOLD_DB:':memory:'}})
try{
 await Promise.race([once(proc.stdout,'data'),once(proc,'exit').then(()=>{throw Error('启动失败')})])
 let key=''
 async function post(path,data,status=200){
  let res=await fetch(origin+'/api/'+path,{method:'POST',headers:{origin,'Content-Type':'application/json','X-Atlas':'local',Authorization:'Bearer '+key},body:JSON.stringify(data)})
  let ret=await res.json()
  assert.equal(res.status,status,JSON.stringify(ret.error))
  return ret
 }
 let read=()=>fetch(origin+'/api/v1/history').then(r=>r.json())
 let db=await read(),date=db.series.GC.at(-1)[0]
 const work=await fetch(origin+'/api/v1/work').then(r=>r.json())
 console.log(work.coverage)
 assert.equal(work.pending.length,0)
 assert.equal(new Set(db.events.map(e=>e.id)).size,db.events.length)
 const events=new Map(db.events.map(e=>[e.id,e]))
 const compare=book(db)
 assert.equal(compare.groups.length,7)
 assert.equal(compare.curated.size,28)
 for(const group of compare.groups){
  assert.equal(group.cases.length,4)
  for(const c of group.cases){
   assert(db.chains.some(chain=>chain.id===c.chainId))
   assert(c.eventIds.includes(c.eventId))
   const dates=c.eventIds.map(id=>events.get(id).date)
   assert.deepEqual(dates,[...dates].sort())
   assert.equal(compare.entry(c.eventId).steps.length,c.eventIds.length)
   for(const market of ['GC','SH']){
    const t=align(db.series[market],events.get(c.eventId).date)
    assert.equal(t.at(-1).ret,0)
    assert.equal(t.relative(events.get(c.eventId).date),0)
    assert(Number.isFinite(t.at(5)?.ret))
   }
  }
 }
 const weekend=align(db.series.GC,'2026-02-28')
 assert.equal(weekend.at(0).date,'2026-03-02')
 assert.equal(weekend.at(5).ret.toFixed(2),'-2.75')
 assert.equal(align(db.series.GC,'2026-02-28',true).at(0).date,'2026-03-03')
 assert.equal(align(db.series.GC,date).at(1),null)
 assert.equal(align(db.series.GC,date,true),null)
 assert.equal(compare.similar('geo-ir-250613','GC').length,4)
 assert.equal(compare.similar('kurs250111','GC').length,4)
 const inflation=compare.similar('tv-1001577296208','GC')
 assert(inflation.length>1&&inflation.every(id=>events.get(id).title.startsWith('美国 CPI 同比')))
 console.log('相似事件对比通过',compare.groups.length,'组',compare.curated.size,'个案例')
 const {validateChain}=await import('../research.mjs')
 for(const c of db.chains){
  validateChain(c,events,assert.ok,'2026-12-22')
  assert.equal(new Set(c.steps.map(s=>s.track)).size,2)
  for(const s of c.steps)assert.match(events.get(s.eventId).url,/^https?:\/\//)
 }
 for(const p of db.points){
  const model=investigate(db,p.symbol,p.date)
  assert(model.lanes.some(l=>l.items.some(e=>e.date<p.date)))
  assert(model.lanes.some(l=>l.items.some(e=>e.date>p.date)))
  assert(model.lanes.length>=2)
  assert(model.focus.size)
  assert(model.lanes.every(l=>l.items.every((e,i)=>e.url&&(!i||l.items[i-1].date<=e.date))))
  for(const id of model.focus)assert(model.lanes.some(l=>l.items.some(e=>e.id===id)))
  assert(model.context.every(l=>l.last.date<=p.date&&Date.parse(p.date)-Date.parse(l.last.date)<=7*86400000))
  assert.ok(p.distance!==null&&p.distance<=3)
  assert.equal(p.chains.length,1)
  assert.ok(p.annotated)
 }
 const nov=investigate(db,'GC','2024-11-25')
 assert(nov.lanes.some(l=>l.name==='俄乌升级'&&l.items.some(e=>e.id==='geo-uk-241121')))
 assert(nov.lanes.some(l=>l.name==='黎以停火'&&l.items.some(e=>e.id==='geo-leb-241127')))
 assert((await fetch(origin+'/api/v1/chains?id=atlas-241117').then(r=>r.json())).events.some(e=>e.id==='geo-leb-241127'))
 console.log('联动复盘通过',db.points.length,'个关键点',db.chains.flatMap(c=>c.paths).length,'条路径')
 let p={date,symbol:'GC',close:3666,source:'test'}
 await post('v1/prices',p,401)
 key=(await post('keys',{name:'test'})).key
 await post('v1/prices',[p,{...p,close:-1}],400)
 assert.equal((await read()).changes,0)
 await post('v1/prices',p)
 let event={id:'test-11',date,region:'国内',category:'市场解读',title:'标题',summary:'摘要',source:'测试',url:'https://example.com'}
 await post('v1/events',{...event,url:'javascript:alert(1)'},400)
 await post('v1/events',event)
 await post('v1/events',{...event,title:'修订标题'})
 await post('v1/forecasts',{date,model:'dot-v1',direction:'平',reason:'测试'})
 let current=await read()
 assert.equal(current.events.length,db.events.length+1)
 assert.equal(current.events.find(e=>e.id===event.id).title,'修订标题')
 assert.equal(current.series.GC.at(-1)[1],3666)
 assert.equal(current.forecasts[0].direction,'平')
 assert.equal(current.changes,4)
 const second={...event,id:'test-2',title:'第二节点'}
 const chain={id:'daily-1',from:date,to:date,topic:'测试',title:'测试链',summary:'联动测试',steps:[
  {stage:'政策发布',eventId:event.id,track:'国内',note:'初始公告'},
  {stage:'后续进展',eventId:second.id,track:'国内',note:'新的进展'}]}
 await post('v1/daily',{prices:[{...p,close:12}],chains:[chain]},400)
 assert.equal((await read()).series.GC.at(-1)[1],3666)
 await post('v1/daily',{events:[second],chains:[{...chain,highlights:[{date,eventIds:['missing'],note:'引用缺失'}]}]},400)
 const highlights=[{date,eventIds:[event.id],note:'当日观察'}]
 const paths=[{name:'示例',note:'背景追踪',eventIds:['geo-uk-241121',event.id]}]
 await post('v1/daily',{events:[second],chains:[{...chain,paths:[{...paths[0],eventIds:['bad',event.id]}]}]},400)
 await post('v1/daily',{events:[second],chains:[{...chain,highlights,paths}]})
 await post('v1/chains',chain,409)
 await post('v1/chains',{...chain,version:1,summary:'修订'})
 const result=await fetch(origin+'/api/v1/chains?id=daily-1').then(r=>r.json())
 assert.equal(result.chains[0].version,2)
 assert.deepEqual(result.chains[0].highlights,highlights)
 assert.deepEqual(result.chains[0].paths,paths)
 assert.equal(result.events.length,3)
 await post('v1/events',{...second,date:'2025-01-01'},409)
 console.log('通过 · 链引用完整、关键点覆盖、跨类型回滚、版本冲突与修订')
 await post('revoke',{id:1})
 await post('v1/prices',p,401)
 console.log('通过 · 身份验证、批次回滚、价格更新、事件修订、链接校验、预测归档、撤销密钥')
}finally{proc.kill()}
