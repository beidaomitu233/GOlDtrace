import {DatabaseSync} from 'node:sqlite'
import {createEngine} from './engine.mjs'
import assert from 'node:assert/strict'
const db=new DatabaseSync(':memory:')
db.exec('CREATE TABLE prices(symbol TEXT,date TEXT,close REAL,source TEXT,PRIMARY KEY(symbol,date)); CREATE TABLE events(id TEXT PRIMARY KEY,date TEXT,body TEXT); CREATE TABLE forecasts(id INTEGER PRIMARY KEY,body TEXT); CREATE TABLE audit(id INTEGER PRIMARY KEY,stamp TEXT,agent TEXT,kind TEXT,body TEXT)')
const need=(v,msg)=>assert(v,msg)
const engine=createEngine(db,need)
const day=i=>new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10)
function price(i,gold){
 for(const [s,v] of Object.entries({GC:gold,DX:100,TN:4.5,FX:7,SI:30}))db.prepare('INSERT OR REPLACE INTO prices VALUES(?,?,?,?)').run(s,day(i),v,'test')
}
function add(id,i,title='以色列空袭伊朗军事目标'){
 const e={id,date:day(i),title,topic:'伊朗与海湾',action:'军事升级',category:'地缘局势',actors:['伊朗','以色列'],weight:95,source:'test',url:'https://example.com'}
 db.prepare('INSERT INTO events VALUES(?,?,?)').run(id,e.date,JSON.stringify(e))
 return e
}
for(let i=0;i<=60;i++)price(i,3000+i*5)
add('early',5);add('nearby',6);add('later',30);add('different',12,'以色列与伊朗达成停火')
add('today',60);add('future',100)
const run=(i,changes)=>engine.refresh(changes,Date.parse(day(i)+'T22:00:00Z'))
run(60)
const view=()=>engine.view(false).records
const [initial]=view()
const links=engine.loadMatches().today
assert.equal(links.length,2)
assert(links.every(r=>['early','nearby','later'].includes(r.id)))
assert.equal(initial.count,6)
assert.equal(initial.factors.at(-1).sample.length,2)
assert(initial.factors.at(-1).sample.every(m=>m.next<day(60)))
assert.equal(engine.view(false).history.length,55)
run(60,[])
assert.deepEqual(view(),[initial])
const e=add('follow',61)
price(61,initial.direction==='跌'?3500:2700)
run(61,[e])
assert.equal(view().length,2)
assert.equal(engine.loadMatches().follow.length,2)
const [second,settled]=view()
assert.equal(settled.actual.hit,false)
assert.equal(second.model,'GT 1.1')
assert.deepEqual(initial.factors,settled.factors)
assert.notDeepEqual(second.factors.map(f=>f.weight),initial.factors.map(f=>f.weight))
assert.equal(engine.queue()[0].id,initial.id)
assert(settled.analysis.evidence.some(v=>v.id===e.id))
engine.feedback({id:initial.id,value:'准'})
assert.equal(view()[1].actual.hit,false)
assert.equal(engine.queue().length,1)
assert.deepEqual(view()[0],second)
assert(!('feedback' in engine.view(true).records[1]))
const review={id:initial.id,target:day(61),summary:'来源复核',eventIds:['future']}
assert.throws(()=>engine.review(review,'test'))
review.eventIds=['follow']
engine.review(review,'test')
assert.equal(engine.queue().length,0)
assert.throws(()=>engine.review(review,'test'))
price(61,initial.base)
run(61,[])
assert.equal(view()[1].actual.direction,'平')
assert.equal(view()[1].corrections.length,1)
assert.deepEqual(view()[0],second)
price(62,initial.base)
run(70,[])
assert.equal(view().length,2)
console.log('通过 · 先后时序、去重、自动结算、预测快照、权重更新、人工反馈、复核归档、行情修订和补录')
db.close()
