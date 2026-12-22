import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {dataset,evaluate} from './benchmark.mjs'
import {history} from './engine.mjs'
const {series}=JSON.parse(readFileSync(new URL('../data/history.json',import.meta.url),'utf8'))
const s={dates:series.GC.map(row=>row[0])}
for(const [symbol,rows] of Object.entries(series)){
 s[symbol]=new Map(rows.map(([date,close])=>[date,{close}]))
}
const rows=dataset(series)
assert.deepEqual(rows.slice(-60).map(r=>[r.date,r.fixed,r.actual]),history(s).map(r=>[r.date,r.direction,r.actual]))
const cut=520,origin=rows[cut]
const edited=series.GC.find(row=>row[0]===origin.target)
edited[1]*=origin.actual==='涨' ? .7 : 1.3
const after=dataset(series)
assert.notEqual(after[cut].actual,origin.actual)
assert.deepEqual(after[cut].x,origin.x)
const calls=sample=>evaluate(sample.slice(0,cut+1)).map(({actual,move,...rest})=>rest)
assert.deepEqual(calls(rows),calls(after))
assert.equal(calls(rows).length,21)
console.log('通过 · 对齐看板模拟，目标日改价不影响此前预测和当次预测')
