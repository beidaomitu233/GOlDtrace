// Offline walk-forward evaluation. No writes to predictions or the SQLite database.
import {readFileSync} from 'node:fs'
import {history,marketFactors} from './engine.mjs'
import {pathToFileURL} from 'node:url'
const labels=['涨','平','跌']
const mode=p=>labels[p.indexOf(Math.max(...p))]
const rate=(a,b)=>100*(a/b-1)
const clip=x=>Math.max(-1,Math.min(1,x))
const tally=(rows,key)=>labels.map(k=>rows.filter(r=>r[key]===k).length)
const accuracy=(rows,key)=>rows.filter(r=>r[key]===r.actual).length/rows.length
const percent=x=>(x*100).toFixed(1)+'%'
const methods=['majority','persist','fixed','logit','net','twoStep']
const names=['过去250日多数类','沿用当日方向','看板五因素公式','多项逻辑回归','小型神经网络','两阶段逻辑回归']
function random(seed){
 return ()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
}
export function dataset(series){
 const s={dates:series.GC.map(r=>r[0])}
 for(const [k,v] of Object.entries(series))s[k]=new Map(v.map(([date,close])=>[date,{close}]))
 const ids=new Map(s.dates.map((d,i)=>[d,i]))
 const price=i=>series.GC[i][1]
 return history(s,Infinity).flatMap(r=>{
  const i=ids.get(r.date)
  if(i<20)return []
  const factors=marketFactors(s,i)
  const ret=n=>rate(price(i-n),price(i-n-1))
  const daily=ret(0),vol=n=>Math.sqrt(Array.from({length:n},(_,j)=>ret(j)**2).reduce((a,b)=>a+b)/n)
  // Only values observed on or before the origin day.
  const x=[1,...factors.map(f=>f.signal??0),clip(daily/2),clip(ret(1)/2),clip(rate(price(i),price(i-20))/6),
   clip(vol(5)-1),clip(vol(20)-1),clip((vol(5)-vol(20))*2)]
  return [{date:r.date,target:r.target,x,actual:r.actual,move:r.move,fixed:r.direction,
    persist:Math.abs(daily)<=.300000001?'平':daily>0?'涨':'跌'}]
 })
}
// Multinomial logit or one tanh hidden layer, trained from scratch in each fold.
function fit(train,units){
 const input=train[0].x.length,out=units?units+1:input
 const rng=random(20261222)
 const init=n=>Float64Array.from({length:n},()=>units?(rng()-.5)*.6:0)
 const A=init(input*units),B=init(3*out)
 const h=new Float64Array(out),p=new Float64Array(3)
 function forward(x){
  h[0]=1
  for(let j=0;j<units;j++){
   let z=0
   for(let i=0;i<input;i++)z+=A[j*input+i]*x[i]
   h[j+1]=Math.tanh(z)
  }
  const features=units?h:x
  for(let k=0;k<3;k++){
   p[k]=0
   for(let j=0;j<out;j++)p[k]+=B[k*out+j]*features[j]
  }
  const hi=Math.max(...p)
  let sum=0
  for(let k=0;k<3;k++)sum+=p[k]=Math.exp(p[k]-hi)
  for(let k=0;k<3;k++)p[k]/=sum
  return features
 }
 const dA=new Float64Array(A.length),dB=new Float64Array(B.length)
 for(let epoch=0;epoch<60;epoch++){
  dA.fill(0);dB.fill(0)
  for(const {x,actual} of train){
   const features=forward(x)
   for(let k=0;k<3;k++){
    p[k]-=Number(labels[k]===actual)
    for(let j=0;j<out;j++)dB[k*out+j]+=p[k]*features[j]
   }
   for(let j=0;j<units;j++){
    let delta=0
    for(let k=0;k<3;k++)delta+=p[k]*B[k*out+1+j]
    delta*=1-h[1+j]**2
    for(let i=0;i<input;i++)dA[j*input+i]+=delta*x[i]
   }
  }
  for(const [w,g,size] of [[A,dA,input],[B,dB,out]]){
   for(let i=0;i<w.length;i++)w[i]-=.45*(g[i]/train.length+(i%size ? .015*w[i] : 0))
  }
 }
 return x=>{forward(x);return [...p]}
}
function twoStep(train){
 function logistic(rows,positive){
  const w=new Float64Array(train[0].x.length),g=new Float64Array(w.length)
  const predict=x=>{
   let s=0
   for(let j=0;j<x.length;j++)s+=w[j]*x[j]
   return 1/(1+Math.exp(-s))
  }
  for(let n=0;n<60;n++){
   g.fill(0)
   for(const row of rows){
    const error=predict(row.x)-Number(positive(row))
    for(let j=0;j<w.length;j++)g[j]+=error*row.x[j]
   }
   for(let j=0;j<w.length;j++)w[j]-=.45*(g[j]/Math.max(1,rows.length)+(j ? .015*w[j] : 0))
  }
  return predict
 }
 const moved=r=>r.actual!=='平'
 const outside=logistic(train,moved),up=logistic(train.filter(moved),r=>r.actual==='涨')
 return x=>{
  const m=outside(x),u=up(x)
  return [m*u,1-m,m*(1-u)]
 }
}
export function evaluate(rows){
 const results=[]
 for(let start=500;start<rows.length;start+=20){
  const train=rows.slice(0,start)
  if(train.at(-1).target>rows[start].date)throw Error('Training label unavailable')
  const logit=fit(train,0),net=fit(train,8),stages=twoStep(train)
  for(let i=start;i<Math.min(start+20,rows.length);i++){
   const {x,...r}=rows[i]
   const probs={majority:tally(rows.slice(i-250,i),'actual').map(n=>n/250),logit:logit(x),net:net(x),twoStep:stages(x)}
   const pred=Object.fromEntries(Object.entries(probs).map(([k,v])=>[k,mode(v)]))
   results.push({...r,...pred,probs})
  }
 }
 return results
}
function interval(rows,key){
 const rng=random(934),diff=rows.map(r=>Number(r[key]===r.actual)-Number(r.majority===r.actual))
 const draws=Array.from({length:2000},()=>{
  let total=0
  for(let i=0;i<rows.length;i+=10){
   const start=Math.floor(rng()*diff.length)
   for(let j=0;j<10&&i+j<rows.length;j++)total+=diff[(start+j)%diff.length]
  }
  return total/rows.length
 }).sort((a,b)=>a-b)
 return [draws[50],draws[1949]].map(x=>(x*100).toFixed(1)).join(' 至 ')
}
export function report(results){
 const recent=results.slice(-60)
 console.log('验证期',results[0].target,'至',results.at(-1).target,'样本数',results.length,'涨平跌',tally(results,'actual'))
 console.log('最近60次',recent[0].target,'至',recent.at(-1).target,'涨平跌',tally(recent,'actual'))
 console.table(methods.map((key,i)=>({
  方法:names[i],全期:percent(accuracy(results,key)),近60次:percent(accuracy(recent,key)),
  预测涨平跌:tally(results,key).join('/'),
  Brier:results[0].probs[key]?(results.reduce((s,r)=>s+r.probs[key].reduce((b,p,j)=>b+(p-Number(r.actual===labels[j]))**2,0),0)/results.length).toFixed(4):'—',
  平衡准确率:percent(labels.reduce((s,k)=>s+accuracy(results.filter(r=>r.actual===k),key),0)/3),
  相对多数类差值区间:key==='majority'?'—':interval(results,key)
 })))
 for(const [year,group] of Map.groupBy(results,r=>r.target.slice(0,4)))console.log(year,group.length,methods.map(k=>percent(accuracy(group,k))))
 for(const k of labels)console.log('近60次预测'+k+'，实际涨平跌',tally(recent.filter(r=>r.fixed===k),'actual'))
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 let series
 if(process.argv.includes('--local')){
  const {DatabaseSync}=await import('node:sqlite')
  const {fileURLToPath}=await import('node:url')
  const db=new DatabaseSync(fileURLToPath(new URL('../local/atlas.sqlite',import.meta.url)),{readOnly:true})
  try{
   const query=db.prepare('SELECT date,close FROM prices WHERE symbol=? ORDER BY date')
   series=Object.fromEntries(['GC','DX','TN','SI','FX'].map(symbol=>[symbol,query.all(symbol).map(v=>[v.date,v.close])]))
  }finally{db.close()}
 }else series=JSON.parse(readFileSync(new URL('../data/history.json',import.meta.url),'utf8')).series
 report(evaluate(dataset(series)))
}
