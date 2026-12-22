import assert from 'node:assert/strict'
import {learn,project} from './learning.mjs'
const base=[23,22,19,13,8,15]
const record=(direction='涨',signal=1)=>({
 actual:{direction},score:0,
 factors:base.map((weight,i)=>({key:'f'+i,weight,signal:i%2?-1:1})),
 observed:[{key:'a',name:'候选 A',signal},{key:'b',name:'候选 B',signal:-signal}]
})
const run=rows=>learn(rows,base)
const suite=Array.from({length:29},()=>record())
const weight=(state,key)=>state.candidates.find(x=>x.key===key).weight
assert.equal(weight(run(suite),'a'),0)
suite.push(record())
assert.equal(weight(run(suite),'a'),.25)
assert.equal(weight(run(suite),'b'),0)
const first=run(suite.slice(0,1))
assert(first.base[0]>23&&first.base[1]<22)
assert(first.base.every((v,i)=>Math.abs(v-base[i])<=.151))
assert.equal(weight(run(suite.concat(Array(50).fill(record()))),'a'),5)
suite.push(...Array.from({length:180},()=>record('跌')))
let before=0
const adjusted=learn(suite,base,(r,w,c)=>{
 const a=c.find(e=>e.key==='a').weight
 assert(Math.abs(before-a)<=.25)
 assert(Math.abs(w.reduce((sum,x)=>sum+x,0)+c.reduce((s,x)=>s+x.weight,0)-100)<1e-6)
 assert(w.every(v=>v>0))
 before=a
})
assert.equal(weight(adjusted,'a'),0)
assert.equal(weight(adjusted,'b'),5)
const dates=Array.from({length:410},(_,i)=>String(i))
const series={dates,GC:new Map(dates.map((d,i)=>[d,{close:100+i*.2+Math.cos(i)*2}]))}
const row={...record(),direction:'跌',date:'395',base:180}
const build=()=>project(series,row,()=>record().factors.slice(0,5))
const result=build()
assert(result.count>=25)
assert(result.aligned>=8)
assert(result.path[0].center<row.base)
assert(result.dates.every(d=>Number(d)+5<=395))
assert(result.path.every(a=>a.low<=a.high))
for(let i=396;i<410;i++)series.GC.get(dates[i]).close=20000+i
assert.deepEqual(build(),result)
console.log('通过 · 观察、自动提权、衰减、权重守恒、历史窗口与未来行情隔离')

